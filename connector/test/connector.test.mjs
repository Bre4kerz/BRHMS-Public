// Pruebas sin BioStar real: un BioStar simulado y un ingest-punches simulado.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isSuccessfulAuth, toPunch } from "../src/biostar.mjs";

const excluded = new Set(["1", "999999"]);
const ev = (id, user, code, datetime) => ({
  id: String(id), datetime, user_id: user == null ? undefined : { user_id: user, name: "X" },
  device_id: { id: "541" }, event_type_id: { code: String(code) },
});

test("solo autenticaciones exitosas cuentan como checada", () => {
  assert.ok(isSuccessfulAuth(4096));   // 0x1000 verify success
  assert.ok(isSuccessfulAuth("4867")); // 0x1303 identify success (rostro)
  assert.ok(isSuccessfulAuth(5632));   // 0x1600 dual auth success
  assert.ok(!isSuccessfulAuth(4352));  // 0x1100 verify fail
  assert.ok(!isSuccessfulAuth(5120));  // 0x1400 identify fail
  assert.ok(!isSuccessfulAuth(20480)); // evento de puerta
});

test("toPunch descarta admin, eventos sin usuario y fallos", () => {
  assert.equal(toPunch(ev(1, "1", 4867, "2026-12-09T14:00:00Z"), excluded), null);
  assert.equal(toPunch(ev(2, null, 4867, "2026-12-09T14:00:00Z"), excluded), null);
  assert.equal(toPunch(ev(3, "7", 5120, "2026-12-09T14:00:00Z"), excluded), null);
  assert.deepEqual(toPunch(ev(4, " 7 ", 4867, "2026-12-09T14:00:00.00Z"), excluded), {
    event_id: "4", user_id: "7", device_id: "541", event_code: 4867, datetime: "2026-12-09T14:00:00.000Z",
  });
});

test("toPunch filtra por dispositivo cuando se indica INCLUDE_DEVICE_IDS", () => {
  const soloEstos = new Set(["541"]);
  assert.ok(toPunch(ev(5, "7", 4867, "2026-12-09T14:00:00Z"), excluded, soloEstos)); // 541 pasa
  const otro = { ...ev(6, "7", 4867, "2026-12-09T14:00:00Z"), device_id: { id: "999" } };
  assert.equal(toPunch(otro, excluded, soloEstos), null);                             // 999 se descarta
  assert.ok(toPunch(ev(7, "7", 4867, "2026-12-09T14:00:00Z"), excluded, new Set()));  // vacío = todos
});

function listen(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => handler(req, res, body ? JSON.parse(body) : null));
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

test("corrida completa contra BioStar y Supabase simulados", async () => {
  // 7 eventos el 9/dic; límite de 3 por consulta para forzar que parta ventanas.
  const events = [
    ev(10, "7", 4867, "2026-12-09T14:31:00Z"),
    ev(11, "7", 5120, "2026-12-09T14:31:30Z"),  // fallo: no cuenta
    ev(12, "12", 4865, "2026-12-09T15:02:00Z"),
    ev(13, "1", 4867, "2026-12-09T15:10:00Z"),  // admin: excluido
    ev(14, null, 20480, "2026-12-09T16:00:00Z"), // puerta
    ev(15, "7", 4867, "2026-12-09T23:40:00Z"),
    ev(16, "12", 4865, "2026-12-09T23:45:00Z"),
  ];
  let logins = 0;
  let searches = 0;
  const biostar = await listen((req, res, body) => {
    if (req.url === "/api/login") {
      logins++;
      assert.deepEqual(body, { User: { login_id: "u", password: "p" } });
      res.writeHead(200, { "bs-session-id": "S1", "Content-Type": "application/json" });
      return res.end(JSON.stringify({ Response: { code: "0" } }));
    }
    if (req.url === "/api/events/search") {
      searches++;
      if (req.headers["bs-session-id"] !== "S1") { res.writeHead(401); return res.end("{}"); }
      const c = body.Query.conditions[0];
      assert.equal(c.column, "datetime");
      assert.equal(c.operator, 3);
      const [a, b] = c.values.map((v) => Date.parse(v));
      const rows = events.filter((e) => Date.parse(e.datetime) >= a && Date.parse(e.datetime) <= b)
        .slice(0, body.Query.limit);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ EventCollection: { rows }, Response: { code: "0" } }));
    }
    res.writeHead(404); res.end();
  });

  const received = [];
  const ingest = await listen((req, res, body) => {
    res.setHeader("Content-Type", "application/json");
    if (req.headers["x-connector-token"] !== "T".repeat(40)) { res.writeHead(401); return res.end("{}"); }
    if (body.action === "status") return res.end(JSON.stringify({ last_punch_at: null }));
    received.push(...body.punches);
    res.end(JSON.stringify({ nuevas: body.punches.length, dias_actualizados: 1, sin_empleado: 0 }));
  });

  const env = {
    ...process.env,
    BIOSTAR_URL: `http://127.0.0.1:${biostar.address().port}`,
    BIOSTAR_LOGIN_ID: "u", BIOSTAR_PASSWORD: "p",
    INGEST_URL: `http://127.0.0.1:${ingest.address().port}/functions/v1/ingest-punches`,
    CONNECTOR_TOKEN: "T".repeat(40),
    INITIAL_SINCE: "2026-12-09T00:00:00Z",
    PAGE_LIMIT: "3", WINDOW_HOURS: "24",
  };
  const script = fileURLToPath(new URL("../src/index.mjs", import.meta.url));
  const out = await new Promise((resolve) => {
    const p = spawn(process.execPath, [script, "--once"], { env });
    let s = "";
    p.stdout.on("data", (d) => (s += d));
    p.stderr.on("data", (d) => (s += d));
    p.on("close", (code) => resolve({ code, s }));
  });
  biostar.close();
  ingest.close();

  assert.equal(out.code, 0, out.s);
  assert.equal(logins, 1);
  assert.ok(searches > 1, "debió partir la ventana al llegar al límite");
  assert.deepEqual(received.map((p) => p.event_id).sort(), ["10", "12", "15", "16"]);
  assert.match(out.s, /checadas 4/);
});
