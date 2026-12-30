export type RequestStatus = "pendiente" | "autorizada" | "rechazada";
export type PermisoTipo = "con_goce" | "sin_goce" | "incapacidad" | "entrada_tardia" | "salida_anticipada";
export type Role = "empleado" | "coordinador" | "rh_admin";

// Cada tipo de solicitud puede tener su propia cadena de aprobación por
// departamento (p. ej. permisos: Supervisor → Gerente; vacaciones: Gerente →
// Director) — nada fijo en código, se configura desde /admin/departamentos.
export type FlowType =
  | "permisos" | "vacaciones"
  | "horas_extra" | "reposicion" | "home_office" | "viaje" | "cancelacion_vacaciones";

export interface ApprovalChainStep {
  id: string;
  rol: string; // etiqueta libre: "Supervisor", "Gerente", "Director", etc.
  employeeId: string;
}

export interface Employee {
  id: string;
  claveNomina: string;
  relojId: string; // user_id en BioStar; distinto de la clave de nómina
  nombre: string;
  correo: string;
  fechaIngreso: string; // ISO date
  departmentId: string | null;
  area: string;
  puesto: string;
  turno: string;
  role: Role;
  activo: boolean;
  firmaUrl: string | null;
  mfaMethod: "ninguno" | "app" | "correo";
}

export interface ApprovalHistoryEntry {
  stepNumber: number;
  rol: string;
  approverId: string;
  approverNombre: string;
  approverPuesto: string;
  // Snapshot al momento de la decisión, no una lectura en vivo del perfil:
  // si el aprobador cambia su firma guardada después, los PDFs ya emitidos
  // de decisiones pasadas no deben cambiar solos.
  approverFirmaUrl: string | null;
  decision: "autorizada" | "rechazada";
  fecha: string; // ISO datetime
}

export interface ApprovalStep {
  stepNumber: number;
  totalSteps: number;
  status: RequestStatus;
  historial: ApprovalHistoryEntry[];
}

// Snapshot del solicitante al crear la solicitud, por el mismo motivo que
// ApprovalHistoryEntry.approverFirmaUrl: un PDF ya firmado no debe cambiar
// si el solicitante actualiza su firma guardada después.
export interface SolicitanteSnapshot {
  solicitanteNombre: string;
  solicitantePuesto: string;
  solicitanteFirmaUrl: string | null;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  fecha: string;
  horaEntrada: string | null;
  horaSalida: string | null;
  // El reloj checador físico es la fuente normal de la entrada. Un registro
  // "manual" (hecho desde esta app) no cuenta como válido hasta que lo
  // autoriza el primer paso de la cadena de "permisos": ver
  // data.ts#getFirstApprover.
  origenEntrada: "reloj" | "manual";
  estatusEntrada: "automatica" | "pendiente" | "autorizada" | "rechazada";
  // Capturados al marcar (ver lib/checador.ts) -- nunca bloquean el
  // registro, así que cualquiera puede venir null.
  ubicacionLat: number | null;
  ubicacionLng: number | null;
  fotoPath: string | null;
  ipAddress: string | null;
  // Si había una entrada manual y después llegó la checada del reloj, gana
  // el reloj; aquí queda lo que el empleado había capturado a mano (su
  // GPS/foto/IP siguen en las columnas de arriba).
  manualReemplazado: {
    horaEntrada: string | null;
    estatusEntrada: "pendiente" | "autorizada" | "rechazada";
    reemplazadoAt: string;
  } | null;
}

export interface MealBreak {
  id: string;
  employeeId: string;
  fecha: string;
  horaInicio: string | null;
  horaTermino: string | null;
}

export interface VacationPeriod {
  id: string;
  employeeId: string;
  anio: number;
  diasTotales: number;
  diasHabilitados: number;
  diasDisfrutados: number;
  fechaVence: string;
  estatus: "por_habilitar" | "habilitado" | "vencido";
}

export interface VacationRequest extends SolicitanteSnapshot {
  id: string;
  employeeId: string;
  fechaInicio: string;
  fechaFin: string;
  cantidadDias: number;
  estado: RequestStatus;
  seguimiento: ApprovalStep;
}

export interface VacationCancellation extends SolicitanteSnapshot {
  id: string;
  employeeId: string;
  vacationRequestId: string;
  cantidadDias: number;
  estado: RequestStatus;
  seguimiento: ApprovalStep;
}

export interface PermisoMotivo {
  id: string;
  tipo: PermisoTipo;
  motivo: string;
  requiereEvidencia: boolean;
}

export interface PermissionRequest extends SolicitanteSnapshot {
  id: string;
  employeeId: string;
  tipo: PermisoTipo;
  motivoId: string;
  fechaInicio: string;
  fechaFin: string;
  comentarios: string;
  evidenciaNombre: string | null;
  // Solo aplica a tipo "entrada_tardia": a qué hora se compromete a salir
  // para recuperar el tiempo llegado tarde.
  horaCompensacion: string | null;
  estatus: RequestStatus;
  seguimiento: ApprovalStep;
}

export interface OvertimeRequest extends SolicitanteSnapshot {
  id: string;
  requestedBy: string;
  origen: string;
  fechaSolicitud: string;
  estado: RequestStatus;
  empleados: { employeeId: string; nombre: string; horas: number; fecha: string }[];
  seguimiento: ApprovalStep;
}

export interface MakeupDayRequest extends SolicitanteSnapshot {
  id: string;
  employeeId: string;
  diaAReponer: string;
  diaReposicion: string;
  estatus: RequestStatus;
  seguimiento: ApprovalStep;
}

export interface HomeOfficeRequest extends SolicitanteSnapshot {
  id: string;
  employeeId: string;
  diaHomeOffice: string;
  estatus: RequestStatus;
  seguimiento: ApprovalStep;
}

export interface Department {
  id: string;
  nombre: string;
  // Cadena de aprobación por tipo de solicitud, configurada a mano desde
  // /admin/departamentos. Un aprobador no necesita ser miembro del propio
  // departamento (p. ej. un director que no cuenta en el headcount del
  // equipo que dirige).
  approvalChains: Record<FlowType, ApprovalChainStep[]>;
}

export interface TravelRequest extends SolicitanteSnapshot {
  id: string;
  folio: string;
  employeeId: string;
  nombreEmpleado: string;
  tipoSolicitud: string;
  periodoInicio: string;
  periodoFin: string;
  estatus: RequestStatus;
  seguimiento: ApprovalStep;
}
