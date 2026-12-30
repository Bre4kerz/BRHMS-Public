-- Conexion con el reloj checador fisico (Suprema BioStar 2).
--
-- El conector local (repo: connector/) lee las checadas exitosas con la API
-- REST de BioStar 2 (/api/events/search) y las manda a la Edge Function
-- "ingest-punches", que llama a hr_ingest_clock_punches con la service role.
-- Nada de esto se escribe desde el navegador.
--
-- Decisiones del usuario (2026-12-10):
--   * El user_id de BioStar es la clave de nomina del empleado
--     (employees.clave_nomina). Se comparan sin ceros a la izquierda:
--     "7" en BioStar = "007" en BRHMS.
--   * Si el dia ya tiene una entrada manual (pendiente, autorizada o
--     rechazada) y llega una checada del reloj, gana el reloj: el registro
--     pasa a origen 'reloj' / estatus 'automatica'. Lo que habia capturado
--     el empleado a mano se guarda en manual_reemplazado (y su GPS/foto/IP
--     se quedan en sus columnas) para que siga en el historial.
--
-- Regla de entrada/salida (la misma idea que ProcesarRegistrosBiometricos
-- del sistema anterior, pero por dia completo y sin cursores): por empleado
-- y dia local (America/Mexico_City), la primera checada es la entrada y la
-- ultima es la salida solo si pasan mas de 60 min entre ambas. Turno unico
-- de dia (08:30-17:30), asi que no se cruzan medianoches.

-- 1. Checadas crudas -----------------------------------------------------
create table if not exists public.clock_punches (
  id bigserial primary key,
  source text not null default 'biostar2',
  source_event_id text not null,
  biostar_user_id text not null,
  device_id text,
  event_code int,
  punched_at timestamptz not null,
  employee_id uuid references public.employees(id) on delete set null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (source, source_event_id)
);
create index if not exists idx_clock_punches_employee_punched on public.clock_punches(employee_id, punched_at);
create index if not exists idx_clock_punches_pending on public.clock_punches(processed_at) where processed_at is null;
alter table public.clock_punches enable row level security;

create policy "clock_punches_select_admin" on public.clock_punches
  for select to authenticated using (public.hr_is_admin());

-- 2. Estado de la sincronizacion (una sola fila) --------------------------
create table if not exists public.clock_sync_state (
  id int primary key default 1 check (id = 1),
  last_punch_at timestamptz,
  last_run_at timestamptz,
  last_result jsonb
);
insert into public.clock_sync_state (id) values (1) on conflict (id) do nothing;
alter table public.clock_sync_state enable row level security;

create policy "clock_sync_state_select_admin" on public.clock_sync_state
  for select to authenticated using (public.hr_is_admin());

-- 3. Respaldo de la entrada manual que el reloj reemplazo ----------------
alter table public.attendance_records
  add column if not exists manual_reemplazado jsonb;

-- 4. Helpers --------------------------------------------------------------
create or replace function public.hr_normalize_clave(p text)
returns text
language sql
immutable
as $$
  select coalesce(nullif(ltrim(btrim(coalesce(p, '')), '0'), ''), case when btrim(coalesce(p, '')) = '' then '' else '0' end);
$$;

-- La Edge Function usa la service role; su JWT trae role = service_role.
create or replace function public.hr_is_service_role()
returns boolean
language sql
stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role';
$$;

-- El trigger que protege attendance_records solo dejaba pasar a rh_admin o
-- al primer aprobador; la service role no tiene auth.uid(), asi que el
-- procesamiento del reloj truena sin esta excepcion.
create or replace function public.hr_guard_attendance_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.hr_is_service_role() or public.hr_is_admin() or public.hr_is_first_permisos_approver(new.employee_id) then
    return new;
  end if;
  if new.estatus_entrada is distinct from old.estatus_entrada
     or new.hora_entrada is distinct from old.hora_entrada
     or new.origen_entrada is distinct from old.origen_entrada then
    raise exception 'Solo quien aprueba tus permisos puede autorizar un registro de entrada.';
  end if;
  return new;
end;
$$;

-- 5. Aplica todas las checadas de un empleado en un dia ------------------
create or replace function public.hr_apply_clock_day(p_employee_id uuid, p_fecha date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_primera timestamp;
  v_ultima timestamp;
  v_entrada time;
  v_salida time;
  v_rec public.attendance_records;
begin
  select min(punched_at at time zone 'America/Mexico_City'), max(punched_at at time zone 'America/Mexico_City')
    into v_primera, v_ultima
  from public.clock_punches
  where employee_id = p_employee_id
    and (punched_at at time zone 'America/Mexico_City')::date = p_fecha;

  if v_primera is null then
    return;
  end if;

  v_entrada := date_trunc('minute', v_primera)::time;
  v_salida := case when v_ultima - v_primera > interval '60 minutes'
                   then date_trunc('minute', v_ultima)::time end;

  select * into v_rec from public.attendance_records
  where employee_id = p_employee_id and fecha = p_fecha
  for update;

  if not found then
    insert into public.attendance_records (employee_id, fecha, hora_entrada, hora_salida, origen_entrada, estatus_entrada)
    values (p_employee_id, p_fecha, v_entrada, v_salida, 'reloj', 'automatica');
    return;
  end if;

  update public.attendance_records set
    hora_entrada = v_entrada,
    -- Si el reloj no tiene salida todavia, se respeta un check-out hecho en la app.
    hora_salida = coalesce(v_salida, v_rec.hora_salida),
    origen_entrada = 'reloj',
    estatus_entrada = 'automatica',
    manual_reemplazado = case
      when v_rec.origen_entrada = 'manual' then jsonb_build_object(
        'hora_entrada', to_char(v_rec.hora_entrada, 'HH24:MI'),
        'estatus_entrada', v_rec.estatus_entrada,
        'reemplazado_at', now())
      else v_rec.manual_reemplazado
    end
  where id = v_rec.id;
end;
$$;
revoke all on function public.hr_apply_clock_day(uuid, date) from public, anon, authenticated;

-- 6. Punto de entrada del conector ---------------------------------------
-- p_punches: [{ "event_id": "...", "user_id": "...", "device_id": "...",
--               "event_code": 4867, "datetime": "2026-12-10T14:31:05Z" }, ...]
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

  -- Enlaza con el empleado. Tambien reintenta checadas viejas que no tenian
  -- empleado (p. ej. antes de capturar su clave). Solo si la clave es unica.
  update public.clock_punches cp
  set employee_id = m.id
  from (
    select hr_normalize_clave(clave_nomina) as clave, (array_agg(id))[1] as id
    from public.employees
    where activo and btrim(clave_nomina) <> ''
    group by hr_normalize_clave(clave_nomina)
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

-- 7. Lista para RH: IDs del reloj que no corresponden a ningun empleado --
create or replace function public.hr_clock_unmatched_users()
returns table (biostar_user_id text, checadas bigint, ultima timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select cp.biostar_user_id, count(*), max(cp.punched_at)
  from public.clock_punches cp
  where cp.employee_id is null and public.hr_is_admin()
  group by cp.biostar_user_id
  order by 3 desc;
$$;
revoke all on function public.hr_clock_unmatched_users() from public, anon;
grant execute on function public.hr_clock_unmatched_users() to authenticated;
