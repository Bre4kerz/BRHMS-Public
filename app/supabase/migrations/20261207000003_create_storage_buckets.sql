/*
  # Buckets de Storage para firma electronica y evidencia de permisos.

  ## Resumen
  Ambos privados. Convencion de ruta: "{employee_id}/archivo.png" -- RLS
  compara el primer segmento de la ruta (storage.foldername) contra el
  employee_id del que llama, via hr_my_employee_id() (misma funcion que ya
  usan las politicas de las tablas).
*/

insert into storage.buckets (id, name, public)
values ('firmas', 'firmas', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('evidencias', 'evidencias', false)
on conflict (id) do nothing;

create policy "firmas_select_own_or_admin" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'firmas'
    and ((storage.foldername(name))[1] = public.hr_my_employee_id()::text or public.hr_is_admin())
  );

create policy "firmas_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'firmas' and (storage.foldername(name))[1] = public.hr_my_employee_id()::text);

create policy "firmas_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'firmas' and (storage.foldername(name))[1] = public.hr_my_employee_id()::text)
  with check (bucket_id = 'firmas' and (storage.foldername(name))[1] = public.hr_my_employee_id()::text);

create policy "firmas_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'firmas' and (storage.foldername(name))[1] = public.hr_my_employee_id()::text);

create policy "evidencias_select_own_or_admin" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'evidencias'
    and ((storage.foldername(name))[1] = public.hr_my_employee_id()::text or public.hr_is_admin())
  );

create policy "evidencias_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'evidencias' and (storage.foldername(name))[1] = public.hr_my_employee_id()::text);
