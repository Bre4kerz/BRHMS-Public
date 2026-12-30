-- Checador con GPS/foto/IP: columnas nuevas, todas nullable -- nunca
-- bloquean el check-in/check-out si el permiso del navegador se niega o
-- falla (decision del usuario). El insert/update real pasa a hacerlo la
-- Edge Function record-attendance (unica forma de capturar la IP real).
alter table public.attendance_records
  add column if not exists ubicacion_lat double precision,
  add column if not exists ubicacion_lng double precision,
  add column if not exists foto_path text,
  add column if not exists ip_address text;

-- Mismo patron exacto de "evidencias": bucket privado, insert-only, ruta
-- "{employee_id}/checador/archivo.jpg".
insert into storage.buckets (id, name, public)
values ('checador', 'checador', false)
on conflict (id) do nothing;

create policy "checador_select_own_or_admin" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'checador'
    and ((storage.foldername(name))[1] = public.hr_my_employee_id()::text or public.hr_is_admin())
  );

create policy "checador_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'checador' and (storage.foldername(name))[1] = public.hr_my_employee_id()::text);
