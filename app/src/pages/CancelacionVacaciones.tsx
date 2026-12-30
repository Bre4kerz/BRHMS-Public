import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DataTable, type Column } from "../components/DataTable";
import { StatusBadge } from "../components/Badge";
import { Button } from "../components/Button";
import { SelectField, TextField } from "../components/FormField";
import {
  createVacationCancellation, getCurrentEmployee, getPendingApproverForVacationCancellation,
  listMyVacationCancellations, listMyVacationRequests,
} from "../lib/data";
import type { VacationCancellation } from "../lib/types";

export function CancelacionVacacionesList() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const rows = listMyVacationCancellations(me.id);
  const requests = listMyVacationRequests(me.id);

  const columns: Column<VacationCancellation>[] = [
    {
      key: "fecha", header: "Fecha",
      render: (r) => requests.find((req) => req.id === r.vacationRequestId)?.fechaInicio ?? "—",
    },
    { key: "dias", header: "Cantidad días", render: (r) => r.cantidadDias },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForVacationCancellation(r)?.nombre ?? "—" },
    { key: "seguimiento", header: "Seguimiento", render: (r) => `${r.seguimiento.stepNumber}/${r.seguimiento.totalSteps}` },
    { key: "estado", header: "Estado", render: (r) => <StatusBadge status={r.estado} /> },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Cancelación de vacaciones</h1>
      {requests.length === 0 ? (
        <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">
          No tienes vacaciones autorizadas para cancelar todavía.
        </p>
      ) : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          onNew={() => navigate("/operacion/vacaciones/cancelacion/nuevo")}
          csvFilename="cancelacion-vacaciones"
        />
      )}
    </div>
  );
}

export function CancelacionVacacionesNuevo() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const requests = listMyVacationRequests(me.id).filter((r) => r.estado === "autorizada");
  const [vacationRequestId, setVacationRequestId] = useState("");
  const [cantidadDias, setCantidadDias] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const dias = Number(cantidadDias);
    if (!vacationRequestId || !dias || dias <= 0) {
      setError("Selecciona la solicitud y una cantidad de días válida.");
      return;
    }
    const solicitud = requests.find((r) => r.id === vacationRequestId);
    if (!solicitud || dias > solicitud.cantidadDias) {
      setError(`No puedes cancelar más de los ${solicitud?.cantidadDias ?? 0} día(s) autorizados en esa solicitud.`);
      return;
    }
    await createVacationCancellation({ employeeId: me.id, vacationRequestId, cantidadDias: dias });
    navigate("/operacion/vacaciones/cancelacion");
  }

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-medium">Nueva cancelación de vacaciones</h1>
      <form onSubmit={handleSubmit} className="bg-surface rounded-lg shadow-card p-6 space-y-5" noValidate>
        <SelectField
          label="Solicitud de vacaciones autorizada"
          options={requests.map((r) => ({ value: r.id, label: `${r.fechaInicio} — ${r.cantidadDias} día(s)` }))}
          value={vacationRequestId}
          onChange={(e) => setVacationRequestId(e.target.value)}
          required
        />
        <TextField label="Días a cancelar" type="number" value={cantidadDias} onChange={setCantidadDias} required />
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <div className="flex justify-between pt-2">
          <Button type="button" variant="secondary" onClick={() => navigate("/operacion/vacaciones/cancelacion")}>Regresar</Button>
          <Button type="submit">Guardar</Button>
        </div>
      </form>
    </div>
  );
}
