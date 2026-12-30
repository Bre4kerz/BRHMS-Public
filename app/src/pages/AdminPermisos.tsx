import { useState } from "react";
import { CaretDown, CaretRight } from "@phosphor-icons/react";
import { DataTable, type Column } from "../components/DataTable";
import { Button } from "../components/Button";
import { StatusBadge } from "../components/Badge";
import {
  getCurrentEmployee, getEmployeeById, getFirstApprover, getMotivo, getPendingApproverForHomeOffice,
  getPendingApproverForMakeupDay, getPendingApproverForOvertime, getPendingApproverForPermission,
  getPendingApproverForTravel, getPendingApproverForVacation, getPendingApproverForVacationCancellation,
  listAllAttendance, listAllHomeOfficeRequests, listAllMakeupDayRequests, listAllOvertimeRequests,
  listAllPermissionRequests, listAllTravelRequests, listAllVacationCancellations, listAllVacationRequests,
  listPendingManualAttendance,
  resolveHomeOfficeRequest, resolveManualAttendance, resolveMakeupDayRequest, resolveOvertimeRequest,
  resolvePermissionRequest, resolveTravelRequest, resolveVacationCancellationRequest, resolveVacationRequest,
} from "../lib/data";
import {
  downloadPdf, generateCancelacionVacacionesPdf, generateHomeOfficePdf, generateHorasExtraPdf,
  generatePermisoPdf, generateReposicionPdf, generateVacacionPdf, generateViajePdf,
} from "../lib/pdf";
import { displayNameFromEvidenciaPath, getSignedUrl } from "../lib/storage";
import type {
  ApprovalHistoryEntry, AttendanceRecord, HomeOfficeRequest, MakeupDayRequest, OvertimeRequest, PermissionRequest,
  TravelRequest, VacationCancellation, VacationRequest,
} from "../lib/types";

const tipoLabels: Record<PermissionRequest["tipo"], string> = {
  con_goce: "Con goce",
  sin_goce: "Sin goce",
  incapacidad: "Incapacidad",
  entrada_tardia: "Entrada tardía",
  salida_anticipada: "Salida anticipada",
};

async function descargar(generator: () => Promise<Uint8Array>, filename: string) {
  const bytes = await generator();
  downloadPdf(bytes, filename);
}

async function verEvidencia(path: string) {
  const url = await getSignedUrl("evidencias", path);
  if (url) window.open(url, "_blank", "noopener");
}

async function verFotoChecador(path: string) {
  const url = await getSignedUrl("checador", path);
  if (url) window.open(url, "_blank", "noopener");
}

function renderUbicacionFoto(r: AttendanceRecord) {
  const hayUbicacion = r.ubicacionLat != null && r.ubicacionLng != null;
  // Lo que falta se dice explícito, para que quien autoriza sepa que no se capturó.
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {hayUbicacion ? (
        <a
          href={`https://www.google.com/maps?q=${r.ubicacionLat},${r.ubicacionLng}`}
          target="_blank" rel="noopener noreferrer"
          className="text-accent underline"
        >
          Ubicación
        </a>
      ) : <span className="text-text-muted">Sin ubicación</span>}
      {r.fotoPath ? (
        <button type="button" onClick={() => verFotoChecador(r.fotoPath!)} className="text-accent underline">
          Foto
        </button>
      ) : <span className="text-text-muted">Sin foto</span>}
      <span className="font-mono text-text-muted">{r.ipAddress ? `IP ${r.ipAddress}` : "Sin IP"}</span>
    </div>
  );
}

function AccionesCadena({
  pendiente, autorizada, onAprobar, onRechazar, onDescargar, aviso,
}: {
  pendiente: boolean; autorizada: boolean;
  onAprobar: () => void; onRechazar: () => void; onDescargar: () => void;
  aviso?: string;
}) {
  if (pendiente) {
    return (
      <div className="space-y-1">
        {aviso ? <p className="text-xs text-warning">⚠ {aviso}</p> : null}
        <div className="flex gap-2">
          <Button size="sm" onClick={onAprobar}>Aprobar</Button>
          <Button size="sm" variant="danger" onClick={onRechazar}>Rechazar</Button>
        </div>
      </div>
    );
  }
  if (autorizada) {
    return <Button size="sm" variant="secondary" onClick={onDescargar}>Descargar PDF</Button>;
  }
  return <span className="text-text-muted text-xs">—</span>;
}

// Muestra el contador de seguimiento de siempre ("1/3") con un desplegable
// opcional del historial ya grabado (hr_compute_decision), antes solo
// visible dentro del PDF descargado.
function SeguimientoCell({ stepNumber, totalSteps, historial }: {
  stepNumber: number; totalSteps: number; historial: ApprovalHistoryEntry[];
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="flex items-center gap-1 text-xs"
        onClick={() => setAbierto((a) => !a)}
        disabled={historial.length === 0}
      >
        {stepNumber}/{totalSteps}
        {historial.length > 0 ? (abierto ? <CaretDown size={12} /> : <CaretRight size={12} />) : null}
      </button>
      {abierto && historial.length > 0 ? (
        <ul className="mt-1 space-y-1 text-xs text-text-muted">
          {historial.map((h, i) => (
            <li key={i}>
              {h.approverNombre} ({h.rol}) — <StatusBadge status={h.decision} />{" "}
              {new Date(h.fecha).toLocaleString("es-MX")}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function rangosSolapan(aInicio: string, aFin: string, bInicio: string, bFin: string) {
  return aInicio <= bFin && bInicio <= aFin;
}

// Cuenta compañeros del mismo departamento ya ausentes (autorizados) en
// fechas que se traslapan con la solicitud en turno — solo un aviso
// informativo al aprobar, nunca bloquea el botón.
function contarAusentesSolapados(
  employeeId: string, fechaInicio: string, fechaFin: string,
  vacaciones: VacationRequest[], permisos: PermissionRequest[],
): number {
  const depto = getEmployeeById(employeeId)?.departmentId;
  if (!depto) return 0;
  const mismoDepto = (otroId: string) => otroId !== employeeId && getEmployeeById(otroId)?.departmentId === depto;
  const vac = vacaciones.filter((v) =>
    v.estado === "autorizada" && mismoDepto(v.employeeId) && rangosSolapan(fechaInicio, fechaFin, v.fechaInicio, v.fechaFin));
  const per = permisos.filter((p) =>
    p.estatus === "autorizada" && mismoDepto(p.employeeId) && rangosSolapan(fechaInicio, fechaFin, p.fechaInicio, p.fechaFin));
  return vac.length + per.length;
}

export function AdminPermisos() {
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  const me = getCurrentEmployee();
  const esAdmin = me.role === "rh_admin";

  const pendingAttendance = listPendingManualAttendance()
    .filter((r) => esAdmin || getFirstApprover(r.employeeId, "permisos")?.id === me.id);
  const resolvedAttendance = listAllAttendance()
    // Resueltas a mano, o reemplazadas por la checada del reloj (gana el reloj).
    .filter((r) => (r.origenEntrada === "manual" && r.estatusEntrada !== "pendiente") || r.manualReemplazado)
    .filter((r) => esAdmin || getFirstApprover(r.employeeId, "permisos")?.id === me.id)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
  const requests = listAllPermissionRequests()
    .filter((r) => esAdmin || getPendingApproverForPermission(r)?.id === me.id);
  const vacationRequests = listAllVacationRequests()
    .filter((r) => esAdmin || getPendingApproverForVacation(r)?.id === me.id);
  const cancelaciones = listAllVacationCancellations()
    .filter((r) => esAdmin || getPendingApproverForVacationCancellation(r)?.id === me.id);
  const horasExtra = listAllOvertimeRequests()
    .filter((r) => esAdmin || getPendingApproverForOvertime(r)?.id === me.id);
  const reposiciones = listAllMakeupDayRequests()
    .filter((r) => esAdmin || getPendingApproverForMakeupDay(r)?.id === me.id);
  const homeOffice = listAllHomeOfficeRequests()
    .filter((r) => esAdmin || getPendingApproverForHomeOffice(r)?.id === me.id);
  const viajes = listAllTravelRequests()
    .filter((r) => esAdmin || getPendingApproverForTravel(r)?.id === me.id);

  const attendanceColumns: Column<AttendanceRecord>[] = [
    { key: "empleado", header: "Empleado", render: (r) => getEmployeeById(r.employeeId)?.nombre ?? "—" },
    { key: "fecha", header: "Fecha", render: (r) => r.fecha },
    { key: "hora", header: "Hora solicitada", render: (r) => r.horaEntrada ?? "—" },
    { key: "autoriza", header: "Autoriza", render: (r) => getFirstApprover(r.employeeId, "permisos")?.nombre ?? "—" },
    { key: "checador", header: "Ubicación/Foto", render: renderUbicacionFoto },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <div className="flex gap-2">
          <Button size="sm" onClick={async () => { await resolveManualAttendance(r.id, "autorizada", me.id); refresh(); }}>
            Autorizar
          </Button>
          <Button size="sm" variant="danger" onClick={async () => { await resolveManualAttendance(r.id, "rechazada", me.id); refresh(); }}>
            Rechazar
          </Button>
        </div>
      ),
    },
  ];

  const resolvedAttendanceColumns: Column<AttendanceRecord>[] = [
    { key: "empleado", header: "Empleado", render: (r) => getEmployeeById(r.employeeId)?.nombre ?? "—" },
    { key: "fecha", header: "Fecha", render: (r) => r.fecha },
    {
      key: "hora", header: "Hora",
      render: (r) => (r.manualReemplazado ? r.manualReemplazado.horaEntrada : r.horaEntrada) ?? "—",
      exportValue: (r) => (r.manualReemplazado ? r.manualReemplazado.horaEntrada : r.horaEntrada) ?? "",
    },
    {
      key: "estatus", header: "Estatus",
      // El filtro de resolvedAttendance ya descarta "pendiente"/"automatica" salvo que el reloj la haya reemplazado.
      render: (r) => r.manualReemplazado ? (
        <span className="inline-flex flex-wrap items-center gap-2">
          <StatusBadge status={r.manualReemplazado.estatusEntrada} />
          <span className="text-xs text-text-muted">Reemplazada por el reloj ({r.horaEntrada ?? "—"})</span>
        </span>
      ) : (
        <StatusBadge status={r.estatusEntrada as "autorizada" | "rechazada"} />
      ),
      exportValue: (r) => r.manualReemplazado
        ? `${r.manualReemplazado.estatusEntrada} (reemplazada por el reloj ${r.horaEntrada ?? ""})`
        : r.estatusEntrada,
    },
    { key: "checador", header: "Ubicación/Foto", render: renderUbicacionFoto },
  ];

  const requestColumns: Column<PermissionRequest>[] = [
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre, sortValue: (r) => r.solicitanteNombre },
    { key: "tipo", header: "Tipo", render: (r) => tipoLabels[r.tipo] },
    { key: "fecha", header: "Fecha", render: (r) => r.fechaInicio, sortValue: (r) => r.fechaInicio },
    { key: "motivo", header: "Motivo", render: (r) => getMotivo(r.motivoId)?.motivo ?? "—" },
    { key: "recupera", header: "Recupera a las", render: (r) => r.horaCompensacion ?? "—" },
    {
      key: "evidencia",
      header: "Evidencia",
      render: (r) => (r.evidenciaNombre ? (
        <button
          type="button"
          className="text-accent underline text-xs"
          onClick={() => verEvidencia(r.evidenciaNombre!)}
          title={displayNameFromEvidenciaPath(r.evidenciaNombre)}
        >
          Ver
        </button>
      ) : "—"),
    },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForPermission(r)?.nombre ?? "—" },
    {
      key: "seguimiento", header: "Seguimiento",
      render: (r) => (
        <SeguimientoCell
          stepNumber={r.seguimiento.stepNumber} totalSteps={r.seguimiento.totalSteps} historial={r.seguimiento.historial}
        />
      ),
    },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <AccionesCadena
          pendiente={r.estatus === "pendiente"} autorizada={r.estatus === "autorizada"}
          onAprobar={async () => { await resolvePermissionRequest(r.id, "autorizada", me.id); refresh(); }}
          onRechazar={async () => { await resolvePermissionRequest(r.id, "rechazada", me.id); refresh(); }}
          onDescargar={() => descargar(() => generatePermisoPdf(r), `permiso-${r.id}`)}
          aviso={(() => {
            if (r.estatus !== "pendiente") return undefined;
            const n = contarAusentesSolapados(r.employeeId, r.fechaInicio, r.fechaFin, vacationRequests, requests);
            return n > 0 ? `${n} compañero(s) de su departamento ya ausentes esas fechas` : undefined;
          })()}
        />
      ),
    },
  ];

  const vacationColumns: Column<VacationRequest>[] = [
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre },
    { key: "fecha", header: "Fecha", render: (r) => r.fechaInicio, sortValue: (r) => r.fechaInicio },
    { key: "dias", header: "Días", render: (r) => r.cantidadDias },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForVacation(r)?.nombre ?? "—" },
    {
      key: "seguimiento", header: "Seguimiento",
      render: (r) => (
        <SeguimientoCell
          stepNumber={r.seguimiento.stepNumber} totalSteps={r.seguimiento.totalSteps} historial={r.seguimiento.historial}
        />
      ),
    },
    { key: "estado", header: "Estatus", render: (r) => <StatusBadge status={r.estado} /> },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <AccionesCadena
          pendiente={r.estado === "pendiente"} autorizada={r.estado === "autorizada"}
          onAprobar={async () => { await resolveVacationRequest(r.id, "autorizada", me.id); refresh(); }}
          onRechazar={async () => { await resolveVacationRequest(r.id, "rechazada", me.id); refresh(); }}
          onDescargar={() => descargar(() => generateVacacionPdf(r), `vacaciones-${r.id}`)}
          aviso={(() => {
            if (r.estado !== "pendiente") return undefined;
            const n = contarAusentesSolapados(r.employeeId, r.fechaInicio, r.fechaFin, vacationRequests, requests);
            return n > 0 ? `${n} compañero(s) de su departamento ya ausentes esas fechas` : undefined;
          })()}
        />
      ),
    },
  ];

  const cancelacionColumns: Column<VacationCancellation>[] = [
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre },
    { key: "dias", header: "Días a cancelar", render: (r) => r.cantidadDias },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForVacationCancellation(r)?.nombre ?? "—" },
    {
      key: "seguimiento", header: "Seguimiento",
      render: (r) => (
        <SeguimientoCell
          stepNumber={r.seguimiento.stepNumber} totalSteps={r.seguimiento.totalSteps} historial={r.seguimiento.historial}
        />
      ),
    },
    { key: "estado", header: "Estatus", render: (r) => <StatusBadge status={r.estado} /> },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <AccionesCadena
          pendiente={r.estado === "pendiente"} autorizada={r.estado === "autorizada"}
          onAprobar={async () => { await resolveVacationCancellationRequest(r.id, "autorizada", me.id); refresh(); }}
          onRechazar={async () => { await resolveVacationCancellationRequest(r.id, "rechazada", me.id); refresh(); }}
          onDescargar={() => descargar(() => generateCancelacionVacacionesPdf(r), `cancelacion-vacaciones-${r.id}`)}
        />
      ),
    },
  ];

  const horasExtraColumns: Column<OvertimeRequest>[] = [
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre },
    { key: "fecha", header: "Fecha solicitud", render: (r) => r.fechaSolicitud },
    { key: "empleados", header: "Empleados", render: (r) => r.empleados.map((e) => e.nombre).join(", ") },
    { key: "origen", header: "Origen", render: (r) => r.origen },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForOvertime(r)?.nombre ?? "—" },
    {
      key: "seguimiento", header: "Seguimiento",
      render: (r) => (
        <SeguimientoCell
          stepNumber={r.seguimiento.stepNumber} totalSteps={r.seguimiento.totalSteps} historial={r.seguimiento.historial}
        />
      ),
    },
    { key: "estado", header: "Estatus", render: (r) => <StatusBadge status={r.estado} /> },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <AccionesCadena
          pendiente={r.estado === "pendiente"} autorizada={r.estado === "autorizada"}
          onAprobar={async () => { await resolveOvertimeRequest(r.id, "autorizada", me.id); refresh(); }}
          onRechazar={async () => { await resolveOvertimeRequest(r.id, "rechazada", me.id); refresh(); }}
          onDescargar={() => descargar(() => generateHorasExtraPdf(r), `horas-extra-${r.id}`)}
        />
      ),
    },
  ];

  const reposicionColumns: Column<MakeupDayRequest>[] = [
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre },
    { key: "a_reponer", header: "Día a reponer", render: (r) => r.diaAReponer },
    { key: "reposicion", header: "Día de reposición", render: (r) => r.diaReposicion },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForMakeupDay(r)?.nombre ?? "—" },
    {
      key: "seguimiento", header: "Seguimiento",
      render: (r) => (
        <SeguimientoCell
          stepNumber={r.seguimiento.stepNumber} totalSteps={r.seguimiento.totalSteps} historial={r.seguimiento.historial}
        />
      ),
    },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <AccionesCadena
          pendiente={r.estatus === "pendiente"} autorizada={r.estatus === "autorizada"}
          onAprobar={async () => { await resolveMakeupDayRequest(r.id, "autorizada", me.id); refresh(); }}
          onRechazar={async () => { await resolveMakeupDayRequest(r.id, "rechazada", me.id); refresh(); }}
          onDescargar={() => descargar(() => generateReposicionPdf(r), `reposicion-${r.id}`)}
        />
      ),
    },
  ];

  const homeOfficeColumns: Column<HomeOfficeRequest>[] = [
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre },
    { key: "dia", header: "Día de home office", render: (r) => r.diaHomeOffice },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForHomeOffice(r)?.nombre ?? "—" },
    {
      key: "seguimiento", header: "Seguimiento",
      render: (r) => (
        <SeguimientoCell
          stepNumber={r.seguimiento.stepNumber} totalSteps={r.seguimiento.totalSteps} historial={r.seguimiento.historial}
        />
      ),
    },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <AccionesCadena
          pendiente={r.estatus === "pendiente"} autorizada={r.estatus === "autorizada"}
          onAprobar={async () => { await resolveHomeOfficeRequest(r.id, "autorizada", me.id); refresh(); }}
          onRechazar={async () => { await resolveHomeOfficeRequest(r.id, "rechazada", me.id); refresh(); }}
          onDescargar={() => descargar(() => generateHomeOfficePdf(r), `home-office-${r.id}`)}
        />
      ),
    },
  ];

  const viajeColumns: Column<TravelRequest>[] = [
    { key: "folio", header: "Folio", render: (r) => r.folio },
    { key: "solicitante", header: "Solicitante", render: (r) => r.solicitanteNombre },
    { key: "tipo", header: "Tipo solicitud", render: (r) => r.tipoSolicitud },
    { key: "periodo", header: "Periodo", render: (r) => `${r.periodoInicio} – ${r.periodoFin}` },
    { key: "autoriza", header: "Falta aprobación de", render: (r) => getPendingApproverForTravel(r)?.nombre ?? "—" },
    {
      key: "seguimiento", header: "Seguimiento",
      render: (r) => (
        <SeguimientoCell
          stepNumber={r.seguimiento.stepNumber} totalSteps={r.seguimiento.totalSteps} historial={r.seguimiento.historial}
        />
      ),
    },
    { key: "estatus", header: "Estatus", render: (r) => <StatusBadge status={r.estatus} /> },
    {
      key: "acciones",
      header: "Acciones",
      render: (r) => (
        <AccionesCadena
          pendiente={r.estatus === "pendiente"} autorizada={r.estatus === "autorizada"}
          onAprobar={async () => { await resolveTravelRequest(r.id, "autorizada", me.id); refresh(); }}
          onRechazar={async () => { await resolveTravelRequest(r.id, "rechazada", me.id); refresh(); }}
          onDescargar={() => descargar(() => generateViajePdf(r), `viaje-${r.folio}`)}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-medium">{esAdmin ? "Permisos y autorizaciones" : "Mis aprobaciones pendientes"}</h1>

      <section className="space-y-2">
        <h2 className="font-medium">Registros de entrada pendientes de autorización</h2>
        {pendingAttendance.length === 0 ? (
          <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">
            No hay registros manuales pendientes.
          </p>
        ) : (
          <DataTable columns={attendanceColumns} rows={pendingAttendance} rowKey={(r) => r.id} csvFilename="registros-pendientes" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Historial de entradas manuales resueltas</h2>
        <DataTable
          columns={resolvedAttendanceColumns} rows={resolvedAttendance} rowKey={(r) => r.id}
          csvFilename="historial-entradas-manuales" emptyMessage="No hay entradas manuales resueltas todavía."
        />
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Solicitudes de permisos</h2>
        <DataTable columns={requestColumns} rows={requests} rowKey={(r) => r.id} csvFilename="solicitudes-permisos" />
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Solicitudes de vacaciones</h2>
        {vacationRequests.length === 0 ? (
          <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">No hay solicitudes de vacaciones.</p>
        ) : (
          <DataTable columns={vacationColumns} rows={vacationRequests} rowKey={(r) => r.id} csvFilename="solicitudes-vacaciones" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Cancelaciones de vacaciones</h2>
        {cancelaciones.length === 0 ? (
          <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">No hay cancelaciones pendientes.</p>
        ) : (
          <DataTable columns={cancelacionColumns} rows={cancelaciones} rowKey={(r) => r.id} csvFilename="cancelaciones-vacaciones" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Solicitudes de horas extra</h2>
        {horasExtra.length === 0 ? (
          <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">No hay solicitudes de horas extra.</p>
        ) : (
          <DataTable columns={horasExtraColumns} rows={horasExtra} rowKey={(r) => r.id} csvFilename="solicitudes-horas-extra" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Solicitudes de reposición</h2>
        {reposiciones.length === 0 ? (
          <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">No hay solicitudes de reposición.</p>
        ) : (
          <DataTable columns={reposicionColumns} rows={reposiciones} rowKey={(r) => r.id} csvFilename="solicitudes-reposicion" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Solicitudes de home office</h2>
        {homeOffice.length === 0 ? (
          <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">No hay solicitudes de home office.</p>
        ) : (
          <DataTable columns={homeOfficeColumns} rows={homeOffice} rowKey={(r) => r.id} csvFilename="solicitudes-home-office" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Solicitudes de viaje</h2>
        {viajes.length === 0 ? (
          <p className="text-sm text-text-muted bg-surface rounded-lg shadow-card p-6">No hay solicitudes de viaje.</p>
        ) : (
          <DataTable columns={viajeColumns} rows={viajes} rowKey={(r) => r.id} csvFilename="solicitudes-viaje" />
        )}
      </section>
    </div>
  );
}
