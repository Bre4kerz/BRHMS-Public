# Arquitectura y base de datos

Describe el sistema como está construido.

## Flujo general

```text
Navegador (React 18 + Vite + Tailwind)
  ├─ Supabase Auth (contraseña y passkey)
  ├─ PostgreSQL + RLS y RPC de aprobación
  ├─ Storage privado: firmas, evidencias (incluye fotos de checador)
  └─ Edge Function record-attendance (agrega la IP al check-in/out manual)

Server local con BioStar 2
  └─ connector/ (Node) ──HTTPS──► Edge Function ingest-punches
                                      └─ hr_ingest_clock_punches()
```

## Pantallas

| Ruta | Pantalla |
|---|---|
| `/` | Inicio: check-in/out, saldos y solicitudes recientes |
| `/operacion/comida` | Registro de comida |
| `/operacion/horas-extra` | Horas extra (una o varias personas) |
| `/operacion/reposicion` | Reposición de día |
| `/operacion/vacaciones` | Vacaciones |
| `/operacion/vacaciones/cancelacion` | Cancelación de vacaciones |
| `/operacion/calendario` | Calendario del departamento |
| `/operacion/permisos` | Permisos |
| `/operacion/home-office` | Home office |
| `/operacion/viaje` | Viaje |
| `/perfil` | Datos laborales, historial de vacaciones y firma |
| `/admin/permisos` | Autorizaciones (RH y aprobadores) |
| `/admin/departamentos` | Departamentos y cadenas de aprobación (RH) |
| `/admin/empleados` | Empleados, periodos de vacaciones y reloj (RH) |
| `/admin/reportes` | Reportes (RH) |

Las solicitudes tienen además su ruta `/nuevo`.

## Código

| Ubicación | Contenido |
|---|---|
| `app/src/pages/` | Pantallas. |
| `app/src/lib/data.ts` | Carga y escritura de datos. Carga todo al entrar y lee de memoria. |
| `app/src/lib/{reportes,pdf,checador,storage,passkeys}.ts` | Cálculo de faltas, PDF de solicitudes, GPS/foto, archivos y passkeys. |
| `app/supabase/` | Migraciones, funciones y `config.jsonc`. |
| `connector/` | Conector del reloj. |

## Datos principales

- `employees` (rol `empleado`, `coordinador` o `rh_admin`; `clave_nomina` y
  `reloj_id` son números distintos), `departments` y `approval_chain_steps`.
- `vacation_periods`: saldo por año.
- `attendance_records` y `meal_breaks`: un registro por persona y día.
- Una tabla por tipo de solicitud: permisos, vacaciones, cancelaciones, horas
  extra, reposición, home office y viaje.
- `clock_punches` y `clock_sync_state`: checadas crudas y estado del conector.
- `dias_festivos`: se descuentan del cálculo de faltas.

## Aprobaciones

Cada departamento define una cadena de aprobadores por flujo. La cadena efectiva
quita los pasos donde el aprobador es el propio solicitante; si no queda ninguno
se usa la original, y si el departamento no tiene cadena decide el `rh_admin` más
antiguo. Las funciones `hr_resolve_*` bloquean la fila, comprueban que quien
llama sea el aprobador pendiente (o RH), guardan el historial y, en vacaciones,
descuentan o devuelven días.

## Asistencia

- **Reloj:** por día y hora de México, la primera checada es la entrada; la
  última es la salida si pasaron más de 60 minutos.
- **Manual:** queda `pendiente` hasta que la autoriza RH o el primer aprobador de
  permisos. Se guardan ubicación, foto e IP cuando se pueden obtener.
- **Gana el reloj:** reemplaza la entrada manual y conserva lo capturado en
  `manual_reemplazado`.
- El turno es único y diurno; no se cruzan medianoches.
