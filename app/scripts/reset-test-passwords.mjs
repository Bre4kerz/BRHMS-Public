// Genera una contraseña nueva para cada usuario de prueba sembrado y la
// imprime como CSV (nombre,correo,password). Usa la service-role key --
// nunca correr esto contra un proyecto que no sea el propio de desarrollo.
//
// Uso: node --env-file=.env scripts/reset-test-passwords.mjs > credenciales-prueba.csv
import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

const url = process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Faltan VITE_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno (.env).");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

function randomPassword() {
  return crypto.randomBytes(9).toString("base64url") + "!A1";
}

const { data, error: listErr } = await supabase
  .from("employees")
  .select("nombre, correo, user_id")
  .order("nombre");
if (listErr) {
  console.error(listErr.message);
  process.exit(1);
}

const rows = [["nombre", "correo", "password"]];
for (const emp of data) {
  if (!emp.user_id) continue; // cuenta aún no vinculada, sin auth.users que tocar
  const password = randomPassword();
  const { error } = await supabase.auth.admin.updateUserById(emp.user_id, { password });
  if (error) {
    console.error(`Error con ${emp.correo}: ${error.message}`);
    process.exit(1);
  }
  rows.push([emp.nombre, emp.correo, password]);
}

const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
console.log(csv);
