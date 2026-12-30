-- Escritura real de check-in/check-out manual, llamada por la Edge
-- Function "record-attendance" (no por insert/update directo del
-- cliente): deja que record-attendance agregue la IP leida del request
-- antes de escribir. hora_entrada/hora_salida siguen calculandose en el
-- cliente (misma hora local de siempre, no la del servidor) para no
-- cambiar ese comportamiento -- solo se agrega lat/lng/foto/ip.
create or replace function public.hr_record_manual_checkin(
  p_hora_entrada time, p_lat double precision default null, p_lng double precision default null,
  p_foto_path text default null, p_ip text default null
)
returns public.attendance_records
language plpgsql security definer set search_path = public as $$
declare
  v_employee_id uuid; v_existing public.attendance_records; v_row public.attendance_records;
begin
  v_employee_id := public.hr_my_employee_id();
  select * into v_existing from public.attendance_records where employee_id = v_employee_id and fecha = current_date;
  if found then return v_existing; end if;
  insert into public.attendance_records (
    employee_id, fecha, hora_entrada, origen_entrada, estatus_entrada, ubicacion_lat, ubicacion_lng, foto_path, ip_address
  ) values (
    v_employee_id, current_date, p_hora_entrada, 'manual', 'pendiente', p_lat, p_lng, p_foto_path, p_ip
  ) returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_record_manual_checkin(time, double precision, double precision, text, text) from public;
grant execute on function public.hr_record_manual_checkin(time, double precision, double precision, text, text) to authenticated;

create or replace function public.hr_record_checkout(
  p_hora_salida time, p_lat double precision default null, p_lng double precision default null,
  p_foto_path text default null, p_ip text default null
)
returns public.attendance_records
language plpgsql security definer set search_path = public as $$
declare
  v_employee_id uuid; v_row public.attendance_records;
begin
  v_employee_id := public.hr_my_employee_id();
  select * into v_row from public.attendance_records where employee_id = v_employee_id and fecha = current_date;
  if not found or v_row.hora_salida is not null then return v_row; end if;
  update public.attendance_records set
    hora_salida = p_hora_salida,
    ubicacion_lat = coalesce(p_lat, ubicacion_lat), ubicacion_lng = coalesce(p_lng, ubicacion_lng),
    foto_path = coalesce(p_foto_path, foto_path), ip_address = coalesce(p_ip, ip_address)
  where id = v_row.id returning * into v_row;
  return v_row;
end; $$;
revoke all on function public.hr_record_checkout(time, double precision, double precision, text, text) from public;
grant execute on function public.hr_record_checkout(time, double precision, double precision, text, text) to authenticated;
