-- ID del empleado en el reloj BioStar, aparte de la clave de nomina: suelen ser
-- numeros distintos. El enlace de checadas es por reloj_id y la clave de nomina
-- queda solo como dato de nomina.

alter table public.employees add column if not exists reloj_id text not null default '';

-- Un ID del reloj no puede ser de dos empleados ("7" = "007").
create unique index if not exists uq_employees_reloj_id
  on public.employees (public.hr_normalize_clave(reloj_id))
  where reloj_id <> '';

-- Cada empleado puede editar su propia fila; el ID del reloj y la clave de
-- nomina solo los cambia RH (si no, alguien podria quedarse con las checadas
-- de otro).
create or replace function public.hr_prevent_self_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.hr_is_admin() then
    return new;
  end if;
  if new.role is distinct from old.role
     or new.activo is distinct from old.activo
     or new.department_id is distinct from old.department_id
     or new.correo is distinct from old.correo
     or new.reloj_id is distinct from old.reloj_id
     or new.clave_nomina is distinct from old.clave_nomina then
    raise exception 'No puedes cambiar tu propio rol, departamento, estado activo, correo, clave de nómina o ID en reloj.';
  end if;
  return new;
end;
$$;

-- Mismo cuerpo que en 20261210000001; solo cambia el enlace a reloj_id.
create or replace function public.hr_ingest_clock_punches(p_punches jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recibidas int := coalesce(jsonb_array_length(p_punches), 0);
  v_nuevas int;
  v_dias int := 0;
  v_sin_empleado int;
  v_dia record;
  v_result jsonb;
begin
  if not public.hr_is_service_role() then
    raise exception 'Solo el conector del reloj puede registrar checadas.';
  end if;

  insert into public.clock_punches (source_event_id, biostar_user_id, device_id, event_code, punched_at)
  select x.event_id, btrim(x.user_id), x.device_id, x.event_code, x.datetime
  from jsonb_to_recordset(coalesce(p_punches, '[]'::jsonb))
    as x(event_id text, user_id text, device_id text, event_code int, datetime timestamptz)
  where x.event_id is not null and coalesce(btrim(x.user_id), '') <> '' and x.datetime is not null
  on conflict (source, source_event_id) do nothing;
  get diagnostics v_nuevas = row_count;

  -- Enlaza con el empleado por su ID en el reloj. Tambien reintenta checadas
  -- viejas sin empleado (p. ej. antes de capturar su ID).
  update public.clock_punches cp
  set employee_id = m.id
  from (
    select hr_normalize_clave(reloj_id) as clave, (array_agg(id))[1] as id
    from public.employees
    where activo and reloj_id <> ''
    group by hr_normalize_clave(reloj_id)
    having count(*) = 1
  ) m
  where cp.employee_id is null
    and public.hr_normalize_clave(cp.biostar_user_id) = m.clave;

  for v_dia in
    select distinct employee_id, (punched_at at time zone 'America/Mexico_City')::date as fecha
    from public.clock_punches
    where processed_at is null and employee_id is not null
    order by 2
  loop
    perform public.hr_apply_clock_day(v_dia.employee_id, v_dia.fecha);
    v_dias := v_dias + 1;
  end loop;

  update public.clock_punches set processed_at = now()
  where processed_at is null and employee_id is not null;

  select count(*) into v_sin_empleado from public.clock_punches where employee_id is null;

  v_result := jsonb_build_object(
    'recibidas', v_recibidas, 'nuevas', v_nuevas,
    'dias_actualizados', v_dias, 'sin_empleado', v_sin_empleado);

  update public.clock_sync_state set
    last_punch_at = greatest(last_punch_at, (select max(punched_at) from public.clock_punches)),
    last_run_at = now(),
    last_result = v_result
  where id = 1;

  return v_result;
end;
$$;
revoke all on function public.hr_ingest_clock_punches(jsonb) from public, anon, authenticated;
grant execute on function public.hr_ingest_clock_punches(jsonb) to service_role;
