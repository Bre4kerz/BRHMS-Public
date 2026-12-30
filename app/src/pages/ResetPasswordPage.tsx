import { FormEvent, useState } from "react";
import { KeyRound } from "lucide-react";
import { TextField } from "../components/FormField";
import { Button } from "../components/Button";
import { AuthLayout } from "../components/AuthLayout";
import { Notice } from "../components/Notice";
import { useAuth } from "../contexts/AuthContext";

const LONGITUD_MINIMA = 8;

/** Se muestra tras abrir el enlace de recuperación del correo, antes de entrar al portal. */
export function ResetPasswordPage() {
  const { user, updatePassword, signOut } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < LONGITUD_MINIMA) {
      setError(`Usa al menos ${LONGITUD_MINIMA} caracteres.`);
      return;
    }
    if (password !== confirmacion) {
      setError("Las dos contraseñas no coinciden.");
      return;
    }
    setError("");
    setGuardando(true);
    const { error } = await updatePassword(password);
    if (error) {
      setError(error);
      setGuardando(false);
    }
    // Al guardar sin error, el contexto sale de modo recuperación y se entra al portal.
  }

  return (
    <AuthLayout
      title="Elige una contraseña nueva"
      description={user?.email ? `Para ${user.email}. Seguirás con la sesión iniciada al guardarla.` : "Elige una contraseña segura para continuar."}
    >
      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        {error ? <Notice tone="danger">{error}</Notice> : null}

        <TextField
          label="Nueva contraseña"
          type="password"
          value={password}
          onChange={setPassword}
          hint={`Al menos ${LONGITUD_MINIMA} caracteres.`}
          required
          className="h-10"
        />
        <TextField label="Confirma la contraseña" type="password" value={confirmacion} onChange={setConfirmacion} required className="h-10" />

        <Button type="submit" loading={guardando} className="h-10 w-full rounded-[var(--radius-md)]" icon={<KeyRound size={15} />}>
          Guardar contraseña
        </Button>
      </form>

      <Button variant="ghost" onClick={() => signOut()} disabled={guardando} className="mt-4 h-9 w-full rounded-[var(--radius-md)]">
        Cancelar y cerrar sesión
      </Button>
    </AuthLayout>
  );
}
