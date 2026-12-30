/*
  # Vincula auth.users <-> employees por correo.

  ## Resumen
  rh_admin da de alta el renglon de employees (correo incluido) sin cuenta
  todavia -- "invitado". Cuando esa persona se registra con el mismo
  correo, este trigger la vincula sola (busca por correo, case-insensitive,
  solo si la fila de employees aun no tiene user_id). Si el correo no
  coincide con ningun employees.correo, auth.users queda huerfano -- lo
  resuelve la UI mostrando "tu cuenta no esta vinculada a ningun
  empleado", no es un error de este trigger.
*/

create or replace function public.hr_link_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.employees
  set user_id = new.id
  where lower(correo) = lower(new.email) and user_id is null;
  return new;
end;
$$;

create trigger trg_link_new_auth_user
  after insert on auth.users
  for each row execute function public.hr_link_new_auth_user();
