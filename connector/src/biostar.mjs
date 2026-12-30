// Cliente mínimo de la API REST de BioStar 2 ("New Local API").
// Endpoints: POST /api/login, POST /api/events/search y GET /api/devices.
// Funciona sobre HTTP (p. ej. http://127.0.0.1:82, como está publicado en el
// server) o HTTPS. En HTTPS puede aceptar el certificado autofirmado de
// BioStar SOLO en estas llamadas; las de Supabase siguen verificando TLS.
import http from "node:http";
import https from "node:https";
import fs from "node:fs";

// Autenticaciones exitosas (código principal + subcódigo del modo de auth):
//   0x1000 VERIFY_SUCCESS (1:1), 0x1300 IDENTIFY_SUCCESS (1:N), 0x1600 DUAL_AUTH_SUCCESS.
// Los fallos (0x1100, 0x1400, 0x1700), puertas, alarmas, etc. no son checadas.
const SUCCESS_RANGES = [
  [0x1000, 0x10ff],
  [0x1300, 0x13ff],
  [0x1600, 0x16ff],
];

export function isSuccessfulAuth(code) {
  const n = Number(code);
  return Number.isInteger(n) && SUCCESS_RANGES.some(([a, b]) => n >= a && n <= b);
}

export class BioStarClient {
  constructor({ baseUrl, loginId, password, caFile, insecureTls }) {
    this.base = new URL(baseUrl);
    this.loginId = loginId;
    this.password = password;
    this.session = null;
    const isHttps = this.base.protocol === "https:";
    this.lib = isHttps ? https : http;
    this.agent = isHttps
      ? new https.Agent({
          keepAlive: true,
          ca: caFile ? fs.readFileSync(caFile) : undefined,
          rejectUnauthorized: !insecureTls,
        })
      : new http.Agent({ keepAlive: true });
  }

  request(path, body, method = "POST") {
    const url = new URL(path, this.base);
    const payload = body == null ? null : JSON.stringify(body);
    const headers = {};
    if (payload != null) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(payload);
    }
    if (this.session) headers["bs-session-id"] = this.session;
    return new Promise((resolve, reject) => {
      const req = this.lib.request(url, { method, agent: this.agent, headers, timeout: 60_000 }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let data = null;
          try { data = text ? JSON.parse(text) : null; } catch { /* respuesta no JSON */ }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, data, text });
        });
      });
      req.on("timeout", () => req.destroy(new Error(`BioStar no respondió a tiempo (${path})`)));
      req.on("error", reject);
      req.end(payload ?? undefined);
    });
  }

  async login() {
    this.session = null;
    const res = await this.request("/api/login", { User: { login_id: this.loginId, password: this.password } });
    const sid = res.headers["bs-session-id"];
    if (res.status !== 200 || !sid) {
      const msg = res.data?.Response?.message ?? res.text.slice(0, 200);
      throw new Error(`Login a BioStar falló (HTTP ${res.status}): ${msg}`);
    }
    this.session = Array.isArray(sid) ? sid[0] : sid;
  }

  // Busca eventos entre dos fechas (UTC). Reintenta una vez si la sesión expiró.
  async searchEvents(from, to, limit) {
    const query = {
      Query: {
        limit,
        conditions: [{ column: "datetime", operator: 3, values: [from.toISOString(), to.toISOString()] }],
      },
    };
    if (!this.session) await this.login();
    let res = await this.request("/api/events/search", query);
    if (res.status === 401) {
      await this.login();
      res = await this.request("/api/events/search", query);
    }
    if (res.status !== 200) {
      const msg = res.data?.Response?.message ?? res.text.slice(0, 200);
      throw new Error(`Búsqueda de eventos falló (HTTP ${res.status}): ${msg}`);
    }
    return res.data?.EventCollection?.rows ?? [];
  }

  // Lista los dispositivos (relojes) dados de alta en BioStar. Sirve para
  // conocer los id numéricos de la API (distintos de la IP) y poder filtrar.
  async listDevices() {
    if (!this.session) await this.login();
    let res = await this.request("/api/devices", null, "GET");
    if (res.status === 401) {
      await this.login();
      res = await this.request("/api/devices", null, "GET");
    }
    if (res.status !== 200) {
      const msg = res.data?.Response?.message ?? res.text.slice(0, 200);
      throw new Error(`Listado de dispositivos falló (HTTP ${res.status}): ${msg}`);
    }
    const rows = res.data?.DeviceCollection?.rows ?? [];
    return rows.map((d) => ({
      id: d?.id != null ? String(d.id) : "",
      name: d?.name ?? "",
      ip: d?.ip_address ?? d?.lan_ip ?? "",
      status: d?.status ?? "",
    }));
  }

  // Lista los usuarios de BioStar (user_id = "ID en reloj" en BRHMS), por páginas.
  async listUsers(pageSize = 500) {
    if (!this.session) await this.login();
    const users = [];
    for (let offset = 0; ; offset += pageSize) {
      const path = `/api/users?limit=${pageSize}&offset=${offset}`;
      let res = await this.request(path, null, "GET");
      if (res.status === 401) {
        await this.login();
        res = await this.request(path, null, "GET");
      }
      if (res.status !== 200) {
        const msg = res.data?.Response?.message ?? res.text.slice(0, 200);
        throw new Error(`Listado de usuarios falló (HTTP ${res.status}): ${msg}`);
      }
      const rows = res.data?.UserCollection?.rows ?? [];
      for (const u of rows) users.push({ id: String(u?.user_id ?? ""), name: u?.name ?? "", disabled: u?.disabled === "true" || u?.disabled === true });
      if (rows.length < pageSize) return users;
    }
  }
}

// Convierte un evento de BioStar al formato que espera ingest-punches.
// Devuelve null si no es una checada válida de un usuario.
// includeDeviceIds: si trae ids, solo se aceptan checadas de esos dispositivos
// (para un BioStar compartido con relojes de otros). Vacío = todos.
export function toPunch(ev, excludedUserIds, includeDeviceIds = new Set()) {
  const code = ev?.event_type_id?.code;
  const userId = String(ev?.user_id?.user_id ?? "").trim();
  if (!isSuccessfulAuth(code) || !userId || excludedUserIds.has(userId)) return null;
  const deviceId = ev?.device_id?.id != null ? String(ev.device_id.id) : null;
  if (includeDeviceIds.size && (deviceId === null || !includeDeviceIds.has(deviceId))) return null;
  const datetime = ev?.datetime;
  if (!ev?.id || !datetime || Number.isNaN(Date.parse(datetime))) return null;
  return {
    event_id: String(ev.id),
    user_id: userId,
    device_id: deviceId,
    event_code: Number(code),
    datetime: new Date(datetime).toISOString(),
  };
}
