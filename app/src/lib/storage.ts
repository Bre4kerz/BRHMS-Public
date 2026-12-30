// Subida/lectura de los buckets privados (ver
// supabase/migrations/..._create_storage_buckets.sql y
// ..._extend_attendance_capture.sql): "firmas", "evidencias" y "checador",
// todos con política "cada quien la suya, rh_admin todas".
import { supabase } from "./supabase";

export type StorageBucket = "firmas" | "evidencias" | "checador";

function extensionOf(file: File): string {
  const fromName = file.name.split(".").pop();
  return fromName && fromName.length <= 5 ? fromName.toLowerCase() : "png";
}

// Una firma por empleado: upsert siempre a la misma ruta, la anterior se
// sobreescribe en vez de acumular versiones viejas sueltas en el bucket.
export async function uploadFirma(employeeId: string, file: File): Promise<string> {
  const path = `${employeeId}/firma.${extensionOf(file)}`;
  const { error } = await supabase.storage.from("firmas").upload(path, file, {
    upsert: true, contentType: file.type,
  });
  if (error) throw error;
  return path;
}

// Una solicitud puede acumular evidencia a lo largo del tiempo -- cada
// archivo gana su propio nombre (prefijo random) en vez de upsert.
export async function uploadEvidencia(employeeId: string, file: File): Promise<string> {
  const path = `${employeeId}/${crypto.randomUUID()}-${file.name}`;
  const { error } = await supabase.storage.from("evidencias").upload(path, file, {
    upsert: false, contentType: file.type,
  });
  if (error) throw error;
  return path;
}

// Una foto por marca de entrada/salida -- nombre con timestamp, nunca se
// sobreescribe ni se vuelve a leer desde el cliente (solo queda como
// respaldo en el registro de asistencia).
export async function uploadFotoChecador(employeeId: string, blob: Blob): Promise<string> {
  const path = `${employeeId}/checador/${Date.now()}.jpg`;
  const { error } = await supabase.storage.from("checador").upload(path, blob, {
    upsert: false, contentType: "image/jpeg",
  });
  if (error) throw error;
  return path;
}

export async function getSignedUrl(bucket: StorageBucket, path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  return error ? null : data.signedUrl;
}

export async function downloadBytes(bucket: StorageBucket, path: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw error;
  return new Uint8Array(await data.arrayBuffer());
}

// "{uuid}-{nombre original}" -> "nombre original", para mostrar algo
// legible en vez de la ruta interna (ver uploadEvidencia: uuid siempre
// mide 36 caracteres + el guion).
export function displayNameFromEvidenciaPath(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.length > 37 ? base.slice(37) : base;
}
