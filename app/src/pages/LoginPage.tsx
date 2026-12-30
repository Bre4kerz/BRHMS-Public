import { FormEvent, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ArrowLeft, Fingerprint, Loader2, LogIn, Mail, Monitor } from "lucide-react";
import { TextField } from "../components/FormField";
import { Button } from "../components/Button";
import { AuthLayout } from "../components/AuthLayout";
import { Notice } from "../components/Notice";
import { useAuth } from "../contexts/AuthContext";
import { passkeysSupported } from "../lib/passkeys";

type Modo = "entrar" | "recuperar";

export function LoginPage() {
  const { session, signIn, signInWithMicrosoft, signInWithPasskey, sendPasswordReset } = useAuth();
  const location = useLocation();
  const [modo, setModo] = useState<Modo>("entrar");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [enviadoA, setEnviadoA] = useState("");
  const [cargando, setCargando] = useState(false);

  if (session) {
    const destino = (location.state as { from?: string } | null)?.from ?? "/";
    return <Navigate to={destino} replace />;
  }

  function cambiarModo(siguiente: Modo) {
    setModo(siguiente);
    setError("");
    setEnviadoA("");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setCargando(true);
    const { error } = await signIn(email, password);
    if (error) setError(error);
    setCargando(false);
  }

  async function handleRecuperar(e: FormEvent) {
    e.preventDefault();
    setError("");
    setCargando(true);
    const { error } = await sendPasswordReset(email);
    if (error) setError(error);
    else setEnviadoA(email.trim());
    setCargando(false);
  }

  async function handlePasskey() {
    setError("");
    setCargando(true);
    const { error } = await signInWithPasskey();
    if (error) setError(error);
    setCargando(false);
  }

  async function handleMicrosoft() {
    setError("");
    setCargando(true);
    const { error } = await signInWithMicrosoft();
    if (error) setError(error);
    setCargando(false);
  }

  if (modo === "recuperar") {
    return (
      <AuthLayout title="Recuperar contraseña" description="Te enviaremos un enlace para elegir una nueva.">
        <form onSubmit={handleRecuperar} className="mt-6 flex flex-col gap-4">
          {error ? <Notice tone="danger">{error}</Notice> : null}
          {enviadoA ? (
            <Notice tone="ok">
              Si {enviadoA} tiene una cuenta, el enlace está en camino. Ábrelo pronto; caduca después de un rato.
            </Notice>
          ) : null}

          <TextField label="Correo" type="email" value={email} onChange={setEmail} required className="h-10" />

          <Button type="submit" loading={cargando} className="h-10 w-full rounded-[var(--radius-md)]" icon={<Mail size={15} />}>
            {enviadoA ? "Enviar el enlace de nuevo" : "Enviar enlace"}
          </Button>
        </form>

        <Button variant="ghost" onClick={() => cambiarModo("entrar")} className="mt-4 h-9 w-full rounded-[var(--radius-md)]" icon={<ArrowLeft size={15} />}>
          Volver a entrar
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Entrar" description="Usa tu correo y contraseña del portal.">
      <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
        {error ? <Notice tone="danger">{error}</Notice> : null}

        <TextField label="Correo" type="email" value={email} onChange={setEmail} required className="h-10" />

        <div className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="login-password" className="text-sm text-text">Contraseña</label>
            <button type="button" onClick={() => cambiarModo("recuperar")} className="text-xs font-medium text-accent hover:underline">
              ¿Olvidaste tu contraseña?
            </button>
          </div>
          <input
            id="login-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="h-10 rounded-md border border-border-input/70 bg-bg/55 px-3 text-sm text-text transition-colors focus-visible:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>

        <Button type="submit" loading={cargando} className="h-10 w-full rounded-[var(--radius-md)]" icon={<LogIn size={15} />}>
          Entrar
        </Button>
      </form>

      <div className="my-6 flex items-center gap-3 text-xs text-text-muted">
        <span className="h-px flex-1 bg-border" />
        o
        <span className="h-px flex-1 bg-border" />
      </div>

      {passkeysSupported() ? (
        <Button variant="secondary" onClick={handlePasskey} disabled={cargando} className="mb-2 h-10 w-full rounded-[var(--radius-md)]" icon={<Fingerprint size={15} />}>
          Entrar con llave de acceso
        </Button>
      ) : null}

      <Button
        variant="secondary"
        onClick={handleMicrosoft}
        disabled
        aria-describedby="microsoft-no-disponible"
        className="h-10 w-full rounded-[var(--radius-md)]"
        icon={<Monitor size={15} />}
      >
        Continuar con Microsoft
      </Button>
      <p id="microsoft-no-disponible" className="mt-2 text-center text-xs text-text-muted">
        El inicio de sesión con Microsoft no está disponible todavía.
      </p>
    </AuthLayout>
  );
}
