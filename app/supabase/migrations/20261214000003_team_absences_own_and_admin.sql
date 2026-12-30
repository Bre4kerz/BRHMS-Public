-- Calendario de equipo: antes solo se veía el propio departamento, así que
-- alguien sin departamento no veía nada, ni sus propias vacaciones.
-- Ahora: tu departamento + lo tuyo; RH (hr_is_admin) ve toda la empresa.
create or replace function public.hr_team_absences(
  p_from date default current_date, p_to date default current_date + interval '90 days'
)
returns table(employee_id uuid, nombre text, tipo text, fecha_inicio date, fecha_fin date)
language sql security definer set search_path = public as $$
  with yo as (
    select id, department_id from public.employees where id = public.hr_my_employee_id()
  ),
  visibles as (
    select e.id, e.nombre from public.employees e, yo
    where public.hr_is_admin() or e.id = yo.id or e.department_id = yo.department_id
  )
  select vr.employee_id, v.nombre, 'vacaciones', vr.fecha_inicio, vr.fecha_fin
  from public.vacation_requests vr
  join visibles v on v.id = vr.employee_id
  where vr.estado = 'autorizada'
    and vr.fecha_fin >= p_from and vr.fecha_inicio <= p_to
  union all
  select pr.employee_id, v.nombre, pr.tipo, pr.fecha_inicio, pr.fecha_fin
  from public.permission_requests pr
  join visibles v on v.id = pr.employee_id
  where pr.estatus = 'autorizada'
    and pr.fecha_fin >= p_from and pr.fecha_inicio <= p_to;
$$;
revoke all on function public.hr_team_absences(date, date) from public;
grant execute on function public.hr_team_absences(date, date) to authenticated;
