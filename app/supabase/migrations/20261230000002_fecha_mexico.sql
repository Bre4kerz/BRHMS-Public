-- La base trabaja en UTC: desde las 6 p. m. de Mexico, current_date ya es
-- manana. El check-out no encontraba la entrada del dia y no se guardaba, y una
-- entrada manual quedaba con la fecha siguiente. Con esto, current_date es la
-- fecha de Mexico dentro de estas funciones.

alter function public.hr_record_manual_checkin(time, double precision, double precision, text, text)
  set timezone = 'America/Mexico_City';
alter function public.hr_record_checkout(time, double precision, double precision, text, text)
  set timezone = 'America/Mexico_City';
alter function public.hr_resolve_vacation_request(uuid, text)
  set timezone = 'America/Mexico_City';

alter table public.overtime_requests
  alter column fecha_solicitud set default (now() at time zone 'America/Mexico_City')::date;
