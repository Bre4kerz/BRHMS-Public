import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Passkeys siguen siendo una API experimental de supabase-js: sin esta
// bandera cualquier método de passkey lanza error (además de requerir
// Authentication → Passkeys habilitado en el proyecto de Supabase).
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: { experimental: { passkey: true } },
});

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "Ocurrió un error inesperado.";
}

export function clearLocalSupabaseSession(): void {
  try {
    const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
    localStorage.removeItem(`sb-${projectRef}-auth-token`);
    localStorage.removeItem(`sb-${projectRef}-auth-token-code-verifier`);
  } catch {
    // no-op: localStorage puede no estar disponible (SSR, modo privado estricto)
  }
}
