import type { ReactNode } from "react";

/** Mensaje de estado inline, usado en formularios (login, recuperar contraseña). */
export function Notice({ tone, children }: { tone: "ok" | "danger" | "warn" | "info"; children: ReactNode }) {
  const styles = {
    ok: "border-success/40 bg-success/10 text-success",
    danger: "border-danger/40 bg-danger/10 text-danger",
    warn: "border-warning/40 bg-warning/10 text-warning",
    info: "border-border bg-surface text-text",
  }[tone];
  return (
    <p role={tone === "danger" ? "alert" : "status"} className={`rounded-md border px-3 py-2 text-xs ${styles}`}>
      {children}
    </p>
  );
}
