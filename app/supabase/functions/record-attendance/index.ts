// Unica razon de ser de esta funcion: capturar la IP real de quien marca
// entrada/salida (el navegador no puede leer su propia IP publica de forma
// confiable). Reenvia la peticion, ya autenticada con el JWT del usuario,
// a la funcion SQL security definer correspondiente -- no usa la service
// role key, nunca hace el insert/update directamente.
import { createClient } from "jsr:@supabase/supabase-js@2";

// Llamada desde el navegador (supabase.functions.invoke) -- sin estos
// headers, Chrome bloquea la petición en el preflight OPTIONS antes de
// que llegue aquí.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  try {
    const body = await req.json();
    const { action, horaEntrada, horaSalida, lat, lng, fotoPath } = body as {
      action: "checkin" | "checkout";
      horaEntrada?: string;
      horaSalida?: string;
      lat?: number;
      lng?: number;
      fotoPath?: string;
    };

    const authHeader = req.headers.get("Authorization") ?? "";
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    const rpcName = action === "checkin" ? "hr_record_manual_checkin" : "hr_record_checkout";
    const params = action === "checkin"
      ? { p_hora_entrada: horaEntrada, p_lat: lat ?? null, p_lng: lng ?? null, p_foto_path: fotoPath ?? null, p_ip: ip }
      : { p_hora_salida: horaSalida, p_lat: lat ?? null, p_lng: lng ?? null, p_foto_path: fotoPath ?? null, p_ip: ip };

    const { data, error } = await supabase.rpc(rpcName, params);
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
