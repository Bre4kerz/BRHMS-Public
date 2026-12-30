-- Sin fecha no se puede comparar horas extra autorizadas contra lo que
-- el checador realmente registro un dia dado (ver AdminReportes.tsx).
alter table overtime_request_employees add column fecha date not null default current_date;
alter table overtime_request_employees alter column fecha drop default;
