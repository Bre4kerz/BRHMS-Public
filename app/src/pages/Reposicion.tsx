import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DataTable, type Column } from "../components/DataTable";
import { StatusBadge } from "../components/Badge";
import { Button } from "../components/Button";
import { TextField } from "../components/FormField";
import {
  createMakeupDayRequest, getCurrentEmployee, getPendingApproverForMakeupDay, listMyMakeupDayRequests,
} from "../lib/data";
import type { MakeupDayRequest } from "../lib/types";

export function ReposicionList() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const rows = listMyMakeupDayRequests(me.id);

  const columns: Column<MakeupDayRequest>[] = [
    { key: "a_reponer", header: "Día a reponer", render: (r) => r.diaAReponer },
    { key: "reposicion", header: "Día de reposición", render: (r) => r.diaReposicion },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForMakeupDay(r)?.nombre ?? "—" },
    { key: "seguimiento", header: "Seguimiento", render: (r) => `${r.seguimiento.stepNumber}/${r.seguimiento.totalSteps}` },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Solicitud de reposición</h1>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onNew={() => navigate("/operacion/reposicion/nuevo")}
        csvFilename="solicitud-reposicion"
      />
    </div>
  );
}

export function ReposicionNuevo() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const [diaAReponer, setDiaAReponer] = useState("");
  const [diaReposicion, setDiaReposicion] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!diaAReponer || !diaReposicion) {
      setError("Indica ambas fechas.");
      return;
    }
    await createMakeupDayRequest({ employeeId: me.id, diaAReponer, diaReposicion });
    navigate("/operacion/reposicion");
  }

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-medium">Nueva solicitud de reposición</h1>
      <form onSubmit={handleSubmit} className="bg-surface rounded-lg shadow-card p-6 space-y-5" noValidate>
        <TextField label="Día a reponer" type="date" value={diaAReponer} onChange={setDiaAReponer} required />
        <TextField label="Día de reposición" type="date" value={diaReposicion} onChange={setDiaReposicion} required />
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <div className="flex justify-between pt-2">
          <Button type="button" variant="secondary" onClick={() => navigate("/operacion/reposicion")}>Regresar</Button>
          <Button type="submit">Guardar</Button>
        </div>
      </form>
    </div>
  );
}
