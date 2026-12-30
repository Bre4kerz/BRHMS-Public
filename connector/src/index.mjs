// Conector BRHMS <-> reloj checador BioStar 2.
//
// Corre en el server local donde está BioStar. Cada INTERVAL_MINUTES:
//   1. Pregunta a Supabase (Edge Function ingest-punches) cuál fue la última
//      checada recibida.
//   2. Lee de la API de BioStar los eventos desde esa fecha menos
//      LOOKBACK_HOURS (para no perder checadas que un equipo sin red sube
//      tarde con su hora original; las repetidas se descartan en el servidor).
//   3. Se queda solo con autenticaciones exitosas de usuarios (y, si se
//      configuró INCLUDE_DEVICE_IDS, solo de esos relojes) y las manda en
//      lotes. Supabase arma entrada/salida en attendance_records.
//
// Solo hace conexiones de salida: no abre puertos. Solo LEE de BioStar, así
// que puede convivir con otro conector que ya esté leyendo la misma API.
//
// Uso:
//   node --env-file=.env src/index.mjs            servicio, en ciclo
//   node --env-file=.env src/index.mjs --once     una corrida y termina
//   node --env-file=.env src/index.mjs --devices  lista los relojes y sus id
//   node --env-file=.env src/index.mjs --users    lista los usuarios (ID = "ID en reloj" en BRHMS)
//   node --env-file=.env src/index.mjs --once --dry-run
//                                                 lee BioStar y NO envía a Supabase
import { BioStarClient, toPunch } from "./biostar.mjs";

const MODE = {
  devices: process.argv.includes("--devices"),
  users: process.argv.includes("--users"),
  dryRun: process.argv.includes("--dry-run"),
  once: process.argv.includes("--once"),
};

function required(name) {
  const v = process.env[name];
  if (!v) { console.error(`Falta la variable ${name} en .env`); process.exit(1); }
  return v;
}
function num(name, def) {
  const v = Number(process.env[name] ?? def);
  if (!Number.isFinite(v) || v <= 0) { console.error(`${name} debe ser un número positivo`); process.exit(1); }
  return v;
}

// BioStar siempre hace falta; Supabase solo cuando de verdad se va a enviar.
const needsSupabase = !MODE.devices && !MODE.users && !MODE.dryRun;
const cfg = {
  biostarUrl: required("BIOSTAR_URL"),
  biostarUser: required("BIOSTAR_LOGIN_ID"),
  biostarPassword: required("BIOSTAR_PASSWORD"),
  biostarCaFile: process.env.BIOSTAR_CA_FILE || null,
  biostarInsecureTls: process.env.BIOSTAR_TLS_INSECURE === "true",
  functionUrl: needsSupabase ? required("INGEST_URL") : (process.env.INGEST_URL || null),
  token: needsSupabase ? required("CONNECTOR_TOKEN") : (process.env.CONNECTOR_TOKEN || null),
  intervalMinutes: num("INTERVAL_MINUTES", 5),
  lookbackHours: num("LOOKBACK_HOURS", 24),
  initialSince: process.env.INITIAL_SINCE || null,
  windowHours: num("WINDOW_HOURS", 24),
  pageLimit: num("PAGE_LIMIT", 5000),
  batchSize: 500,
  excludedUserIds: new Set(
    (process.env.EXCLUDE_USER_IDS ?? "1,999999").split(",").map((s) => s.trim()).filter(Boolean),
  ),
  includeDeviceIds: new Set(
    (process.env.INCLUDE_DEVICE_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  ),
};

function log(level, msg) {
  const line = `[${new Date().toISOString()}] ${level.padEnd(5)} ${msg}`;
  (level === "ERROR" ? console.error : console.log)(line);
}

async function callIngest(body) {
  const res = await fetch(cfg.functionUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-connector-token": cfg.token },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`ingest-punches respondió ${res.status}: ${data.error ?? "sin detalle"}`);
  return data;
}

// Lee [from, to] partiendo en ventanas; si una ventana llega al límite de la
// API (podría haber más), se divide en dos. Así no depende de que la versión
// de BioStar soporte ordenar ni paginar.
async function readEvents(biostar, from, to) {
  const all = [];
  const windows = [];
  for (let t = from.getTime(); t < to.getTime(); t += cfg.windowHours * 3600_000) {
    windows.push([new Date(t), new Date(Math.min(t + cfg.windowHours * 3600_000, to.getTime()))]);
  }
  while (windows.length) {
    const [a, b] = windows.shift();
    const rows = await biostar.searchEvents(a, b, cfg.pageLimit);
    if (rows.length >= cfg.pageLimit && b - a > 60_000) {
      const mid = new Date(a.getTime() + Math.floor((b - a) / 2));
      windows.unshift([a, mid], [mid, b]);
      continue;
    }
    if (rows.length >= cfg.pageLimit) log("WARN", `Más de ${cfg.pageLimit} eventos en un minuto (${a.toISOString()}); pueden faltar algunos`);
    all.push(...rows);
  }
  return all;
}

// Convierte los eventos crudos en checadas, aplicando filtros y sin duplicar.
function eventsToPunches(events) {
  const seen = new Set();
  const punches = [];
  for (const ev of events) {
    const p = toPunch(ev, cfg.excludedUserIds, cfg.includeDeviceIds);
    if (p && !seen.has(p.event_id)) { seen.add(p.event_id); punches.push(p); }
  }
  return punches;
}

function resolveSince(lastPunchAt, now) {
  if (lastPunchAt) return new Date(new Date(lastPunchAt).getTime() - cfg.lookbackHours * 3600_000);
  if (cfg.initialSince) {
    const d = new Date(cfg.initialSince);
    if (Number.isNaN(d.getTime())) throw new Error("INITIAL_SINCE no es una fecha válida (usa 2026-12-01T00:00:00-06:00)");
    return d;
  }
  log("INFO", "Primera corrida sin INITIAL_SINCE: se leen los últimos 7 días");
  return new Date(now.getTime() - 7 * 86400_000);
}

// Lee BioStar y muestra lo que mandaría, SIN tocar Supabase.
async function runDryRun(biostar) {
  const now = new Date();
  const since = resolveSince(null, now);
  const events = await readEvents(biostar, since, now);
  const punches = eventsToPunches(events);
  log("INFO", `[dry-run] ${events.length} eventos desde ${since.toISOString()}; ${punches.length} checadas válidas (NO se envió nada a Supabase)`);
  for (const p of punches.slice(0, 10)) {
    log("INFO", `[dry-run] user=${p.user_id} device=${p.device_id} code=0x${p.event_code.toString(16)} ${p.datetime}`);
  }
  if (punches.length > 10) log("INFO", `[dry-run] ... y ${punches.length - 10} más`);
}

async function runOnce(biostar) {
  const status = await callIngest({ action: "status" });
  const now = new Date();
  const since = resolveSince(status.last_punch_at, now);
  const events = await readEvents(biostar, since, now);
  const punches = eventsToPunches(events);

  let total = { nuevas: 0, dias_actualizados: 0, sin_empleado: 0 };
  // Aunque no haya checadas nuevas se llama una vez: reintenta las que no
  // tenían empleado (p. ej. RH acaba de capturar la clave) y marca la corrida.
  const batches = punches.length ? [] : [[]];
  for (let i = 0; i < punches.length; i += cfg.batchSize) batches.push(punches.slice(i, i + cfg.batchSize));
  for (const batch of batches) {
    const r = await callIngest({ action: "ingest", punches: batch });
    total = {
      nuevas: total.nuevas + (r.nuevas ?? 0),
      dias_actualizados: total.dias_actualizados + (r.dias_actualizados ?? 0),
      sin_empleado: r.sin_empleado ?? total.sin_empleado,
    };
  }
  log("INFO",
    `Leídos ${events.length} eventos desde ${since.toISOString()}; checadas ${punches.length}, ` +
    `nuevas ${total.nuevas}, días actualizados ${total.dias_actualizados}, sin empleado ${total.sin_empleado}`);
}

async function main() {
  const biostar = new BioStarClient({
    baseUrl: cfg.biostarUrl, loginId: cfg.biostarUser, password: cfg.biostarPassword,
    caFile: cfg.biostarCaFile, insecureTls: cfg.biostarInsecureTls,
  });

  if (MODE.devices) {
    const devices = await biostar.listDevices();
    log("INFO", `BioStar ${cfg.biostarUrl}: ${devices.length} dispositivo(s)`);
    for (const d of devices) console.log(`  id=${d.id}\tip=${d.ip || "-"}\t${d.name}`);
    console.log("\nPon los id que quieras sincronizar en INCLUDE_DEVICE_IDS (separados por coma).");
    return;
  }

  if (MODE.users) {
    const users = await biostar.listUsers();
    users.sort((a, b) => Number(a.id) - Number(b.id) || a.id.localeCompare(b.id));
    log("INFO", `BioStar ${cfg.biostarUrl}: ${users.length} usuario(s)`);
    for (const u of users) console.log(`  ${u.id}\t${u.name}${u.disabled ? "\t(deshabilitado)" : ""}`);
    console.log("\nEl ID va en «ID en reloj» de cada empleado en BRHMS (Admin → Empleados).");
    return;
  }

  if (MODE.dryRun) {
    try { await runDryRun(biostar); } catch (err) { log("ERROR", err?.message ?? String(err)); process.exitCode = 1; }
    return;
  }

  const filtro = cfg.includeDeviceIds.size ? `, dispositivos [${[...cfg.includeDeviceIds].join(",")}]` : "";
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runOnce(biostar);
    } catch (err) {
      log("ERROR", err?.message ?? String(err));
      if (MODE.once) process.exitCode = 1;
    } finally {
      running = false;
    }
  };
  log("INFO", `Conector iniciado: BioStar ${cfg.biostarUrl}, cada ${cfg.intervalMinutes} min${filtro}`);
  await tick();
  if (MODE.once) return;
  setInterval(tick, cfg.intervalMinutes * 60_000);
}

main();
