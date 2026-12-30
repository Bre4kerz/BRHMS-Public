-- Agrega "salida_anticipada" como tipo de permiso, mismo patron que
-- "entrada_tardia" (mismo flujo de aprobacion, mismo campo
-- hora_compensacion, solo cambia el tipo y los motivos disponibles).
alter table permission_requests drop constraint permission_requests_tipo_check;
alter table permission_requests add constraint permission_requests_tipo_check
  check (tipo in ('con_goce', 'sin_goce', 'incapacidad', 'entrada_tardia', 'salida_anticipada'));

alter table permiso_motivos drop constraint permiso_motivos_tipo_check;
alter table permiso_motivos add constraint permiso_motivos_tipo_check
  check (tipo in ('con_goce', 'sin_goce', 'incapacidad', 'entrada_tardia', 'salida_anticipada'));

insert into permiso_motivos (tipo, motivo, requiere_evidencia) values
  ('salida_anticipada', 'Cita médica propia', false),
  ('salida_anticipada', 'Trámite personal urgente', false);
