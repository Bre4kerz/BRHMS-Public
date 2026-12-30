-- Calendario de equipo: cualquier empleado puede ver quien de su propio
-- departamento esta ausente (ya autorizado), sin exponer el resto del
-- detalle de la solicitud (motivo, comentarios, firma) que protege la RLS
-- de vacation_requests/permission_requests.
create or replace function public.hr_team_absences(
  p_from date default current_date, p_to date default current_date + interval '90 days'
)
returns table(employee_id uuid, nombre text, tipo text, fecha_inicio date, fecha_fin date)
language sql security definer set search_path = public as $$
  select vr.employee_id, e.nombre, 'vacaciones', vr.fecha_inicio, vr.fecha_fin
  from public.vacation_requests vr
  join public.employees e on e.id = vr.employee_id
  where vr.estado = 'autorizada'
    and e.department_id = (select department_id from public.employees where id = public.hr_my_employee_id())
    and vr.fecha_fin >= p_from and vr.fecha_inicio <= p_to
  union all
  select pr.employee_id, e.nombre, pr.tipo, pr.fecha_inicio, pr.fecha_fin
  from public.permission_requests pr
  join public.employees e on e.id = pr.employee_id
  where pr.estatus = 'autorizada'
    and e.department_id = (select department_id from public.employees where id = public.hr_my_employee_id())
    and pr.fecha_fin >= p_from and pr.fecha_inicio <= p_to;
$$;
revoke all on function public.hr_team_absences(date, date) from public;
grant execute on function public.hr_team_absences(date, date) to authenticated;
