/*
  # Motor de aprobacion: cadena efectiva, aprobador pendiente, y 7 RPC de
  resolucion (uno por tipo de solicitud) + 1 para el registro manual de
  asistencia.

  ## Resumen
  Replica en SQL lo que en el prototipo en memoria (BRHMS/app/src/lib/
  data.ts) eran effectiveChain/getPendingApprover/applyApprovalDecision.
  La resolucion real NUNCA pasa por un UPDATE directo del cliente (las
  tablas de solicitud solo tienen policy de UPDATE para rh_admin, ver
  migracion anterior) -- siempre por estas funciones SECURITY DEFINER, que
  bloquean el renglon (FOR UPDATE) para cerrar la condicion de carrera de
  dos aprobadores resolviendo al mismo tiempo, y que validan server-side
  que quien llama de verdad es el aprobador pendiente de ese paso.
*/

-- Cadena efectiva: la cadena configurada menos los pasos donde el
-- aprobador es el propio solicitante; si eso la vacia, cae al crudo (ultimo
-- recurso, ej. departamento de una sola persona); si la cadena cruda esta
-- vacia, cae a un solo paso de "RH" (el rh_admin mas antiguo).
create or replace function public.hr_effective_chain(p_employee_id uuid, p_flow text)
returns table(step_order int, rol text, employee_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with raw_chain as (
    select acs.step_order, acs.rol, acs.employee_id
    from public.approval_chain_steps acs
    join public.employees e on e.department_id = acs.department_id
    where e.id = p_employee_id and acs.flow = p_flow
  ),
  effective as (
    select * from raw_chain where employee_id <> p_employee_id
  )
  select * from effective
  where exists (select 1 from effective)
  union all
  select * from raw_chain
  where not exists (select 1 from effective) and exists (select 1 from raw_chain)
  union all
  select 1, 'RH', (select id from public.employees where role = 'rh_admin' order by created_at limit 1)
  where not exists (select 1 from raw_chain)
  order by step_order;
$$;
revoke all on function public.hr_effective_chain(uuid, text) from public;
grant execute on function public.hr_effective_chain(uuid, text) to authenticated;

create or replace function public.hr_effective_chain_length(p_employee_id uuid, p_flow text)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::int from public.hr_effective_chain(p_employee_id, p_flow);
$$;
revoke all on function public.hr_effective_chain_length(uuid, text) from public;
grant execute on function public.hr_effective_chain_length(uuid, text) to authenticated;

-- Posicion 0-indexada, igual que el acceso a arreglo effectiveChain[stepNumber]
-- del prototipo -- step_order es solo una clave de orden, no la posicion.
create or replace function public.hr_pending_approver(p_employee_id uuid, p_flow text, p_step_number int)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select employee_id from (
    select employee_id, row_number() over (order by step_order) - 1 as position
    from public.hr_effective_chain(p_employee_id, p_flow)
  ) ranked
  where position = p_step_number;
$$;
revoke all on function public.hr_pending_approver(uuid, text, int) from public;
grant execute on function public.hr_pending_approver(uuid, text, int) to authenticated;

-- Calculo puro (sin tocar tablas): dado el paso/estado actual y la
-- decision, da el nuevo estado/paso/historial. Espejo directo de
-- applyApprovalDecision en data.ts.
create or replace function public.hr_compute_decision(
  p_step_number int, p_total_steps int, p_historial jsonb,
  p_rol text, p_decision text,
  p_approver_id uuid, p_approver_nombre text, p_approver_puesto text, p_approver_firma_url text
) returns table(new_status text, new_step_number int, new_historial jsonb)
language sql
immutable
as $$
  select
    case when p_decision = 'rechazada' then 'rechazada'
         when p_step_number + 1 >= p_total_steps then 'autorizada'
         else 'pendiente' end,
    case when p_decision = 'rechazada' then p_step_number else p_step_number + 1 end,
    p_historial || jsonb_build_array(jsonb_build_object(
      'stepNumber', p_step_number,
      'rol', p_rol,
      'approverId', p_approver_id,
      'approverNombre', p_approver_nombre,
      'approverPuesto', p_approver_puesto,
      'approverFirmaUrl', p_approver_firma_url,
      'decision', p_decision,
      'fecha', now()
    ));
$$;

-- ============================================================
-- Permisos
-- ============================================================
create or replace function public.hr_resolve_permission_request(p_id uuid, p_decision text)
returns public.permission_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.permission_requests;
  v_acting_id uuid; v_approver_id uuid; v_rol text; v_computed record; v_acting record;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.permission_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if v_row.estatus <> 'pendiente' then raise exception 'Esta solicitud ya fue resuelta.'; end if;

  v_acting_id := public.hr_my_employee_id();
  v_approver_id := public.hr_pending_approver(v_row.employee_id, 'permisos', v_row.seguimiento_step_number);
  if not (public.hr_is_admin() or v_acting_id = v_approver_id) then
    raise exception 'No te corresponde aprobar esta solicitud.';
  end if;

  select rol into v_rol from public.hr_effective_chain(v_row.employee_id, 'permisos')
    order by step_order offset v_row.seguimiento_step_number limit 1;
  select nombre, puesto, firma_url into v_acting from public.employees where id = v_acting_id;

  select * into v_computed from public.hr_compute_decision(
    v_row.seguimiento_step_number, v_row.seguimiento_total_steps, v_row.historial,
    coalesce(v_rol, 'RH'), p_decision, v_acting_id, v_acting.nombre, v_acting.puesto, v_acting.firma_url);

  update public.permission_requests set
    estatus = v_computed.new_status, seguimiento_step_number = v_computed.new_step_number,
    seguimiento_status = v_computed.new_status, historial = v_computed.new_historial, updated_at = now()
  where id = p_id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_permission_request(uuid, text) from public;
grant execute on function public.hr_resolve_permission_request(uuid, text) to authenticated;

-- ============================================================
-- Vacaciones (ademas descuenta dias_disfrutados al cerrar en "autorizada")
-- ============================================================
create or replace function public.hr_resolve_vacation_request(p_id uuid, p_decision text)
returns public.vacation_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.vacation_requests;
  v_acting_id uuid; v_approver_id uuid; v_rol text; v_computed record; v_acting record;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.vacation_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if v_row.estado <> 'pendiente' then raise exception 'Esta solicitud ya fue resuelta.'; end if;

  v_acting_id := public.hr_my_employee_id();
  v_approver_id := public.hr_pending_approver(v_row.employee_id, 'vacaciones', v_row.seguimiento_step_number);
  if not (public.hr_is_admin() or v_acting_id = v_approver_id) then
    raise exception 'No te corresponde aprobar esta solicitud.';
  end if;

  select rol into v_rol from public.hr_effective_chain(v_row.employee_id, 'vacaciones')
    order by step_order offset v_row.seguimiento_step_number limit 1;
  select nombre, puesto, firma_url into v_acting from public.employees where id = v_acting_id;

  select * into v_computed from public.hr_compute_decision(
    v_row.seguimiento_step_number, v_row.seguimiento_total_steps, v_row.historial,
    coalesce(v_rol, 'RH'), p_decision, v_acting_id, v_acting.nombre, v_acting.puesto, v_acting.firma_url);

  update public.vacation_requests set
    estado = v_computed.new_status, seguimiento_step_number = v_computed.new_step_number,
    seguimiento_status = v_computed.new_status, historial = v_computed.new_historial, updated_at = now()
  where id = p_id returning * into v_row;

  if v_computed.new_status = 'autorizada' then
    update public.vacation_periods set dias_disfrutados = dias_disfrutados + v_row.cantidad_dias
    where id = (select id from public.vacation_periods
      where employee_id = v_row.employee_id and estatus = 'habilitado' order by anio desc limit 1);
  end if;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_vacation_request(uuid, text) from public;
grant execute on function public.hr_resolve_vacation_request(uuid, text) to authenticated;

-- ============================================================
-- Cancelacion de vacaciones
-- ============================================================
create or replace function public.hr_resolve_vacation_cancellation(p_id uuid, p_decision text)
returns public.vacation_cancellations
language plpgsql security definer set search_path = public as $$
declare
  v_row public.vacation_cancellations;
  v_acting_id uuid; v_approver_id uuid; v_rol text; v_computed record; v_acting record;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.vacation_cancellations where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if v_row.estado <> 'pendiente' then raise exception 'Esta solicitud ya fue resuelta.'; end if;

  v_acting_id := public.hr_my_employee_id();
  v_approver_id := public.hr_pending_approver(v_row.employee_id, 'cancelacion_vacaciones', v_row.seguimiento_step_number);
  if not (public.hr_is_admin() or v_acting_id = v_approver_id) then
    raise exception 'No te corresponde aprobar esta solicitud.';
  end if;

  select rol into v_rol from public.hr_effective_chain(v_row.employee_id, 'cancelacion_vacaciones')
    order by step_order offset v_row.seguimiento_step_number limit 1;
  select nombre, puesto, firma_url into v_acting from public.employees where id = v_acting_id;

  select * into v_computed from public.hr_compute_decision(
    v_row.seguimiento_step_number, v_row.seguimiento_total_steps, v_row.historial,
    coalesce(v_rol, 'RH'), p_decision, v_acting_id, v_acting.nombre, v_acting.puesto, v_acting.firma_url);

  update public.vacation_cancellations set
    estado = v_computed.new_status, seguimiento_step_number = v_computed.new_step_number,
    seguimiento_status = v_computed.new_status, historial = v_computed.new_historial, updated_at = now()
  where id = p_id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_vacation_cancellation(uuid, text) from public;
grant execute on function public.hr_resolve_vacation_cancellation(uuid, text) to authenticated;

-- ============================================================
-- Horas extra (ancla en requested_by, no en los empleados listados)
-- ============================================================
create or replace function public.hr_resolve_overtime_request(p_id uuid, p_decision text)
returns public.overtime_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.overtime_requests;
  v_acting_id uuid; v_approver_id uuid; v_rol text; v_computed record; v_acting record;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.overtime_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if v_row.estado <> 'pendiente' then raise exception 'Esta solicitud ya fue resuelta.'; end if;

  v_acting_id := public.hr_my_employee_id();
  v_approver_id := public.hr_pending_approver(v_row.requested_by, 'horas_extra', v_row.seguimiento_step_number);
  if not (public.hr_is_admin() or v_acting_id = v_approver_id) then
    raise exception 'No te corresponde aprobar esta solicitud.';
  end if;

  select rol into v_rol from public.hr_effective_chain(v_row.requested_by, 'horas_extra')
    order by step_order offset v_row.seguimiento_step_number limit 1;
  select nombre, puesto, firma_url into v_acting from public.employees where id = v_acting_id;

  select * into v_computed from public.hr_compute_decision(
    v_row.seguimiento_step_number, v_row.seguimiento_total_steps, v_row.historial,
    coalesce(v_rol, 'RH'), p_decision, v_acting_id, v_acting.nombre, v_acting.puesto, v_acting.firma_url);

  update public.overtime_requests set
    estado = v_computed.new_status, seguimiento_step_number = v_computed.new_step_number,
    seguimiento_status = v_computed.new_status, historial = v_computed.new_historial, updated_at = now()
  where id = p_id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_overtime_request(uuid, text) from public;
grant execute on function public.hr_resolve_overtime_request(uuid, text) to authenticated;

-- ============================================================
-- Reposicion
-- ============================================================
create or replace function public.hr_resolve_makeup_day_request(p_id uuid, p_decision text)
returns public.makeup_day_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.makeup_day_requests;
  v_acting_id uuid; v_approver_id uuid; v_rol text; v_computed record; v_acting record;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.makeup_day_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if v_row.estatus <> 'pendiente' then raise exception 'Esta solicitud ya fue resuelta.'; end if;

  v_acting_id := public.hr_my_employee_id();
  v_approver_id := public.hr_pending_approver(v_row.employee_id, 'reposicion', v_row.seguimiento_step_number);
  if not (public.hr_is_admin() or v_acting_id = v_approver_id) then
    raise exception 'No te corresponde aprobar esta solicitud.';
  end if;

  select rol into v_rol from public.hr_effective_chain(v_row.employee_id, 'reposicion')
    order by step_order offset v_row.seguimiento_step_number limit 1;
  select nombre, puesto, firma_url into v_acting from public.employees where id = v_acting_id;

  select * into v_computed from public.hr_compute_decision(
    v_row.seguimiento_step_number, v_row.seguimiento_total_steps, v_row.historial,
    coalesce(v_rol, 'RH'), p_decision, v_acting_id, v_acting.nombre, v_acting.puesto, v_acting.firma_url);

  update public.makeup_day_requests set
    estatus = v_computed.new_status, seguimiento_step_number = v_computed.new_step_number,
    seguimiento_status = v_computed.new_status, historial = v_computed.new_historial, updated_at = now()
  where id = p_id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_makeup_day_request(uuid, text) from public;
grant execute on function public.hr_resolve_makeup_day_request(uuid, text) to authenticated;

-- ============================================================
-- Home office
-- ============================================================
create or replace function public.hr_resolve_home_office_request(p_id uuid, p_decision text)
returns public.home_office_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.home_office_requests;
  v_acting_id uuid; v_approver_id uuid; v_rol text; v_computed record; v_acting record;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.home_office_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if v_row.estatus <> 'pendiente' then raise exception 'Esta solicitud ya fue resuelta.'; end if;

  v_acting_id := public.hr_my_employee_id();
  v_approver_id := public.hr_pending_approver(v_row.employee_id, 'home_office', v_row.seguimiento_step_number);
  if not (public.hr_is_admin() or v_acting_id = v_approver_id) then
    raise exception 'No te corresponde aprobar esta solicitud.';
  end if;

  select rol into v_rol from public.hr_effective_chain(v_row.employee_id, 'home_office')
    order by step_order offset v_row.seguimiento_step_number limit 1;
  select nombre, puesto, firma_url into v_acting from public.employees where id = v_acting_id;

  select * into v_computed from public.hr_compute_decision(
    v_row.seguimiento_step_number, v_row.seguimiento_total_steps, v_row.historial,
    coalesce(v_rol, 'RH'), p_decision, v_acting_id, v_acting.nombre, v_acting.puesto, v_acting.firma_url);

  update public.home_office_requests set
    estatus = v_computed.new_status, seguimiento_step_number = v_computed.new_step_number,
    seguimiento_status = v_computed.new_status, historial = v_computed.new_historial, updated_at = now()
  where id = p_id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_home_office_request(uuid, text) from public;
grant execute on function public.hr_resolve_home_office_request(uuid, text) to authenticated;

-- ============================================================
-- Viaje
-- ============================================================
create or replace function public.hr_resolve_travel_request(p_id uuid, p_decision text)
returns public.travel_requests
language plpgsql security definer set search_path = public as $$
declare
  v_row public.travel_requests;
  v_acting_id uuid; v_approver_id uuid; v_rol text; v_computed record; v_acting record;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.travel_requests where id = p_id for update;
  if not found then raise exception 'Solicitud no encontrada.'; end if;
  if v_row.estatus <> 'pendiente' then raise exception 'Esta solicitud ya fue resuelta.'; end if;

  v_acting_id := public.hr_my_employee_id();
  v_approver_id := public.hr_pending_approver(v_row.employee_id, 'viaje', v_row.seguimiento_step_number);
  if not (public.hr_is_admin() or v_acting_id = v_approver_id) then
    raise exception 'No te corresponde aprobar esta solicitud.';
  end if;

  select rol into v_rol from public.hr_effective_chain(v_row.employee_id, 'viaje')
    order by step_order offset v_row.seguimiento_step_number limit 1;
  select nombre, puesto, firma_url into v_acting from public.employees where id = v_acting_id;

  select * into v_computed from public.hr_compute_decision(
    v_row.seguimiento_step_number, v_row.seguimiento_total_steps, v_row.historial,
    coalesce(v_rol, 'RH'), p_decision, v_acting_id, v_acting.nombre, v_acting.puesto, v_acting.firma_url);

  update public.travel_requests set
    estatus = v_computed.new_status, seguimiento_step_number = v_computed.new_step_number,
    seguimiento_status = v_computed.new_status, historial = v_computed.new_historial, updated_at = now()
  where id = p_id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_travel_request(uuid, text) from public;
grant execute on function public.hr_resolve_travel_request(uuid, text) to authenticated;

-- ============================================================
-- Registro manual de asistencia (1 solo paso: primer aprobador de
-- "permisos", no pasa por el motor de cadena completo)
-- ============================================================
create or replace function public.hr_resolve_manual_attendance(p_id uuid, p_decision text)
returns public.attendance_records
language plpgsql security definer set search_path = public as $$
declare
  v_row public.attendance_records;
begin
  if p_decision not in ('autorizada','rechazada') then raise exception 'Decisión inválida.'; end if;
  select * into v_row from public.attendance_records where id = p_id for update;
  if not found then raise exception 'Registro no encontrado.'; end if;
  if v_row.estatus_entrada <> 'pendiente' then raise exception 'Este registro ya fue resuelto.'; end if;
  if not (public.hr_is_admin() or public.hr_is_first_permisos_approver(v_row.employee_id)) then
    raise exception 'No te corresponde autorizar este registro.';
  end if;
  update public.attendance_records set
    estatus_entrada = p_decision,
    hora_entrada = case when p_decision = 'rechazada' then null else hora_entrada end
  where id = p_id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_manual_attendance(uuid, text) from public;
grant execute on function public.hr_resolve_manual_attendance(uuid, text) to authenticated;
