import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DataTable, type Column } from "../components/DataTable";
import { StatusBadge } from "../components/Badge";
import { Button } from "../components/Button";
import { SelectField, TextField } from "../components/FormField";
import { createTravelRequest, getCurrentEmployee, getPendingApproverForTravel, listMyTravelRequests } from "../lib/data";
import type { TravelRequest } from "../lib/types";

const tipoOptions = [
  { value: "nacional", label: "Nacional" },
  { value: "internacional", label: "Internacional" },
];

export function ViajeList() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const rows = listMyTravelRequests(me.id);

  const columns: Column<TravelRequest>[] = [
    { key: "folio", header: "Folio", render: (r) => r.folio },
    { key: "tipo", header: "Tipo solicitud", render: (r) => r.tipoSolicitud },
    { key: "nombre", header: "Nombre", render: (r) => r.nombreEmpleado },
    { key: "periodo", header: "Periodo", render: (r) => `${r.periodoInicio} – ${r.periodoFin}` },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForTravel(r)?.nombre ?? "—" },
    { key: "seguimiento", header: "Seguimiento", render: (r) => `${r.seguimiento.stepNumber}/${r.seguimiento.totalSteps}` },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Solicitud de viaje</h1>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onNew={() => navigate("/operacion/viaje/nuevo")}
        csvFilename="solicitud-viaje"
      />
    </div>
  );
}

export function ViajeNuevo() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const [tipo, setTipo] = useState("");
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!tipo || !inicio || !fin || fin < inicio) {
      setError("Completa el tipo y un periodo válido.");
      return;
    }
    await createTravelRequest({
      employeeId: me.id, nombreEmpleado: me.nombre, tipoSolicitud: tipo,
      periodoInicio: inicio, periodoFin: fin,
    });
    navigate("/operacion/viaje");
  }

  return (
    <div className="max-w-xl space-y-4">
      <h1 className="text-xl font-medium">Nueva solicitud de viaje</h1>
      <form onSubmit={handleSubmit} className="bg-surface rounded-lg shadow-card p-6 space-y-5" noValidate>
        <SelectField label="Tipo de solicitud" options={tipoOptions} value={tipo} onChange={(e) => setTipo(e.target.value)} required />
        <div className="grid sm:grid-cols-2 gap-4">
          <TextField label="Inicio del periodo" type="date" value={inicio} onChange={setInicio} required />
          <TextField label="Fin del periodo" type="date" value={fin} onChange={setFin} required />
        </div>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <div className="flex justify-between pt-2">
          <Button type="button" variant="secondary" onClick={() => navigate("/operacion/viaje")}>Regresar</Button>
          <Button type="submit">Guardar</Button>
        </div>
      </form>
    </div>
  );
}
