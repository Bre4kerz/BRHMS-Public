-- Calendario de días festivos para BRHMS.
--
-- Antes no existía (reportes.ts: "hace falta un calendario de festivos en la
-- base"). Sin esto, el cálculo de faltas cuenta los festivos como ausencias.
-- Se carga con los festivos oficiales de México; los de la empresa los agrega RH.
-- es_ley = festivo oficial de ley; si es false es asueto interno de la empresa.

create table if not exists public.dias_festivos (
  id uuid primary key default gen_random_uuid(),
  fecha date not null unique,
  nombre text not null,
  es_ley boolean not null default true,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists idx_dias_festivos_fecha on public.dias_festivos(fecha);
alter table public.dias_festivos enable row level security;

-- Todos pueden ver el calendario; solo RH lo administra.
create policy "dias_festivos_select" on public.dias_festivos
  for select to authenticated using (true);
create policy "dias_festivos_write_admin" on public.dias_festivos
  for all to authenticated using (public.hr_is_admin()) with check (public.hr_is_admin());

insert into public.dias_festivos (fecha, nombre, es_ley, activo) values
  ('2023-01-01', 'Año Nuevo', true, true),
  ('2023-02-06', 'Día de la Constitución Mexicana', true, true),
  ('2023-03-20', 'Natalicio de Benito Juárez', true, true),
  ('2023-05-01', 'Día Internacional de los Trabajadores', true, true),
  ('2023-09-16', 'Día de la Independencia de México', true, true),
  ('2023-11-20', 'Aniversario de la Revolución Mexicana', true, true),
  ('2023-12-25', 'Navidad', true, true),
  ('2024-01-01', 'Año Nuevo', true, true),
  ('2024-03-20', 'Natalicio de Benito Juárez', true, true),
  ('2024-05-01', 'Día Internacional de los Trabajadores', true, true),
  ('2024-09-16', 'Día de la Independencia de México', true, true),
  ('2024-11-20', 'Aniversario de la Revolución Mexicana', true, true),
  ('2024-12-25', 'Navidad', true, true),
  ('2026-01-01', 'Año Nuevo', true, true),
  ('2026-02-02', 'Día de la Constitución Mexicana', true, true),
  ('2026-03-16', 'Natalicio de Benito Juárez', true, true),
  ('2026-05-01', 'Día Internacional de los Trabajadores', true, true),
  ('2026-09-16', 'Día de la Independencia de México', true, true),
  ('2026-11-16', 'Aniversario de la Revolución Mexicana', true, true),
  ('2026-12-25', 'Navidad', true, true),
  ('2027-01-01', 'Año Nuevo', true, true),
  ('2027-02-01', 'Día de la Constitución Mexicana', true, true),
  ('2027-03-15', 'Natalicio de Benito Juárez', true, true),
  ('2027-05-01', 'Día Internacional de los Trabajadores', true, true),
  ('2027-09-16', 'Día de la Independencia de México', true, true),
  ('2027-11-15', 'Aniversario de la Revolución Mexicana', true, true),
  ('2027-12-25', 'Navidad', true, true)
on conflict (fecha) do nothing;
