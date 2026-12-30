import { useNavigate } from "react-router-dom";
import { DataTable, type Column } from "../components/DataTable";
import { StatusBadge } from "../components/Badge";
import { getCurrentEmployee, getMotivo, getPendingApproverForPermission, listMyPermissionRequests } from "../lib/data";
import type { PermissionRequest } from "../lib/types";

export function SolicitudPermisosList() {
  const me = getCurrentEmployee();
  const navigate = useNavigate();
  const rows = listMyPermissionRequests(me.id);

  const columns: Column<PermissionRequest>[] = [
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre, sortValue: (r) => r.solicitanteNombre },
    { key: "fecha", header: "Fecha solicitud", render: (r) => r.fechaInicio, sortValue: (r) => r.fechaInicio },
    { key: "motivo", header: "Motivo", render: (r) => getMotivo(r.motivoId)?.motivo ?? "—" },
    { key: "recupera", header: "Recupera a las", render: (r) => r.horaCompensacion ?? "—" },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForPermission(r)?.nombre ?? "—" },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
  ];

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-medium">Solicitud de permisos</h1>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onNew={() => navigate("/operacion/permisos/nuevo")}
        csvFilename="solicitud-permisos"
      />
    </div>
  );
}
