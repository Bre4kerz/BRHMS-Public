# Modelo de seguridad

## Principios

- RLS y las funciones SQL son el límite de autorización; la interfaz solo oculta.
- El navegador usa únicamente la anon key.
- Las solicitudes se resuelven solo con las funciones `hr_resolve_*`, que
  validan al aprobador en el servidor.
- El conector se autentica con su propio token; no tiene `service_role`.

## Roles

| Rol | Alcance |
|---|---|
| Empleado | Sus registros y solicitudes. |
| Aprobador (nombrado en una cadena) | Además, lo que le toca autorizar. |
| `rh_admin` | Departamentos, empleados, saldos, reportes y todas las solicitudes. |

## Archivos

Buckets privados `firmas` y `evidencias` (incluye las fotos del checador), con
rutas por empleado.

## Datos sensibles

Firma, evidencias, fotos, ubicación e IP. No incluir datos reales de empleados,
contraseñas ni tokens en el repositorio.

## Pendientes de endurecer

1. **Hora del check-in manual.** La manda el navegador.
2. **Contraseña mínima** de 6 caracteres.
3. **Sin 2FA** ni cierre por inactividad.

## Ante un incidente

Rota el secreto afectado, revisa los logs de Supabase y desactiva al empleado y
su cuenta de Auth.
