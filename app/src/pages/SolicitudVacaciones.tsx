import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DataTable, type Column } from "../components/DataTable";
import { StatusBadge } from "../components/Badge";
import { Button } from "../components/Button";
import { TextField } from "../components/FormField";
import {
  createVacationRequest, getCurrentEmployee, getPendingApproverForVacation, getVacationBalance,
  listMyVacationRequests,
} from "../lib/data";
import type { VacationRequest } from "../lib/types";

export function SolicitudVacacionesList() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const rows = listMyVacationRequests(me.id);

  const columns: Column<VacationRequest>[] = [
    { key: "fecha", header: "Fecha", render: (r) => r.fechaInicio, sortValue: (r) => r.fechaInicio },
    { key: "dias", header: "Cantidad días", render: (r) => r.cantidadDias, sortValue: (r) => r.cantidadDias },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForVacation(r)?.nombre ?? "—" },
    { key: "seguimiento", header: "Seguimiento", render: (r) => `${r.seguimiento.stepNumber}/${r.seguimiento.totalSteps}` },
    { key: "estado", header: "Estado", render: (r) => <StatusBadge status={r.estado} /> },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Solicitud de vacaciones</h1>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onNew={() => navigate("/operacion/vacaciones/nuevo")}
        csvFilename="solicitud-vacaciones"
      />
    </div>
  );
}

export function SolicitudVacacionesNuevo() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const balance = getVacationBalance(me.id);
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [error, setError] = useState<string | null>(null);

  function diasEntre(a: string, b: string) {
    if (!a || !b) return 0;
    const ms = new Date(b).getTime() - new Date(a).getTime();
    return Math.max(0, Math.round(ms / 86_400_000) + 1);
  }
  const cantidadDias = diasEntre(fechaInicio, fechaFin);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!fechaInicio || !fechaFin || fechaFin < fechaInicio) {
      setError("Revisa las fechas: la de fin no puede ser anterior a la de inicio.");
      return;
    }
    if (cantidadDias > balance.saldo) {
      setError(`Solo tienes ${balance.saldo} día(s) disponibles.`);
      return;
    }
    await createVacationRequest({ employeeId: me.id, fechaInicio, fechaFin, cantidadDias });
    navigate("/operacion/vacaciones");
  }

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-medium">Nueva solicitud de vacaciones</h1>
      <p className="text-sm text-text-muted">Saldo disponible: {balance.saldo} día(s).</p>
      <form onSubmit={handleSubmit} className="bg-surface rounded-lg shadow-card p-6 space-y-5" noValidate>
        <div className="grid sm:grid-cols-2 gap-4">
          <TextField label="Fecha de inicio" type="date" value={fechaInicio} onChange={setFechaInicio} required />
          <TextField label="Fecha de fin" type="date" value={fechaFin} onChange={setFechaFin} required />
        </div>
        <p className="text-sm text-text-muted">Días solicitados: {cantidadDias}</p>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <div className="flex justify-between pt-2">
          <Button type="button" variant="secondary" onClick={() => navigate("/operacion/vacaciones")}>Regresar</Button>
          <Button type="submit">Guardar</Button>
        </div>
      </form>
    </div>
  );
}
