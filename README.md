# BRHMS

Portal de recursos humanos: asistencia, permisos, vacaciones, horas extra,
reposición de día, home office, viaje y autorizaciones por departamento.

React, Vite, TypeScript y Tailwind sobre Supabase (Auth, PostgreSQL con RLS,
Storage y Edge Functions). El reloj checador BioStar 2 se conecta con
`connector/`.

## Capturas

Todos los datos de las capturas son inventados: empresas, personas, correos e IP.

**Inicio:** registro de asistencia, vacaciones disponibles y solicitudes recientes.

![Inicio](docs/capturas/inicio.jpg)

**Vacaciones:** solicitudes y su seguimiento.

![Vacaciones](docs/capturas/vacaciones.jpg)

**Calendario de equipo:** ausencias autorizadas y días festivos.

![Calendario de equipo](docs/capturas/calendario.jpg)

**Autorizaciones:** entradas manuales y solicitudes por resolver.

![Autorizaciones](docs/capturas/autorizaciones.jpg)

**Departamentos:** miembros y cadena de aprobación.

![Departamentos](docs/capturas/departamentos.jpg)

**Reportes:** faltas, permisos y retardos por persona y área.

![Reportes](docs/capturas/reportes.jpg)

**En el celular**

<img src="docs/capturas/celular.jpg" alt="Vista en el celular" width="300">

## Antes de usarlo

Esta copia no trae datos: todo lo específico son ejemplos que debes cambiar.

- `app/.env`: copia `app/.env.example` y pon tu proyecto de Supabase.
- `app/supabase/config.jsonc`: cambia `brhms.example.com` por tu dominio.
- `20261214000002_create_dias_festivos.sql`: trae los festivos oficiales de México;
  agrega los de tu empresa.
- `app/scripts/seed.mjs` crea cuatro personas ficticias, solo para desarrollo.

## Inicio rápido

```bash
cd app
npm install
npm run dev
```

## Documentación

- [Guía de usuario](docs/USER_GUIDE.md)
- [Arquitectura y base de datos](docs/ARCHITECTURE.md)
- [Operación y despliegue](docs/OPERATIONS.md)
- [Modelo de seguridad](docs/SECURITY.md)
- [Conector del reloj](connector/README.md)

## Licencia

[MIT](LICENSE). Algunas piezas visuales son de terceros y conservan su licencia:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
