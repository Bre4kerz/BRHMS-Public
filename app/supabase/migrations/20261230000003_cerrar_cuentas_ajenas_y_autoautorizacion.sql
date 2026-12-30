-- Cierra dos huecos de la API (la app ya se comportaba bien):
--   1. Una cuenta sin empleado ligado podia leer el directorio completo, y la
--      liga se hacia antes de confirmar el correo.
--   2. Un empleado podia crear su solicitud ya autorizada, o con menos pasos de
--      aprobacion de los que le tocan.

-- 1a. Catalogos y directorio: solo cuentas ligadas a un empleado.
alter policy "employees_select_all_authenticated" on public.employees
  using ((select public.hr_my_employee_id()) is not null);
alter policy "departments_select_all" on public.departments
  using ((select public.hr_my_employee_id()) is not null);
alter policy "approval_chain_steps_select_all" on public.approval_chain_steps
  using ((select public.hr_my_employee_id()) is not null);
alter policy "permiso_motivos_select" on public.permiso_motivos
  using ((select public.hr_my_employee_id()) is not null);
alter policy "dias_festivos_select" on public.dias_festivos
  using ((select public.hr_my_employee_id()) is not null);

-- 1b. La cuenta se liga al empleado solo cuando el correo ya esta confirmado.
drop trigger if exists trg_link_new_auth_user on auth.users;
create trigger trg_link_new_auth_user
  after insert or update of email_confirmed_at on auth.users
  for each row when (new.email_confirmed_at is not null)
  execute function public.hr_link_new_auth_user();

-- 2. Toda solicitud creada desde la app nace pendiente, sin historial y con los
--    pasos de su cadena real. Las cargas por SQL o service_role no cambian.
create or replace function public.hr_force_pending_request()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_employee_id uuid := coalesce(to_jsonb(new) ->> 'employee_id', to_jsonb(new) ->> 'requested_by')::uuid;
begin
  if current_user <> 'authenticated' then return new; end if;
  -- Cada tabla tiene "estado" o "estatus"; la llave que no existe se ignora.
  return jsonb_populate_record(new, jsonb_build_object(
    'estado', 'pendiente',
    'estatus', 'pendiente',
    'seguimiento_status', 'pendiente',
    'seguimiento_step_number', 0,
    'seguimiento_total_steps', greatest(public.hr_effective_chain_length(v_employee_id, tg_argv[0]), 1),
    'historial', '[]'::jsonb
  ));
end;
$$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('permission_requests', 'permisos'),
    ('vacation_requests', 'vacaciones'),
    ('vacation_cancellations', 'cancelacion_vacaciones'),
    ('overtime_requests', 'horas_extra'),
    ('makeup_day_requests', 'reposicion'),
    ('home_office_requests', 'home_office'),
    ('travel_requests', 'viaje')
  ) as t(tabla, flujo) loop
    execute format('drop trigger if exists trg_force_pending on public.%I', r.tabla);
    execute format(
      'create trigger trg_force_pending before insert on public.%I for each row execute function public.hr_force_pending_request(%L)',
      r.tabla, r.flujo);
  end loop;
end $$;

-- A una solicitud de horas extra ya resuelta no se le agregan empleados.
alter policy "overtime_request_employees_insert_self" on public.overtime_request_employees
  with check (exists (
    select 1 from public.overtime_requests r
    where r.id = overtime_request_id
      and r.requested_by = public.hr_my_employee_id()
      and r.estado = 'pendiente'
  ));

-- Con dias negativos, autorizar vacaciones sumaba saldo en vez de restarlo.
alter table public.vacation_requests drop constraint if exists vacation_requests_dias_positivos;
alter table public.vacation_requests add constraint vacation_requests_dias_positivos check (cantidad_dias > 0);
alter table public.vacation_cancellations drop constraint if exists vacation_cancellations_dias_positivos;
alter table public.vacation_cancellations add constraint vacation_cancellations_dias_positivos check (cantidad_dias > 0);
