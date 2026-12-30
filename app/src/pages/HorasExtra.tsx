import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DataTable, type Column } from "../components/DataTable";
import { StatusBadge } from "../components/Badge";
import { Button } from "../components/Button";
import { TextAreaField, TextField } from "../components/FormField";
import {
  createOvertimeRequest, getCurrentEmployee, getPendingApproverForOvertime, getTeam, listMyOvertimeRequests,
} from "../lib/data";
import type { OvertimeRequest } from "../lib/types";
import { today } from "../lib/fecha";

export function HorasExtraList() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const rows = listMyOvertimeRequests(me.id);

  const columns: Column<OvertimeRequest>[] = [
    { key: "fecha", header: "Fecha solicitud", render: (r) => r.fechaSolicitud },
    { key: "fechaTrabajo", header: "Fecha del trabajo", render: (r) => r.empleados[0]?.fecha ?? "—" },
    { key: "empleados", header: "Empleados", render: (r) => r.empleados.map((e) => e.nombre).join(", ") },
    { key: "origen", header: "Origen", render: (r) => r.origen },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForOvertime(r)?.nombre ?? "—" },
    { key: "seguimiento", header: "Seguimiento", render: (r) => `${r.seguimiento.stepNumber}/${r.seguimiento.totalSteps}` },
    { key: "estado", header: "Estado", render: (r) => <StatusBadge status={r.estado} /> },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Solicitud de horas extra</h1>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onNew={() => navigate("/operacion/horas-extra/nuevo")}
        csvFilename="horas-extra"
      />
    </div>
  );
}


export function HorasExtraNuevo() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const team = getTeam();
  const [origen, setOrigen] = useState("");
  const [fecha, setFecha] = useState(today());
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  function toggle(employeeId: string) {
    setSelected((s) => {
      const next = { ...s };
      if (employeeId in next) delete next[employeeId];
      else next[employeeId] = "1";
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const empleados = Object.entries(selected)
      .map(([employeeId, horas]) => {
        const emp = team.find((t) => t.id === employeeId);
        return emp ? { employeeId, nombre: emp.nombre, horas: Number(horas) || 0, fecha } : null;
      })
      .filter((x): x is { employeeId: string; nombre: string; horas: number; fecha: string } => !!x && x.horas > 0);

    if (!origen.trim() || !fecha || empleados.length === 0) {
      setError("Indica el origen, la fecha y al menos un empleado con horas mayores a 0.");
      return;
    }
    await createOvertimeRequest({ requestedBy: me.id, origen, empleados });
    navigate("/operacion/horas-extra");
  }

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-medium">Nueva solicitud de horas extra</h1>
      <form onSubmit={handleSubmit} className="bg-surface rounded-lg shadow-card p-6 space-y-5" noValidate>
        <TextAreaField label="Origen" placeholder="Motivo del trabajo extra" value={origen} onChange={(e) => setOrigen(e.target.value)} />
        <TextField label="Fecha del trabajo extra" type="date" value={fecha} onChange={setFecha} required />
        <fieldset className="space-y-2">
          <legend className="text-sm text-text mb-1">Empleados de tu equipo</legend>
          {team.length === 0 ? (
            <p className="text-sm text-text-muted">No hay otros empleados activos en tu departamento para incluir en esta solicitud.</p>
          ) : null}
          {team.map((t) => (
            <div key={t.id} className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-sm flex-1">
                <input type="checkbox" checked={t.id in selected} onChange={() => toggle(t.id)} />
                {t.nombre}
              </label>
              {t.id in selected ? (
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={selected[t.id]}
                  onChange={(e) => setSelected((s) => ({ ...s, [t.id]: e.target.value }))}
                  className="w-20 rounded-sm border border-border-input px-2 py-1 text-sm"
                  aria-label={`Horas para ${t.nombre}`}
                />
              ) : null}
            </div>
          ))}
        </fieldset>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <div className="flex justify-between pt-2">
          <Button type="button" variant="secondary" onClick={() => navigate("/operacion/horas-extra")}>Regresar</Button>
          <Button type="submit">Guardar</Button>
        </div>
      </form>
    </div>
  );
}
