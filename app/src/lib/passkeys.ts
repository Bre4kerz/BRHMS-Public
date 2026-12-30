/** True cuando el navegador puede correr ceremonias WebAuthn. */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}

/**
 * Mensaje legible para un error de passkey, o "" cuando la persona solo
 * cerró el diálogo del navegador (nada que reportar). Códigos de la API de
 * passkeys de Supabase Auth.
 */
export function passkeyErrorMessage(error: unknown): string {
  const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  const name = typeof error === "object" && error && "name" in error ? String((error as { name?: unknown }).name ?? "") : "";
  const message = error instanceof Error ? error.message : String(error ?? "");

  if (name === "NotAllowedError" || name === "AbortError" || /not allowed|cancel|abort|timed out/i.test(message)) return "";
  if (name === "SecurityError" || /RP ID .*invalid/i.test(message)) {
    return "Las passkeys solo funcionan en el dominio configurado para este proyecto. Entra desde ahí para usar una.";
  }
  switch (code) {
    case "passkey_disabled": return "Las passkeys no están habilitadas todavía. Avisa al administrador.";
    case "webauthn_credential_exists": return "Este dispositivo ya tiene una passkey para tu cuenta.";
    case "webauthn_credential_not_found": return "Esta passkey ya no está registrada. Entra con tu contraseña y agrégala de nuevo.";
    case "webauthn_challenge_expired":
    case "webauthn_challenge_not_found": return "La solicitud expiró. Intenta de nuevo.";
    case "too_many_passkeys": return "Llegaste al máximo de passkeys permitidas. Elimina una primero.";
    case "email_not_confirmed": return "Tu correo no está confirmado todavía.";
    case "user_banned": return "Esta cuenta está deshabilitada.";
    default: return message || "No se pudo usar la passkey. Intenta de nuevo.";
  }
}
