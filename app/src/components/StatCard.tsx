import { ReactNode } from "react";

interface Props {
  label: string;
  value: ReactNode;
  sub?: string;
  /** 0..1: pinta la cifra en acento y una barra de avance debajo. */
  progress?: number;
}

export function StatCard({ label, value, sub, progress }: Props) {
  return (
    <div className="rounded-lg shadow-card bg-surface p-5 flex flex-col gap-2">
      <p className="text-sm text-text-muted">{label}</p>
      <p className={`text-xl font-medium leading-none tabular-nums ${progress != null ? "text-accent" : ""}`}>{value}</p>
      {progress != null ? (
        <div className="h-1 rounded-pill bg-border overflow-hidden" aria-hidden="true">
          <div className="h-full rounded-pill bg-accent" style={{ width: `${Math.min(1, Math.max(0, progress)) * 100}%` }} />
        </div>
      ) : null}
      {sub ? <p className="text-xs text-text-muted">{sub}</p> : null}
    </div>
  );
}
