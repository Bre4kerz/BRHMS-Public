-- Al aprobar una cancelacion de vacaciones, hr_resolve_vacation_cancellation
-- nunca restauraba el saldo (a diferencia de hr_resolve_vacation_request, que
-- si descuenta al aprobar la solicitud original). Redefine la funcion
-- agregando el mismo bloque con el signo invertido.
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

  if v_computed.new_status = 'autorizada' then
    update public.vacation_periods set dias_disfrutados = dias_disfrutados - v_row.cantidad_dias
    where id = (select id from public.vacation_periods
      where employee_id = v_row.employee_id and estatus = 'habilitado' order by anio desc limit 1);
  end if;
  return v_row;
end; $$;
revoke all on function public.hr_resolve_vacation_cancellation(uuid, text) from public;
grant execute on function public.hr_resolve_vacation_cancellation(uuid, text) to authenticated;
