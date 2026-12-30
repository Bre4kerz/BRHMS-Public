// Recibe las checadas del reloj BioStar 2 que manda el conector local
// (repo: connector/). No la llama el navegador: no hay CORS ni JWT de
// usuario. Se autentica con un token propio del conector
// (header x-connector-token = secreto CLOCK_CONNECTOR_TOKEN), y solo esta
// funcion usa la service role para llamar a hr_ingest_clock_punches.
//
// Desplegar sin verificacion de JWT (el conector no tiene sesion de Supabase):
//   supabase secrets set CLOCK_CONNECTOR_TOKEN=<token largo aleatorio>
//   supabase functions deploy ingest-punches --no-verify-jwt
import { createClient } from "jsr:@supabase/supabase-js@2";

const MAX_PUNCHES = 1000;

interface Punch {
  event_id: string;
  user_id: string;
  device_id?: string | null;
  event_code?: number | null;
  datetime: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// Comparacion en tiempo constante para no filtrar el token por tiempos de respuesta.
function sameToken(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function isPunch(p: unknown): p is Punch {
  if (!p || typeof p !== "object") return false;
  const o = p as Record<string, unknown>;
  return typeof o.event_id === "string" && typeof o.user_id === "string" &&
    typeof o.datetime === "string" && !Number.isNaN(Date.parse(o.datetime));
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const expected = Deno.env.get("CLOCK_CONNECTOR_TOKEN") ?? "";
  const received = req.headers.get("x-connector-token") ?? "";
  if (expected.length < 32 || !sameToken(received, expected)) {
    return json({ error: "No autorizado" }, 401);
  }

  let body: { action?: string; punches?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "JSON inválido" }, 400);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // El conector pregunta desde dónde seguir leyendo de BioStar.
  if (body.action === "status") {
    const { data, error } = await supabase.from("clock_sync_state")
      .select("last_punch_at, last_run_at, last_result").eq("id", 1).single();
    if (error) return json({ error: error.message }, 500);
    return json(data);
  }

  if (body.action !== "ingest" || !Array.isArray(body.punches)) {
    return json({ error: "Se esperaba { action: 'ingest', punches: [...] } o { action: 'status' }" }, 400);
  }
  if (body.punches.length > MAX_PUNCHES) {
    return json({ error: `Máximo ${MAX_PUNCHES} checadas por llamada` }, 413);
  }
  const punches = body.punches.filter(isPunch);
  if (punches.length !== body.punches.length) {
    return json({ error: "Hay checadas con formato inválido" }, 400);
  }

  const { data, error } = await supabase.rpc("hr_ingest_clock_punches", { p_punches: punches });
  if (error) return json({ error: error.message }, 500);
  return json(data);
});
