/*
  # Esquema base de BRHMS: empleados, departamentos, cadenas de aprobacion,
  asistencia, vacaciones, catalogo de motivos y las 7 solicitudes.

  ## Resumen
  Un proyecto de Supabase nuevo y propio para BRHMS (no comparte auth.users
  con otros proyectos del mismo autor). RLS se habilita en cada tabla con
  politicas de lectura y de "autoservicio" (insertar lo propio, editar solo
  lo que a uno le corresponde). Las 7 tablas de solicitud NO reciben una
  politica de UPDATE para aprobadores normales: resolver un paso de
  aprobacion pasa por una funcion RPC SECURITY DEFINER (ver la migracion de
  motor de aprobacion) para cerrar la condicion de carrera de dos
  aprobadores resolviendo al mismo tiempo y para que el servidor, no el
  cliente, decida si de verdad era su turno.

  Orden deliberado: las tablas que los helpers de RLS consultan
  (departments, employees, approval_chain_steps) se crean PRIMERO, sin
  politicas todavia; luego los helpers (que ya pueden referenciarlas); al
  final las politicas de esas 3 tablas y todo lo demas. Una funcion
  `language sql` resuelve sus referencias a tablas al crearse, a
  diferencia de plpgsql -- crearla antes de que la tabla exista falla.
*/

-- ============================================================
-- Tablas base (sin politicas todavia)
-- ============================================================

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  clave_nomina text not null default '',
  nombre text not null,
  correo text not null unique,
  fecha_ingreso date not null default current_date,
  department_id uuid references public.departments(id) on delete set null,
  area text not null default '',
  puesto text not null default '',
  turno text not null default 'GENERAL',
  role text not null default 'empleado' check (role in ('empleado','coordinador','rh_admin')),
  activo boolean not null default true,
  firma_url text,
  mfa_method text not null default 'ninguno' check (mfa_method in ('ninguno','app','correo')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_employees_department_id on public.employees(department_id);
create index if not exists idx_employees_user_id on public.employees(user_id);

create table if not exists public.approval_chain_steps (
  id uuid primary key default gen_random_uuid(),
  department_id uuid not null references public.departments(id) on delete cascade,
  flow text not null check (flow in (
    'permisos','vacaciones','horas_extra','reposicion','home_office','viaje','cancelacion_vacaciones'
  )),
  step_order int not null,
  rol text not null,
  employee_id uuid not null references public.employees(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (department_id, flow, step_order)
);
create index if not exists idx_approval_chain_steps_dept_flow
  on public.approval_chain_steps(department_id, flow, step_order);

-- ============================================================
-- Helpers de identidad / rol, usados por el resto de politicas
-- ============================================================

create or replace function public.hr_employee_id_for(p_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.employees where user_id = p_user_id;
$$;
revoke all on function public.hr_employee_id_for(uuid) from public;

create or replace function public.hr_my_employee_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select public.hr_employee_id_for(auth.uid());
$$;
revoke all on function public.hr_my_employee_id() from public;
grant execute on function public.hr_my_employee_id() to authenticated;

create or replace function public.hr_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.employees
    where user_id = auth.uid() and role = 'rh_admin' and activo
  );
$$;
revoke all on function public.hr_is_admin() from public;
grant execute on function public.hr_is_admin() to authenticated;

create or replace function public.hr_is_approver(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.approval_chain_steps where employee_id = p_employee_id
  );
$$;
revoke all on function public.hr_is_approver(uuid) from public;
grant execute on function public.hr_is_approver(uuid) to authenticated;

create or replace function public.hr_is_first_permisos_approver(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.employees e
    join public.approval_chain_steps acs
      on acs.department_id = e.department_id and acs.flow = 'permisos'
    where e.id = p_employee_id
      and acs.employee_id = public.hr_my_employee_id()
      and acs.step_order = (
        select min(step_order) from public.approval_chain_steps
        where department_id = e.department_id and flow = 'permisos'
      )
  );
$$;
revoke all on function public.hr_is_first_permisos_approver(uuid) from public;
grant execute on function public.hr_is_first_permisos_approver(uuid) to authenticated;

create or replace function public.hr_can_view_request(p_employee_id uuid, p_flow text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_employee_id = public.hr_my_employee_id()
    or public.hr_is_admin()
    or exists (
      select 1
      from public.employees e
      join public.approval_chain_steps acs
        on acs.department_id = e.department_id and acs.flow = p_flow
      where e.id = p_employee_id
        and acs.employee_id = public.hr_my_employee_id()
    );
$$;
revoke all on function public.hr_can_view_request(uuid, text) from public;
grant execute on function public.hr_can_view_request(uuid, text) to authenticated;

-- ============================================================
-- RLS + politicas de departments / employees / approval_chain_steps
-- ============================================================

alter table public.departments enable row level security;
create policy "departments_select_all" on public.departments
  for select to authenticated using (true);
create policy "departments_write_admin" on public.departments
  for all to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

alter table public.employees enable row level security;

-- Un empleado normal puede actualizar su propia fila (ej. su firma), pero
-- no su propio rol/departamento/estado activo/correo -- eso solo rh_admin.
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
     or new.correo is distinct from old.correo then
    raise exception 'No puedes cambiar tu propio rol, departamento, estado activo o correo.';
  end if;
  return new;
end;
$$;

create trigger trg_prevent_self_privilege_escalation
  before update on public.employees
  for each row execute function public.hr_prevent_self_privilege_escalation();

create policy "employees_select_all_authenticated" on public.employees
  for select to authenticated using (true);
create policy "employees_insert_admin" on public.employees
  for insert to authenticated with check (public.hr_is_admin());
create policy "employees_update_self_or_admin" on public.employees
  for update to authenticated
  using (user_id = auth.uid() or public.hr_is_admin())
  with check (user_id = auth.uid() or public.hr_is_admin());

alter table public.approval_chain_steps enable row level security;
create policy "approval_chain_steps_select_all" on public.approval_chain_steps
  for select to authenticated using (true);
create policy "approval_chain_steps_write_admin" on public.approval_chain_steps
  for all to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

-- ============================================================
-- Vacaciones (saldo) -- la escritura normal pasa por el motor de
-- aprobacion (descuenta dias_disfrutados al resolver), por eso solo
-- rh_admin tiene escritura directa aqui.
-- ============================================================

create table if not exists public.vacation_periods (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  anio int not null,
  dias_totales int not null default 0,
  dias_habilitados int not null default 0,
  dias_disfrutados int not null default 0,
  fecha_vence date not null,
  estatus text not null default 'por_habilitar' check (estatus in ('por_habilitar','habilitado','vencido')),
  created_at timestamptz not null default now()
);
alter table public.vacation_periods enable row level security;
create index if not exists idx_vacation_periods_employee_id on public.vacation_periods(employee_id);

create policy "vacation_periods_select" on public.vacation_periods
  for select to authenticated
  using (employee_id = public.hr_my_employee_id() or public.hr_is_admin());
create policy "vacation_periods_write_admin" on public.vacation_periods
  for all to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

-- ============================================================
-- Asistencia (checador) y comida -- autoservicio simple, sin cadena de
-- aprobacion multi-paso (un registro manual de entrada solo necesita el
-- primer aprobador de "permisos" del empleado, no el motor completo).
-- ============================================================

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  fecha date not null,
  hora_entrada time,
  hora_salida time,
  origen_entrada text not null default 'reloj' check (origen_entrada in ('reloj','manual')),
  estatus_entrada text not null default 'automatica' check (estatus_entrada in ('automatica','pendiente','autorizada','rechazada')),
  created_at timestamptz not null default now(),
  unique (employee_id, fecha)
);
alter table public.attendance_records enable row level security;

-- Un empleado normal solo puede tocar su hora de salida; aprobar un
-- registro manual de entrada es cosa del primer aprobador de "permisos"
-- (o de rh_admin), nunca de uno mismo.
create or replace function public.hr_guard_attendance_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.hr_is_admin() or public.hr_is_first_permisos_approver(new.employee_id) then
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

create trigger trg_guard_attendance_self_update
  before update on public.attendance_records
  for each row execute function public.hr_guard_attendance_self_update();

create policy "attendance_records_select" on public.attendance_records
  for select to authenticated
  using (
    employee_id = public.hr_my_employee_id()
    or public.hr_is_admin()
    or public.hr_is_first_permisos_approver(employee_id)
  );
create policy "attendance_records_insert_self" on public.attendance_records
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "attendance_records_update_self_or_approver" on public.attendance_records
  for update to authenticated
  using (
    employee_id = public.hr_my_employee_id()
    or public.hr_is_admin()
    or public.hr_is_first_permisos_approver(employee_id)
  )
  with check (
    employee_id = public.hr_my_employee_id()
    or public.hr_is_admin()
    or public.hr_is_first_permisos_approver(employee_id)
  );

create table if not exists public.meal_breaks (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  fecha date not null,
  hora_inicio time,
  hora_termino time,
  created_at timestamptz not null default now(),
  unique (employee_id, fecha)
);
alter table public.meal_breaks enable row level security;

create policy "meal_breaks_select" on public.meal_breaks
  for select to authenticated
  using (employee_id = public.hr_my_employee_id() or public.hr_is_admin());
create policy "meal_breaks_insert_self" on public.meal_breaks
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "meal_breaks_update_self" on public.meal_breaks
  for update to authenticated
  using (employee_id = public.hr_my_employee_id() or public.hr_is_admin())
  with check (employee_id = public.hr_my_employee_id() or public.hr_is_admin());

-- ============================================================
-- Catalogo estatico de motivos de permiso
-- ============================================================

create table if not exists public.permiso_motivos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('con_goce','sin_goce','incapacidad','entrada_tardia')),
  motivo text not null,
  requiere_evidencia boolean not null default false
);
alter table public.permiso_motivos enable row level security;

create policy "permiso_motivos_select" on public.permiso_motivos
  for select to authenticated using (true);
create policy "permiso_motivos_write_admin" on public.permiso_motivos
  for all to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

insert into public.permiso_motivos (tipo, motivo, requiere_evidencia) values
  ('con_goce', 'Cita médica de rutina', false),
  ('con_goce', 'Trámite oficial (INE, pasaporte, etc.)', false),
  ('sin_goce', 'Trámite personal', false),
  ('sin_goce', 'Trámite familiar', false),
  ('incapacidad', 'Enfermedad general', true),
  ('incapacidad', 'Accidente de trabajo', true),
  ('entrada_tardia', 'Tráfico / clima', false),
  ('entrada_tardia', 'Cita médica propia', false),
  ('entrada_tardia', 'Trámite urgente', false)
on conflict do nothing;

-- ============================================================
-- Permisos
-- ============================================================

create table if not exists public.permission_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  tipo text not null check (tipo in ('con_goce','sin_goce','incapacidad','entrada_tardia')),
  motivo_id uuid references public.permiso_motivos(id),
  fecha_inicio date not null,
  fecha_fin date not null,
  comentarios text not null default '',
  evidencia_url text,
  hora_compensacion time,
  estatus text not null default 'pendiente' check (estatus in ('pendiente','autorizada','rechazada')),
  solicitante_nombre text not null,
  solicitante_puesto text not null,
  solicitante_firma_url text,
  seguimiento_step_number int not null default 0,
  seguimiento_total_steps int not null default 1,
  seguimiento_status text not null default 'pendiente' check (seguimiento_status in ('pendiente','autorizada','rechazada')),
  historial jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.permission_requests enable row level security;
create index if not exists idx_permission_requests_employee on public.permission_requests(employee_id);

create policy "permission_requests_select" on public.permission_requests
  for select to authenticated using (public.hr_can_view_request(employee_id, 'permisos'));
create policy "permission_requests_insert_self" on public.permission_requests
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "permission_requests_update_admin" on public.permission_requests
  for update to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

-- ============================================================
-- Vacaciones
-- ============================================================

create table if not exists public.vacation_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  fecha_inicio date not null,
  fecha_fin date not null,
  cantidad_dias int not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','autorizada','rechazada')),
  solicitante_nombre text not null,
  solicitante_puesto text not null,
  solicitante_firma_url text,
  seguimiento_step_number int not null default 0,
  seguimiento_total_steps int not null default 1,
  seguimiento_status text not null default 'pendiente' check (seguimiento_status in ('pendiente','autorizada','rechazada')),
  historial jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vacation_requests enable row level security;
create index if not exists idx_vacation_requests_employee on public.vacation_requests(employee_id);

create policy "vacation_requests_select" on public.vacation_requests
  for select to authenticated using (public.hr_can_view_request(employee_id, 'vacaciones'));
create policy "vacation_requests_insert_self" on public.vacation_requests
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "vacation_requests_update_admin" on public.vacation_requests
  for update to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

create table if not exists public.vacation_cancellations (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  vacation_request_id uuid not null references public.vacation_requests(id) on delete cascade,
  cantidad_dias int not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','autorizada','rechazada')),
  solicitante_nombre text not null,
  solicitante_puesto text not null,
  solicitante_firma_url text,
  seguimiento_step_number int not null default 0,
  seguimiento_total_steps int not null default 1,
  seguimiento_status text not null default 'pendiente' check (seguimiento_status in ('pendiente','autorizada','rechazada')),
  historial jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vacation_cancellations enable row level security;
create index if not exists idx_vacation_cancellations_employee on public.vacation_cancellations(employee_id);

create policy "vacation_cancellations_select" on public.vacation_cancellations
  for select to authenticated using (public.hr_can_view_request(employee_id, 'cancelacion_vacaciones'));
create policy "vacation_cancellations_insert_self" on public.vacation_cancellations
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "vacation_cancellations_update_admin" on public.vacation_cancellations
  for update to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

-- ============================================================
-- Horas extra (la pide un coordinador para varios empleados de su equipo)
-- ============================================================

create table if not exists public.overtime_requests (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references public.employees(id) on delete cascade,
  origen text not null default '',
  fecha_solicitud date not null default current_date,
  estado text not null default 'pendiente' check (estado in ('pendiente','autorizada','rechazada')),
  solicitante_nombre text not null,
  solicitante_puesto text not null,
  solicitante_firma_url text,
  seguimiento_step_number int not null default 0,
  seguimiento_total_steps int not null default 1,
  seguimiento_status text not null default 'pendiente' check (seguimiento_status in ('pendiente','autorizada','rechazada')),
  historial jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.overtime_requests enable row level security;
create index if not exists idx_overtime_requests_requested_by on public.overtime_requests(requested_by);

create policy "overtime_requests_select" on public.overtime_requests
  for select to authenticated using (public.hr_can_view_request(requested_by, 'horas_extra'));
create policy "overtime_requests_insert_self" on public.overtime_requests
  for insert to authenticated with check (requested_by = public.hr_my_employee_id());
create policy "overtime_requests_update_admin" on public.overtime_requests
  for update to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

create table if not exists public.overtime_request_employees (
  id uuid primary key default gen_random_uuid(),
  overtime_request_id uuid not null references public.overtime_requests(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  nombre text not null,
  horas numeric(5,2) not null check (horas > 0)
);
alter table public.overtime_request_employees enable row level security;
create index if not exists idx_overtime_request_employees_request
  on public.overtime_request_employees(overtime_request_id);

create policy "overtime_request_employees_select" on public.overtime_request_employees
  for select to authenticated
  using (exists (
    select 1 from public.overtime_requests r
    where r.id = overtime_request_id and public.hr_can_view_request(r.requested_by, 'horas_extra')
  ));
create policy "overtime_request_employees_insert_self" on public.overtime_request_employees
  for insert to authenticated
  with check (exists (
    select 1 from public.overtime_requests r
    where r.id = overtime_request_id and r.requested_by = public.hr_my_employee_id()
  ));

-- ============================================================
-- Reposicion
-- ============================================================

create table if not exists public.makeup_day_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  dia_a_reponer date not null,
  dia_reposicion date not null,
  estatus text not null default 'pendiente' check (estatus in ('pendiente','autorizada','rechazada')),
  solicitante_nombre text not null,
  solicitante_puesto text not null,
  solicitante_firma_url text,
  seguimiento_step_number int not null default 0,
  seguimiento_total_steps int not null default 1,
  seguimiento_status text not null default 'pendiente' check (seguimiento_status in ('pendiente','autorizada','rechazada')),
  historial jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.makeup_day_requests enable row level security;
create index if not exists idx_makeup_day_requests_employee on public.makeup_day_requests(employee_id);

create policy "makeup_day_requests_select" on public.makeup_day_requests
  for select to authenticated using (public.hr_can_view_request(employee_id, 'reposicion'));
create policy "makeup_day_requests_insert_self" on public.makeup_day_requests
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "makeup_day_requests_update_admin" on public.makeup_day_requests
  for update to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

-- ============================================================
-- Home office
-- ============================================================

create table if not exists public.home_office_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  dia_home_office date not null,
  estatus text not null default 'pendiente' check (estatus in ('pendiente','autorizada','rechazada')),
  solicitante_nombre text not null,
  solicitante_puesto text not null,
  solicitante_firma_url text,
  seguimiento_step_number int not null default 0,
  seguimiento_total_steps int not null default 1,
  seguimiento_status text not null default 'pendiente' check (seguimiento_status in ('pendiente','autorizada','rechazada')),
  historial jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.home_office_requests enable row level security;
create index if not exists idx_home_office_requests_employee on public.home_office_requests(employee_id);

create policy "home_office_requests_select" on public.home_office_requests
  for select to authenticated using (public.hr_can_view_request(employee_id, 'home_office'));
create policy "home_office_requests_insert_self" on public.home_office_requests
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "home_office_requests_update_admin" on public.home_office_requests
  for update to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

-- ============================================================
-- Viaje (folio secuencial -- length+1 del arreglo falso no es seguro para
-- concurrencia real)
-- ============================================================

create sequence if not exists public.travel_request_folio_seq start 1;

create table if not exists public.travel_requests (
  id uuid primary key default gen_random_uuid(),
  folio text not null unique
    default ('V-' || lpad(nextval('public.travel_request_folio_seq')::text, 4, '0')),
  employee_id uuid not null references public.employees(id) on delete cascade,
  nombre_empleado text not null,
  tipo_solicitud text not null,
  periodo_inicio date not null,
  periodo_fin date not null,
  estatus text not null default 'pendiente' check (estatus in ('pendiente','autorizada','rechazada')),
  solicitante_nombre text not null,
  solicitante_puesto text not null,
  solicitante_firma_url text,
  seguimiento_step_number int not null default 0,
  seguimiento_total_steps int not null default 1,
  seguimiento_status text not null default 'pendiente' check (seguimiento_status in ('pendiente','autorizada','rechazada')),
  historial jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.travel_requests enable row level security;
create index if not exists idx_travel_requests_employee on public.travel_requests(employee_id);

create policy "travel_requests_select" on public.travel_requests
  for select to authenticated using (public.hr_can_view_request(employee_id, 'viaje'));
create policy "travel_requests_insert_self" on public.travel_requests
  for insert to authenticated with check (employee_id = public.hr_my_employee_id());
create policy "travel_requests_update_admin" on public.travel_requests
  for update to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());
