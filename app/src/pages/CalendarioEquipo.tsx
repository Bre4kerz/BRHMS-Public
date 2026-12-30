import { useEffect, useMemo, useState } from "react";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { listDiasFestivos, listTeamAbsences, type TeamAbsence } from "../lib/data";
import { toISO } from "../lib/fecha";

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const TIPO_LABEL: Record<string, string> = {
  vacaciones: "Vacaciones",
  con_goce: "Permiso con goce",
  sin_goce: "Permiso sin goce",
  incapacidad: "Incapacidad",
  entrada_tardia: "Entrada tardía",
  salida_anticipada: "Salida anticipada",
};

const TIPO_TONE: Record<string, string> = {
  vacaciones: "bg-accent/10 text-accent",
  con_goce: "bg-success/10 text-success",
  sin_goce: "bg-warning/10 text-warning",
  incapacidad: "bg-danger/10 text-danger",
  entrada_tardia: "bg-text/10 text-text-muted",
  salida_anticipada: "bg-text/10 text-text-muted",
};

const FESTIVO_TONE = "bg-surface text-text-muted border border-border";

// Entrada tardía y salida anticipada comparten color: van juntas en la leyenda.
const LEYENDA: { label: string; tone: string }[] = [
  { label: "Vacaciones", tone: TIPO_TONE.vacaciones },
  { label: "Permiso con goce", tone: TIPO_TONE.con_goce },
  { label: "Permiso sin goce", tone: TIPO_TONE.sin_goce },
  { label: "Incapacidad", tone: TIPO_TONE.incapacidad },
  { label: "Entrada tardía o salida anticipada", tone: TIPO_TONE.entrada_tardia },
  { label: "Día festivo", tone: FESTIVO_TONE },
];

export function CalendarioEquipo() {
  const [monthOffset, setMonthOffset] = useState(0);
  const [absences, setAbsences] = useState<TeamAbsence[]>([]);
  const [error, setError] = useState<string | null>(null);

  const today = new Date();
  const viewMonth = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const monthStart = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  const monthEnd = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0);

  useEffect(() => {
    setError(null);
    listTeamAbsences(toISO(monthStart), toISO(monthEnd))
      .then(setAbsences)
      .catch(() => setError("No se pudo cargar el calendario de equipo."));
    // monthStart/monthEnd se derivan solo de monthOffset (today no cambia en la sesión).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthOffset]);

  const celdas = useMemo(() => {
    const primerDiaSemana = (monthStart.getDay() + 6) % 7; // lunes = 0
    const dias: { fecha: Date; enMes: boolean }[] = [];
    for (let i = primerDiaSemana; i > 0; i--) {
      dias.push({ fecha: new Date(monthStart.getFullYear(), monthStart.getMonth(), 1 - i), enMes: false });
    }
    for (let d = 1; d <= monthEnd.getDate(); d++) {
      dias.push({ fecha: new Date(monthStart.getFullYear(), monthStart.getMonth(), d), enMes: true });
    }
    while (dias.length % 7 !== 0) {
      const siguiente = new Date(dias[dias.length - 1].fecha);
      siguiente.setDate(siguiente.getDate() + 1);
      dias.push({ fecha: siguiente, enMes: false });
    }
    return dias;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthOffset]);

  function ausenciasDe(fecha: Date): TeamAbsence[] {
    const iso = toISO(fecha);
    return absences.filter((a) => a.fechaInicio <= iso && a.fechaFin >= iso);
  }

  const hoyISO = toISO(today);
  const festivos = listDiasFestivos();

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Calendario de equipo</h1>
      <p className="text-sm text-text-muted">
        Vacaciones y permisos ya autorizados de tu departamento y los días festivos
      </p>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      <div className="bg-surface rounded-lg shadow-card p-6">
        <div className="flex items-center justify-between mb-4">
          <button
            type="button" onClick={() => setMonthOffset((m) => m - 1)}
            className="p-2 rounded-md hover:bg-bg text-text-muted" aria-label="Mes anterior"
          >
            <CaretLeft size={18} />
          </button>
          <div className="flex items-center gap-3">
            <h2 className="font-medium">
              {(() => {
                const s = viewMonth.toLocaleDateString("es-MX", { month: "long", year: "numeric" });
                return s.charAt(0).toUpperCase() + s.slice(1);
              })()}
            </h2>
            {monthOffset !== 0 ? (
              <button type="button" onClick={() => setMonthOffset(0)} className="text-xs text-accent hover:underline">
                Hoy
              </button>
            ) : null}
          </div>
          <button
            type="button" onClick={() => setMonthOffset((m) => m + 1)}
            className="p-2 rounded-md hover:bg-bg text-text-muted" aria-label="Mes siguiente"
          >
            <CaretRight size={18} />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-xs font-medium text-text-muted mb-1">
          {DIAS.map((d) => <div key={d} className="text-center py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {celdas.map(({ fecha, enMes }, i) => {
            const iso = toISO(fecha);
            const ausencias = ausenciasDe(fecha);
            const festivo = festivos.find((d) => d.fecha === iso);
            return (
              <div
                key={iso + i}
                className={`min-h-[84px] rounded-md p-1.5 ${enMes ? "bg-bg" : "bg-transparent opacity-40"} ${iso === hoyISO ? "ring-1 ring-accent" : ""}`}
              >
                <p className={`text-xs tabular-nums ${iso === hoyISO ? "text-accent font-medium" : enMes ? "text-text" : "text-text-muted"}`}>{fecha.getDate()}</p>
                <div className="flex flex-col gap-0.5 mt-1">
                  {festivo ? (
                    <span title={`Día festivo: ${festivo.nombre}`} className={`truncate rounded px-1 py-0.5 text-[11px] leading-tight ${FESTIVO_TONE}`}>
                      {festivo.nombre}
                    </span>
                  ) : null}
                  {ausencias.slice(0, 3).map((a, j) => (
                    <span
                      key={`${a.employeeId}-${a.fechaInicio}-${j}`}
                      title={`${a.nombre} — ${TIPO_LABEL[a.tipo] ?? a.tipo} (${a.fechaInicio} a ${a.fechaFin})`}
                      className={`truncate rounded px-1 py-0.5 text-[11px] leading-tight ${TIPO_TONE[a.tipo] ?? "bg-bg text-text-muted"}`}
                    >
                      {a.nombre.split(" ")[0]}
                    </span>
                  ))}
                  {ausencias.length > 3 ? (
                    <span className="text-[11px] text-text-muted">+{ausencias.length - 3} más</span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-text-muted" aria-label="Qué significa cada color">
          {LEYENDA.map((l) => (
            <li key={l.label} className="flex items-center gap-2">
              <span className={`inline-block w-3 h-3 rounded-sm border border-current ${l.tone}`} aria-hidden />
              {l.label}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
