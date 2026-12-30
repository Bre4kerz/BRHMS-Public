-- Un empleado podia crear por la API su propia asistencia como si viniera del
-- reloj, o cambiar su hora de salida.
-- El check-in, el check-out y el reloj escriben con funciones security definer,
-- asi que no dependen de estas politicas.

drop policy if exists "attendance_records_insert_self" on public.attendance_records;

-- Directo solo actualiza quien autoriza: RH o el primer aprobador de permisos.
drop policy if exists "attendance_records_update_self_or_approver" on public.attendance_records;
drop policy if exists "attendance_records_update_approver" on public.attendance_records;
create policy "attendance_records_update_approver" on public.attendance_records
  for update to authenticated
  using (public.hr_is_admin() or public.hr_is_first_permisos_approver(employee_id))
  with check (public.hr_is_admin() or public.hr_is_first_permisos_approver(employee_id));
