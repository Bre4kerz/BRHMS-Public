import { ReactNode, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { loadRealDirectory, loadRealRequests, loadRealSelfServiceData, setCurrentEmployeeId } from "../lib/data";
import { ResetPasswordPage } from "../pages/ResetPasswordPage";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, employee, loading, passwordRecovery, signOut } = useAuth();
  const location = useLocation();
  const [directoryState, setDirectoryState] = useState<"idle" | "loading" | "ready" | "error">("idle");

  useEffect(() => {
    if (!employee) return;
    setDirectoryState("loading");
    Promise.all([loadRealDirectory(), loadRealSelfServiceData(), loadRealRequests()])
      .then(() => {
        setCurrentEmployeeId(employee.id);
        setDirectoryState("ready");
      })
      .catch(() => setDirectoryState("error"));
  }, [employee?.id]);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-text-muted">Cargando…</div>;
  }

  if (!session) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (passwordRecovery) {
    return <ResetPasswordPage />;
  }

  if (!employee) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-sm text-center flex flex-col gap-3">
          <p className="text-text">Tu cuenta no está vinculada a ningún empleado todavía.</p>
          <p className="text-sm text-text-muted">Pide a Recursos Humanos que te dé de alta con este correo.</p>
          <button type="button" onClick={() => signOut()} className="text-sm text-accent underline">
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  if (directoryState === "error") {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-sm text-center flex flex-col gap-3">
          <p className="text-text">No se pudo cargar el directorio de empleados.</p>
          <button type="button" onClick={() => signOut()} className="text-sm text-accent underline">
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  if (directoryState !== "ready") {
    return <div className="min-h-screen flex items-center justify-center text-text-muted">Cargando…</div>;
  }

  return <>{children}</>;
}
