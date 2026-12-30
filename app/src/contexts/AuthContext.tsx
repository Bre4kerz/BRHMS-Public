import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { passkeyErrorMessage } from "../lib/passkeys";

// Fila real de "employees" vinculada a esta cuenta -- null mientras se
// carga o si el correo de la cuenta no coincide con ningún empleado dado
// de alta por RH todavía (cuenta "huérfana", ver LoginPage/el trigger
// hr_link_new_auth_user en la migración de Supabase).
export interface LinkedEmployee {
  id: string;
  nombre: string;
  correo: string;
  puesto: string;
  area: string;
  role: "empleado" | "coordinador" | "rh_admin";
  department_id: string | null;
  activo: boolean;
  firma_url: string | null;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  employee: LinkedEmployee | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string) => Promise<{ error: string | null }>;
  signInWithMicrosoft: () => Promise<{ error: string | null }>;
  signInWithPasskey: () => Promise<{ error: string | null }>;
  registerPasskey: () => Promise<{ error: string | null }>;
  sendPasswordReset: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshEmployee: () => Promise<void>;
  /** True tras abrir el enlace de recuperación del correo, hasta que se guarda una contraseña nueva. */
  passwordRecovery: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Ocurrió un error inesperado.";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [employee, setEmployee] = useState<LinkedEmployee | null>(null);
  const [loading, setLoading] = useState(true);
  // El enlace de recuperación llega con #...type=recovery; Supabase también
  // emite PASSWORD_RECOVERY, pero puede disparar antes de que el listener de
  // abajo esté conectado, así que también se lee la URL directamente.
  const [passwordRecovery, setPasswordRecovery] = useState(() => window.location.hash.includes("type=recovery"));

  const loadedUserId = useRef<string | undefined>(undefined);

  const loadEmployee = useCallback(async (userId: string | undefined) => {
    loadedUserId.current = userId;
    if (!userId) {
      setEmployee(null);
      return;
    }
    const { data } = await supabase.from("employees").select("*").eq("user_id", userId).maybeSingle();
    if (loadedUserId.current !== userId) return;
    // Sin empleado (error de red o cuenta sin vincular): el siguiente evento reintenta.
    if (!data) loadedUserId.current = undefined;
    setEmployee((data as LinkedEmployee | null) ?? null);
  }, []);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
      setSession(nextSession);
      const userId = nextSession?.user.id;
      // Supabase repite SIGNED_IN al volver a la pestaña; recargar desmontaría la pantalla y sus formularios.
      if (userId && userId === loadedUserId.current) return;
      setLoading(true);
      loadEmployee(userId).finally(() => setLoading(false));
    });

    return () => sub.subscription.unsubscribe();
  }, [loadEmployee]);

  async function signIn(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? toErrorMessage(error) : null };
  }

  async function signUp(email: string, password: string) {
    const { error } = await supabase.auth.signUp({ email, password });
    return { error: error ? toErrorMessage(error) : null };
  }

  // No hay proveedor Azure AD configurado en BRHMS todavía; el botón que lo usa
  // está deshabilitado, así que esto nunca se invoca en la práctica.
  async function signInWithMicrosoft() {
    return { error: "El inicio de sesión con Microsoft no está disponible todavía." };
  }

  async function signInWithPasskey() {
    try {
      const { error } = await supabase.auth.signInWithPasskey();
      return { error: error ? passkeyErrorMessage(error) || null : null };
    } catch (error) {
      return { error: passkeyErrorMessage(error) || null };
    }
  }

  async function registerPasskey() {
    try {
      const { error } = await supabase.auth.registerPasskey();
      return { error: error ? passkeyErrorMessage(error) || null : null };
    } catch (error) {
      return { error: passkeyErrorMessage(error) || null };
    }
  }

  async function sendPasswordReset(email: string) {
    // El correo regresa a este mismo sitio (debe estar en la lista de
    // redirect URLs permitidas del proyecto de Supabase).
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/`,
    });
    return { error: error ? toErrorMessage(error) : null };
  }

  async function updatePassword(password: string) {
    const { error } = await supabase.auth.updateUser({ password });
    if (!error) {
      setPasswordRecovery(false);
      // Quita los tokens de recuperación de la URL una vez usados.
      window.history.replaceState(null, "", window.location.pathname);
    }
    return { error: error ? toErrorMessage(error) : null };
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  async function refreshEmployee() {
    await loadEmployee(session?.user.id);
  }

  return (
    <AuthContext.Provider
      value={{
        user: session?.user ?? null,
        session,
        employee,
        loading,
        signIn,
        signUp,
        signInWithMicrosoft,
        signInWithPasskey,
        registerPasskey,
        sendPasswordReset,
        updatePassword,
        signOut,
        refreshEmployee,
        passwordRecovery,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de <AuthProvider>.");
  return ctx;
}
