# Operación y despliegue

## Frontend

```bash
cd app
cp .env.example .env    # VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY
npm install
npm run dev
npm run typecheck
npm run build
```

Se publica en Vercel (`app/vercel.json` redirige todo a `index.html`).

## Base de datos

Aplica las migraciones de `app/supabase/migrations/` en orden de nombre, una por
una, y nunca con `supabase db push`:

```bash
supabase db query --file supabase/migrations/<archivo>.sql --linked
```

## Edge Functions

```bash
supabase functions deploy record-attendance
supabase secrets set CLOCK_CONNECTOR_TOKEN=<token aleatorio largo>
supabase functions deploy ingest-punches --no-verify-jwt
```

## Autenticación

La configuración está en `app/supabase/config.jsonc`: URL del sitio,
redirecciones permitidas y passkeys. Las passkeys están ligadas al dominio de
producción y no funcionan en `localhost`. Comprueba que el proyecto remoto
coincida con el archivo.

## Alta de personas

1. RH crea el empleado en **Admin → Empleados** con su correo.
2. La cuenta de Auth se crea en Supabase con el mismo correo; un trigger las
   vincula.
3. Asigna departamento, **ID en reloj** y periodos de vacaciones.

## Conector del reloj

Instalación y variables en [connector/README.md](../connector/README.md). Para
diagnosticar, `--devices` lista relojes, `--users` los IDs y `--dry-run` lee sin
enviar. La última sincronización y los IDs sin empleado se ven en **Admin →
Empleados → Reloj checador**.

## Scripts de desarrollo

`app/scripts/seed.mjs` y `reset-test-passwords.mjs` usan la `service_role` y
crean o cambian cuentas: **solo contra un proyecto de desarrollo**, nunca contra
producción. El CSV de contraseñas de prueba no se versiona.

## Diagnóstico

| Síntoma | Revisar |
|---|---|
| "Tu cuenta no está vinculada a ningún empleado" | Que el correo del empleado coincida con el de la cuenta. |
| No llegan checadas | Servicio del conector, token y logs de `ingest-punches`. |
| Checadas sin asignar | **ID en reloj** del empleado. |
| No aparece saldo de vacaciones | Periodo habilitado y vigente. |
| La solicitud cae en la persona equivocada | Cadena del departamento. |
