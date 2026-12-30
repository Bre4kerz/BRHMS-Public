# Conector del reloj checador (BioStar 2 → BRHMS)

Servicio Node que corre en el **server local donde está BioStar 2**. Cada 5 min
lee las checadas con la API REST de BioStar (`/api/events/search`) y las manda
a Supabase (Edge Function `ingest-punches`). Supabase arma la entrada/salida
del día en `attendance_records`.

```
[BioStar 2]       ←API REST─  [conector (este folder), servicio de Windows]
   (HTTP)                          │ HTTPS de salida a Supabase (no abre puertos)
                                   ▼
               Supabase: ingest-punches → hr_ingest_clock_punches()
                                   │
          clock_punches (crudas, sin duplicados) → attendance_records
```

> Ajusta `BIOSTAR_URL` al puerto donde tu servidor publica la API de BioStar. El
> conector **solo lee** eventos.

## Reglas

- **Checada** = autenticación exitosa en el equipo (códigos 0x10xx verify,
  0x13xx identify, 0x16xx dual auth). Fallos, puertas y alarmas se ignoran.
- **Empleado** = `user_id` de BioStar comparado con el **ID en reloj** del
  empleado (sin ceros a la izquierda: `7` = `007`). Es distinto de la clave de
  nómina. Se captura en Admin → Empleados; `--users` lista los IDs.
  Checadas de IDs sin empleado se guardan y se aplican solas cuando RH captura
  el ID; mientras tanto se listan en Admin → Empleados → Reloj checador.
- **Entrada/salida**: por día (hora de México), la primera checada es la
  entrada; la última es la salida si pasaron más de 60 min.
- **Gana el reloj**: si había entrada manual (pendiente, autorizada o
  rechazada), el día pasa a `reloj/automatica`; lo capturado a mano queda en
  el historial de Admin → Permisos.
- `EXCLUDE_USER_IDS` (por defecto `1,999999`): el usuario 1 es el
  administrador de BioStar.
- Cada corrida vuelve a leer las últimas `LOOKBACK_HOURS` (24) por si un
  equipo estuvo sin red y subió checadas tarde; los repetidos se descartan.

## Instalación

### 1. Supabase — en tu PC de desarrollo (carpeta `app/` del repo, proyecto linkeado)

```bash
# Migración (mismo criterio del repo: nunca db push)
supabase db query --file supabase/migrations/20261210000001_create_clock_punches.sql --linked
supabase db query --file supabase/migrations/20261214000001_add_reloj_id_to_employees.sql --linked

# Token del conector (guárdalo, va también en el .env del server)
openssl rand -hex 32
supabase secrets set CLOCK_CONNECTOR_TOKEN=<el token>

# La función no lleva JWT de usuario: se autentica con el token
supabase functions deploy ingest-punches --no-verify-jwt
```

### 2. BioStar 2 — credenciales

Crea en BioStar un operador de solo lectura para el conector y pon su usuario y
contraseña en `BIOSTAR_LOGIN_ID` / `BIOSTAR_PASSWORD`.

Captura en BRHMS el **ID en reloj** de cada empleado (sale de `--users`).
No uses la clave de nómina: suelen ser números distintos.

### 3. Conector — en el server local de BioStar (PowerShell como administrador)

Requiere Node.js 20.6 o superior.

```powershell
# Copiar la carpeta connector\ a C:\brhms-connector y entrar
cd C:\brhms-connector
copy .env.example .env
notepad .env        # BIOSTAR_*, INGEST_URL, CONNECTOR_TOKEN, INITIAL_SINCE

# a) Ver los relojes y sus id de API (para INCLUDE_DEVICE_IDS)
node --env-file=.env src\index.mjs --devices

# b) Probar leyendo BioStar SIN escribir en Supabase
node --env-file=.env src\index.mjs --once --dry-run

# c) Corrida real
node --env-file=.env src\index.mjs --once
```

La corrida real debe imprimir algo como
`Leídos 230 eventos desde ...; checadas 180, nuevas 180, días actualizados 41, sin empleado 0`.

Si el BioStar tuviera relojes de otros clientes, pon en `INCLUDE_DEVICE_IDS` solo
los id (de la API, no la IP) de tus relojes, separados por coma.

Instalarlo como servicio con [NSSM](https://nssm.cc) (mismo server):

```powershell
nssm install BRHMS-Reloj "C:\Program Files\nodejs\node.exe" "--env-file=.env src\index.mjs"
nssm set BRHMS-Reloj AppDirectory C:\brhms-connector
nssm set BRHMS-Reloj AppStdout C:\brhms-connector\logs\conector.log
nssm set BRHMS-Reloj AppStderr C:\brhms-connector\logs\conector.log
nssm set BRHMS-Reloj AppRotateFiles 1
nssm set BRHMS-Reloj AppRotateBytes 10485760
nssm set BRHMS-Reloj Start SERVICE_AUTO_START
mkdir logs
nssm start BRHMS-Reloj
```

### TLS

Si BioStar se publica por HTTPS con
certificado autofirmado, exporta el certificado a PEM y pon `BIOSTAR_CA_FILE`,
o usa `BIOSTAR_TLS_INSECURE=true` (solo afecta a BioStar; Supabase siempre
valida TLS).

## Pruebas

```bash
npm test    # BioStar y Supabase simulados, sin dependencias
```
