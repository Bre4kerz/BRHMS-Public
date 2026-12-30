import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DataTable, type Column } from "../components/DataTable";
import { StatusBadge } from "../components/Badge";
import { Button } from "../components/Button";
import { TextField } from "../components/FormField";
import {
  createHomeOfficeRequest, getCurrentEmployee, getPendingApproverForHomeOffice, listMyHomeOfficeRequests,
} from "../lib/data";
import type { HomeOfficeRequest } from "../lib/types";

export function HomeOfficeList() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const rows = listMyHomeOfficeRequests(me.id);

  const columns: Column<HomeOfficeRequest>[] = [
    { key: "dia", header: "Día de home office", render: (r) => r.diaHomeOffice },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForHomeOffice(r)?.nombre ?? "—" },
    { key: "seguimiento", header: "Seguimiento", render: (r) => `${r.seguimiento.stepNumber}/${r.seguimiento.totalSteps}` },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Solicitud de home office</h1>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onNew={() => navigate("/operacion/home-office/nuevo")}
        csvFilename="solicitud-homeoffice"
      />
    </div>
  );
}

export function HomeOfficeNuevo() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const [dia, setDia] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dia) {
      setError("Indica el día de home office.");
      return;
    }
    await createHomeOfficeRequest({ employeeId: me.id, diaHomeOffice: dia });
    navigate("/operacion/home-office");
  }

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-medium">Nueva solicitud de home office</h1>
      <form onSubmit={handleSubmit} className="bg-surface rounded-lg shadow-card p-6 space-y-5" noValidate>
        <TextField label="Día de home office" type="date" value={dia} onChange={setDia} required />
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <div className="flex justify-between pt-2">
          <Button type="button" variant="secondary" onClick={() => navigate("/operacion/home-office")}>Regresar</Button>
          <Button type="submit">Guardar</Button>
        </div>
      </form>
    </div>
  );
}
