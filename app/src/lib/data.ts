// Capa de datos real sobre Supabase. Los arreglos de módulo (employees,
// departments, vacationPeriods, attendance, mealBreaks, las 7 solicitudes,
// permisoMotivos) nacen vacíos y RequireAuth los reemplaza en sitio tras el
// login (loadRealDirectory/loadRealSelfServiceData/loadRealRequests) —
// ninguna página los lee antes de eso. El resto del archivo (lecturas
// síncronas sobre esos arreglos, cálculo de cadenas de aprobación) sigue
// igual que cuando era la capa falsa, solo que ahora los datos son reales.

import type {
  ApprovalChainStep, ApprovalHistoryEntry, ApprovalStep, AttendanceRecord, Department, Employee,
  FlowType, HomeOfficeRequest, MakeupDayRequest, MealBreak, OvertimeRequest, PermisoMotivo,
  PermisoTipo, PermissionRequest, RequestStatus, Role, SolicitanteSnapshot, TravelRequest,
  VacationCancellation, VacationPeriod, VacationRequest,
} from "./types";
import { supabase } from "./supabase";
import { toISO, today } from "./fecha";

export const ROLE_LABELS: Record<Role, string> = {
  empleado: "Empleado",
  coordinador: "Coordinador",
  rh_admin: "RH / Administrador",
};

// ── estado real (reemplazado por los loadReal* tras el login) ──────────

let employees: Employee[] = [];

// Todo flujo sin cadena configurada cae al fallback de RH de un solo paso
// (ver getApprovalChain) — por eso es seguro nacer con estas 5 llaves vacías.
function emptyApprovalChains(): Record<FlowType, ApprovalChainStep[]> {
  return {
    permisos: [], vacaciones: [], horas_extra: [], reposicion: [],
    home_office: [], viaje: [], cancelacion_vacaciones: [],
  };
}

let departments: Department[] = [];
let diasFestivos: { fecha: string; nombre: string }[] = [];
let vacationPeriods: VacationPeriod[] = [];
let attendance: AttendanceRecord[] = [];
let mealBreaks: MealBreak[] = [];

let vacationRequests: VacationRequest[] = [];
let vacationCancellations: VacationCancellation[] = [];
let permisoMotivos: PermisoMotivo[] = [];

interface EmployeeRow {
  id: string; clave_nomina: string; reloj_id: string; nombre: string; correo: string; fecha_ingreso: string;
  department_id: string | null; area: string; puesto: string; turno: string; role: Role;
  activo: boolean; firma_url: string | null; mfa_method: "ninguno" | "app" | "correo";
}

function mapEmployeeRow(row: EmployeeRow): Employee {
  return {
    id: row.id, claveNomina: row.clave_nomina, relojId: row.reloj_id ?? "", nombre: row.nombre, correo: row.correo,
    fechaIngreso: row.fecha_ingreso, departmentId: row.department_id, area: row.area,
    puesto: row.puesto, turno: row.turno, role: row.role, activo: row.activo,
    firmaUrl: row.firma_url, mfaMethod: row.mfa_method,
  };
}

interface DepartmentRow { id: string; nombre: string }
interface ApprovalChainStepRow {
  id: string; department_id: string; flow: FlowType; step_order: number; rol: string; employee_id: string;
}

function buildDepartments(deptRows: DepartmentRow[], stepRows: ApprovalChainStepRow[]): Department[] {
  return deptRows.map((d) => {
    const approvalChains = emptyApprovalChains();
    stepRows
      .filter((s) => s.department_id === d.id)
      .sort((a, b) => a.step_order - b.step_order)
      .forEach((s) => { approvalChains[s.flow].push({ id: s.id, rol: s.rol, employeeId: s.employee_id }); });
    return { id: d.id, nombre: d.nombre, approvalChains };
  });
}

let oldestRhAdminId: string | null = null;

// Llamado una vez por sesión (ver RequireAuth) tras el login real: trae
// empleados/departamentos/cadenas de verdad y reemplaza el seed en memoria.
export async function loadRealDirectory(): Promise<void> {
  const [empRes, deptRes, stepRes, festRes] = await Promise.all([
    supabase.from("employees").select("*").order("nombre"),
    supabase.from("departments").select("*").order("nombre"),
    supabase.from("approval_chain_steps").select("*"),
    supabase.from("dias_festivos").select("fecha, nombre").eq("activo", true),
  ]);
  if (empRes.error) throw empRes.error;
  if (deptRes.error) throw deptRes.error;
  if (stepRes.error) throw stepRes.error;
  if (festRes.error) throw festRes.error;
  diasFestivos = festRes.data;
  employees = (empRes.data as EmployeeRow[]).map(mapEmployeeRow);
  // Mismo criterio que hr_effective_chain en el servidor: el rh_admin más antiguo.
  oldestRhAdminId = (empRes.data as (EmployeeRow & { created_at: string })[])
    .filter((r) => r.role === "rh_admin")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.id ?? null;
  departments = buildDepartments(deptRes.data as DepartmentRow[], stepRes.data as ApprovalChainStepRow[]);
}

interface VacationPeriodRow {
  id: string; employee_id: string; anio: number; dias_totales: number;
  dias_habilitados: number; dias_disfrutados: number; fecha_vence: string;
  estatus: "por_habilitar" | "habilitado" | "vencido";
}
function mapVacationPeriodRow(row: VacationPeriodRow): VacationPeriod {
  return {
    id: row.id, employeeId: row.employee_id, anio: row.anio, diasTotales: row.dias_totales,
    diasHabilitados: row.dias_habilitados, diasDisfrutados: row.dias_disfrutados,
    fechaVence: row.fecha_vence, estatus: row.estatus,
  };
}

interface AttendanceRow {
  id: string; employee_id: string; fecha: string; hora_entrada: string | null;
  hora_salida: string | null; origen_entrada: "reloj" | "manual";
  estatus_entrada: "automatica" | "pendiente" | "autorizada" | "rechazada";
  ubicacion_lat: number | null; ubicacion_lng: number | null;
  foto_path: string | null; ip_address: string | null;
  manual_reemplazado: {
    hora_entrada: string | null; estatus_entrada: "pendiente" | "autorizada" | "rechazada"; reemplazado_at: string;
  } | null;
}
// Postgres `time` vuelve como "HH:MM:SS" -- se recorta a "HH:MM" para que
// las comparaciones de string existentes (esEntradaTardia) sigan sirviendo.
function mapAttendanceRow(row: AttendanceRow): AttendanceRecord {
  return {
    id: row.id, employeeId: row.employee_id, fecha: row.fecha,
    horaEntrada: row.hora_entrada?.slice(0, 5) ?? null, horaSalida: row.hora_salida?.slice(0, 5) ?? null,
    origenEntrada: row.origen_entrada, estatusEntrada: row.estatus_entrada,
    ubicacionLat: row.ubicacion_lat, ubicacionLng: row.ubicacion_lng,
    fotoPath: row.foto_path, ipAddress: row.ip_address,
    manualReemplazado: row.manual_reemplazado
      ? {
          horaEntrada: row.manual_reemplazado.hora_entrada,
          estatusEntrada: row.manual_reemplazado.estatus_entrada,
          reemplazadoAt: row.manual_reemplazado.reemplazado_at,
        }
      : null,
  };
}

interface MealBreakRow { id: string; employee_id: string; fecha: string; hora_inicio: string | null; hora_termino: string | null }
function mapMealBreakRow(row: MealBreakRow): MealBreak {
  return {
    id: row.id, employeeId: row.employee_id, fecha: row.fecha,
    horaInicio: row.hora_inicio?.slice(0, 5) ?? null, horaTermino: row.hora_termino?.slice(0, 5) ?? null,
  };
}

// Llamado junto con loadRealDirectory, una vez por sesión: RLS ya filtra
// qué filas puede ver cada quien (las propias, o todas si es rh_admin o
// aprobador de permisos pendiente), así que basta con traer todo y dejar
// que los filtros de siempre (por employeeId) sigan operando en memoria.
export async function loadRealSelfServiceData(): Promise<void> {
  const [vpRes, attRes, mealRes] = await Promise.all([
    supabase.from("vacation_periods").select("*"),
    supabase.from("attendance_records").select("*"),
    supabase.from("meal_breaks").select("*"),
  ]);
  if (vpRes.error) throw vpRes.error;
  if (attRes.error) throw attRes.error;
  if (mealRes.error) throw mealRes.error;
  vacationPeriods = (vpRes.data as VacationPeriodRow[]).map(mapVacationPeriodRow);
  attendance = (attRes.data as AttendanceRow[]).map(mapAttendanceRow);
  mealBreaks = (mealRes.data as MealBreakRow[]).map(mapMealBreakRow);
}

// ── las 7 solicitudes (Supabase) ─────────────────────────────────────────
// Mismo patrón de arriba: `seguimiento_step_number/_total_steps/_status` +
// `historial` son idénticos en las 7 tablas, de ahí los dos helpers
// compartidos. `historial` ya es jsonb con las mismas llaves camelCase de
// ApprovalHistoryEntry (lo arma así hr_compute_decision), por eso no hace
// falta mapearlo campo por campo.
interface SeguimientoRow {
  seguimiento_step_number: number; seguimiento_total_steps: number;
  seguimiento_status: RequestStatus; historial: ApprovalHistoryEntry[];
}
function mapSeguimiento(row: SeguimientoRow): ApprovalStep {
  return {
    stepNumber: row.seguimiento_step_number, totalSteps: row.seguimiento_total_steps,
    status: row.seguimiento_status, historial: row.historial,
  };
}
interface SolicitanteRow { solicitante_nombre: string; solicitante_puesto: string; solicitante_firma_url: string | null }
function mapSolicitante(row: SolicitanteRow): SolicitanteSnapshot {
  return {
    solicitanteNombre: row.solicitante_nombre, solicitantePuesto: row.solicitante_puesto,
    solicitanteFirmaUrl: row.solicitante_firma_url,
  };
}

interface PermissionRequestRow extends SeguimientoRow, SolicitanteRow {
  id: string; employee_id: string; tipo: PermisoTipo; motivo_id: string;
  fecha_inicio: string; fecha_fin: string; comentarios: string;
  evidencia_url: string | null; hora_compensacion: string | null; estatus: RequestStatus;
}
function mapPermissionRequestRow(row: PermissionRequestRow): PermissionRequest {
  return {
    id: row.id, employeeId: row.employee_id, tipo: row.tipo, motivoId: row.motivo_id,
    fechaInicio: row.fecha_inicio, fechaFin: row.fecha_fin, comentarios: row.comentarios,
    evidenciaNombre: row.evidencia_url, horaCompensacion: row.hora_compensacion?.slice(0, 5) ?? null,
    estatus: row.estatus, ...mapSolicitante(row), seguimiento: mapSeguimiento(row),
  };
}

interface VacationRequestRow extends SeguimientoRow, SolicitanteRow {
  id: string; employee_id: string; fecha_inicio: string; fecha_fin: string;
  cantidad_dias: number; estado: RequestStatus;
}
function mapVacationRequestRow(row: VacationRequestRow): VacationRequest {
  return {
    id: row.id, employeeId: row.employee_id, fechaInicio: row.fecha_inicio, fechaFin: row.fecha_fin,
    cantidadDias: row.cantidad_dias, estado: row.estado, ...mapSolicitante(row), seguimiento: mapSeguimiento(row),
  };
}

interface VacationCancellationRow extends SeguimientoRow, SolicitanteRow {
  id: string; employee_id: string; vacation_request_id: string; cantidad_dias: number; estado: RequestStatus;
}
function mapVacationCancellationRow(row: VacationCancellationRow): VacationCancellation {
  return {
    id: row.id, employeeId: row.employee_id, vacationRequestId: row.vacation_request_id,
    cantidadDias: row.cantidad_dias, estado: row.estado, ...mapSolicitante(row), seguimiento: mapSeguimiento(row),
  };
}

interface OvertimeRequestRow extends SeguimientoRow, SolicitanteRow {
  id: string; requested_by: string; origen: string; fecha_solicitud: string; estado: RequestStatus;
}
interface OvertimeRequestEmployeeRow {
  id: string; overtime_request_id: string; employee_id: string; nombre: string; horas: number; fecha: string;
}
function mapOvertimeRequestRow(row: OvertimeRequestRow, empleadosRows: OvertimeRequestEmployeeRow[]): OvertimeRequest {
  return {
    id: row.id, requestedBy: row.requested_by, origen: row.origen, fechaSolicitud: row.fecha_solicitud,
    estado: row.estado, ...mapSolicitante(row), seguimiento: mapSeguimiento(row),
    empleados: empleadosRows
      .filter((e) => e.overtime_request_id === row.id)
      .map((e) => ({ employeeId: e.employee_id, nombre: e.nombre, horas: e.horas, fecha: e.fecha })),
  };
}

interface MakeupDayRequestRow extends SeguimientoRow, SolicitanteRow {
  id: string; employee_id: string; dia_a_reponer: string; dia_reposicion: string; estatus: RequestStatus;
}
function mapMakeupDayRequestRow(row: MakeupDayRequestRow): MakeupDayRequest {
  return {
    id: row.id, employeeId: row.employee_id, diaAReponer: row.dia_a_reponer, diaReposicion: row.dia_reposicion,
    estatus: row.estatus, ...mapSolicitante(row), seguimiento: mapSeguimiento(row),
  };
}

interface HomeOfficeRequestRow extends SeguimientoRow, SolicitanteRow {
  id: string; employee_id: string; dia_home_office: string; estatus: RequestStatus;
}
function mapHomeOfficeRequestRow(row: HomeOfficeRequestRow): HomeOfficeRequest {
  return {
    id: row.id, employeeId: row.employee_id, diaHomeOffice: row.dia_home_office,
    estatus: row.estatus, ...mapSolicitante(row), seguimiento: mapSeguimiento(row),
  };
}

interface TravelRequestRow extends SeguimientoRow, SolicitanteRow {
  id: string; folio: string; employee_id: string; nombre_empleado: string; tipo_solicitud: string;
  periodo_inicio: string; periodo_fin: string; estatus: RequestStatus;
}
function mapTravelRequestRow(row: TravelRequestRow): TravelRequest {
  return {
    id: row.id, folio: row.folio, employeeId: row.employee_id, nombreEmpleado: row.nombre_empleado,
    tipoSolicitud: row.tipo_solicitud, periodoInicio: row.periodo_inicio, periodoFin: row.periodo_fin,
    estatus: row.estatus, ...mapSolicitante(row), seguimiento: mapSeguimiento(row),
  };
}

interface PermisoMotivoRow { id: string; tipo: PermisoTipo; motivo: string; requiere_evidencia: boolean }
function mapPermisoMotivoRow(row: PermisoMotivoRow): PermisoMotivo {
  return { id: row.id, tipo: row.tipo, motivo: row.motivo, requiereEvidencia: row.requiere_evidencia };
}

// Llamado junto con loadRealDirectory/loadRealSelfServiceData desde
// RequireAuth: trae las 7 solicitudes (RLS ya filtra qué filas ve cada
// quien) y el catálogo de motivos, y reemplaza en sitio el seed falso.
export async function loadRealRequests(): Promise<void> {
  const [permRes, vacRes, vacCancelRes, otRes, otEmpRes, makeupRes, hoRes, travelRes, motivoRes] = await Promise.all([
    supabase.from("permission_requests").select("*"),
    supabase.from("vacation_requests").select("*"),
    supabase.from("vacation_cancellations").select("*"),
    supabase.from("overtime_requests").select("*"),
    supabase.from("overtime_request_employees").select("*"),
    supabase.from("makeup_day_requests").select("*"),
    supabase.from("home_office_requests").select("*"),
    supabase.from("travel_requests").select("*"),
    supabase.from("permiso_motivos").select("*"),
  ]);
  for (const res of [permRes, vacRes, vacCancelRes, otRes, otEmpRes, makeupRes, hoRes, travelRes, motivoRes]) {
    if (res.error) throw res.error;
  }
  permissionRequests = (permRes.data as PermissionRequestRow[]).map(mapPermissionRequestRow);
  vacationRequests = (vacRes.data as VacationRequestRow[]).map(mapVacationRequestRow);
  vacationCancellations = (vacCancelRes.data as VacationCancellationRow[]).map(mapVacationCancellationRow);
  const otEmpRows = otEmpRes.data as OvertimeRequestEmployeeRow[];
  overtimeRequests = (otRes.data as OvertimeRequestRow[]).map((row) => mapOvertimeRequestRow(row, otEmpRows));
  makeupDayRequests = (makeupRes.data as MakeupDayRequestRow[]).map(mapMakeupDayRequestRow);
  homeOfficeRequests = (hoRes.data as HomeOfficeRequestRow[]).map(mapHomeOfficeRequestRow);
  travelRequests = (travelRes.data as TravelRequestRow[]).map(mapTravelRequestRow);
  permisoMotivos = (motivoRes.data as PermisoMotivoRow[]).map(mapPermisoMotivoRow);
}

// Turno GENERAL: lunes a viernes 08:30–17:30, con 10 min de tolerancia en
// la entrada.
// shortcut: tolerancia fija para todos; en el sistema real vendría del
// turno de cada empleado (campo Employee.turno, hoy solo "GENERAL").
export const HORA_ENTRADA_ESPERADA = "08:30";
export const HORA_ENTRADA_LIMITE = "08:40";
export const HORA_SALIDA_ESPERADA = "17:30";
// A qué hora hay que salir para cubrir la misma jornada (08:30–17:30 = 9 h,
// comida incluida igual que en un día normal) llegando a horaEntrada.
export function salidaParaCumplirJornada(horaEntrada: string): string {
  const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const jornada = mins(HORA_SALIDA_ESPERADA) - mins(HORA_ENTRADA_ESPERADA);
  const total = Math.min(mins(horaEntrada) + jornada, 23 * 60 + 59); // no pasar de medianoche
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
export function esEntradaTardia(horaEntrada: string): boolean {
  return horaEntrada > HORA_ENTRADA_LIMITE;
}
export function esSalidaAnticipada(horaSalida: string): boolean {
  return horaSalida !== "" && horaSalida < HORA_SALIDA_ESPERADA;
}
// Horas trabajadas = salida - entrada, restando la comida si se registró
// ese día. Funciona igual sin importar el origen (reloj o remoto).
export function horasTrabajadas(att: AttendanceRecord | null | undefined, meal?: MealBreak | null): number | null {
  if (!att?.horaEntrada || !att.horaSalida) return null;
  const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  let total = mins(att.horaSalida) - mins(att.horaEntrada);
  if (meal?.horaInicio && meal?.horaTermino) total -= mins(meal.horaTermino) - mins(meal.horaInicio);
  return Math.max(0, total) / 60;
}
// Duración de la jornada de entrada a salida (comida incluida): 9 h. Mismo
// criterio que salidaParaCumplirJornada; las horas extra son lo que pase de aquí.
export const HORAS_JORNADA = horasTrabajadas(
  { horaEntrada: HORA_ENTRADA_ESPERADA, horaSalida: HORA_SALIDA_ESPERADA } as AttendanceRecord,
)!;
if (import.meta.env.DEV) {
  console.assert(HORAS_JORNADA === 9, "08:30–17:30 debería dar 9h de jornada");
  console.assert(salidaParaCumplirJornada("09:39:00") === "18:39", "llegando 09:39 debería salir a las 18:39");
  console.assert(salidaParaCumplirJornada("08:30") === "17:30", "llegando a tiempo debería salir a las 17:30");
  console.assert(salidaParaCumplirJornada("16:00") === "23:59", "no debería pasar de medianoche");
  console.assert(esSalidaAnticipada("16:00") === true, "16:00 debería ser salida anticipada");
  console.assert(esSalidaAnticipada("17:30") === false, "17:30 no debería ser salida anticipada");
  console.assert(esSalidaAnticipada("") === false, "sin salida registrada no debería marcarse");
  console.assert(horasTrabajadas({ horaEntrada: "08:30", horaSalida: "17:30" } as AttendanceRecord) === 9, "jornada completa sin comida debería dar 9h");
  console.assert(horasTrabajadas({ horaEntrada: "08:30", horaSalida: "17:30" } as AttendanceRecord, { horaInicio: "14:00", horaTermino: "15:00" } as MealBreak) === 8, "con 1h de comida debería dar 8h");
  console.assert(horasTrabajadas({ horaEntrada: "08:30", horaSalida: null } as AttendanceRecord) === null, "sin salida aún debería dar null");
}

let permissionRequests: PermissionRequest[] = [];

let overtimeRequests: OvertimeRequest[] = [];
let makeupDayRequests: MakeupDayRequest[] = [];
let homeOfficeRequests: HomeOfficeRequest[] = [];
let travelRequests: TravelRequest[] = [];

// ── identidad real ───────────────────────────────────────────────────
// RequireAuth fija esto al id del empleado autenticado apenas terminan
// login + loadRealDirectory, antes de montar cualquier página -- por eso
// getEmployeeById siempre lo encuentra en la práctica.
let currentEmployeeId = "";

export function getCurrentEmployee(): Employee {
  return getEmployeeById(currentEmployeeId)!;
}

export function setCurrentEmployeeId(id: string): { ok: true } | { ok: false; reason: string } {
  const emp = getEmployeeById(id);
  if (!emp) return { ok: false, reason: "Empleado no encontrado." };
  if (!emp.activo) return { ok: false, reason: "Ese empleado está dado de baja." };
  currentEmployeeId = id;
  return { ok: true };
}

// "Mi equipo" real: compañeros activos de mi mismo departamento, sin
// contarme a mí. Antes devolvía siempre el mismo arreglo fijo del seed,
// sin importar quién tuviera la sesión ni si seguían activos.
export function getTeam(): Employee[] {
  const me = getCurrentEmployee();
  return employees.filter((e) => e.activo && e.id !== me.id && e.departmentId === me.departmentId);
}

export interface TeamAbsence {
  employeeId: string;
  nombre: string;
  tipo: string;
  fechaInicio: string;
  fechaFin: string;
}

// Ausencias ya autorizadas del mismo departamento del usuario actual (vía
// RPC server-side: la RLS normal no deja ver solicitudes de un compañero).
export async function listTeamAbsences(from?: string, to?: string): Promise<TeamAbsence[]> {
  const { data, error } = await supabase.rpc("hr_team_absences", { p_from: from, p_to: to });
  if (error) throw error;
  return (data as { employee_id: string; nombre: string; tipo: string; fecha_inicio: string; fecha_fin: string }[]).map(
    (r) => ({ employeeId: r.employee_id, nombre: r.nombre, tipo: r.tipo, fechaInicio: r.fecha_inicio, fechaFin: r.fecha_fin }),
  );
}

export function listAllEmployees(): Employee[] {
  return employees;
}

export function listDiasFestivos(): { fecha: string; nombre: string }[] {
  return diasFestivos;
}

export function listAllAttendance(): AttendanceRecord[] {
  return attendance;
}

export function listAllMealBreaks(): MealBreak[] {
  return mealBreaks;
}

// Para el selector de sesión (Layout.tsx): no tiene sentido "ser" alguien
// dado de baja.
export function listActiveEmployees(): Employee[] {
  return employees.filter((e) => e.activo);
}

export function getEmployeeById(employeeId: string): Employee | undefined {
  return employees.find((e) => e.id === employeeId);
}

export function listDepartments(): Department[] {
  return departments;
}

// Cadena de aprobación de un departamento para un tipo de solicitud, en el
// orden en que se configuró desde /admin/departamentos. Nada fijo: la
// cantidad de pasos y quién aprueba cada uno los decide el admin a mano,
// por departamento y por tipo de flujo (puede ser Supervisor+Gerente para
// permisos y Gerente+Director para vacaciones, cada quien distinto).
export function getApprovalChain(departmentId: string | null, flow: FlowType): ApprovalChainStep[] {
  const dept = departmentId ? departments.find((d) => d.id === departmentId) : undefined;
  const chain = dept?.approvalChains[flow];
  if (chain && chain.length > 0) return chain;
  // shortcut: departamento sin cadena configurada para este flujo — RH
  // aprueba en un solo paso en lo que el admin configura una cadena real.
  const rhAdminId = oldestRhAdminId ?? employees.find((e) => e.role === "rh_admin")?.id ?? "";
  return [{ id: "fallback-rh", rol: "RH", employeeId: rhAdminId }];
}

// La cadena configurada, menos los pasos donde el aprobador sería el propio
// solicitante (nadie aprueba su propia solicitud). Si eso deja la cadena
// vacía (p. ej. un departamento de una sola persona), se usa la cadena tal
// cual: no hay nadie más a quién pedirle, así que se permite como último
// recurso en vez de dejar la solicitud sin nadie que la resuelva.
function effectiveChain(employeeId: string, flow: FlowType): ApprovalChainStep[] {
  const emp = getEmployeeById(employeeId);
  const chain = getApprovalChain(emp?.departmentId ?? null, flow);
  const sinUnoMismo = chain.filter((s) => s.employeeId !== employeeId);
  return sinUnoMismo.length > 0 ? sinUnoMismo : chain;
}

// A quién le toca aprobar primero — usado en los mensajes de "se envió a
// tu..." al registrar entrada manual o enviar una solicitud.
export function getFirstApprover(employeeId: string, flow: FlowType): Employee | null {
  const chain = effectiveChain(employeeId, flow);
  return getEmployeeById(chain[0].employeeId) ?? null;
}

function getPendingApprover(
  employeeId: string, flow: FlowType, estatus: RequestStatus, seguimiento: ApprovalStep,
): Employee | null {
  if (estatus !== "pendiente") return null;
  const step = effectiveChain(employeeId, flow)[seguimiento.stepNumber];
  return step ? getEmployeeById(step.employeeId) ?? null : null;
}

export function getPendingApproverForPermission(req: PermissionRequest): Employee | null {
  return getPendingApprover(req.employeeId, "permisos", req.estatus, req.seguimiento);
}

export function getPendingApproverForVacation(req: VacationRequest): Employee | null {
  return getPendingApprover(req.employeeId, "vacaciones", req.estado, req.seguimiento);
}

export function getPendingApproverForVacationCancellation(req: VacationCancellation): Employee | null {
  return getPendingApprover(req.employeeId, "cancelacion_vacaciones", req.estado, req.seguimiento);
}

export function getPendingApproverForOvertime(req: OvertimeRequest): Employee | null {
  return getPendingApprover(req.requestedBy, "horas_extra", req.estado, req.seguimiento);
}

export function getPendingApproverForMakeupDay(req: MakeupDayRequest): Employee | null {
  return getPendingApprover(req.employeeId, "reposicion", req.estatus, req.seguimiento);
}

export function getPendingApproverForHomeOffice(req: HomeOfficeRequest): Employee | null {
  return getPendingApprover(req.employeeId, "home_office", req.estatus, req.seguimiento);
}

export function getPendingApproverForTravel(req: TravelRequest): Employee | null {
  return getPendingApprover(req.employeeId, "viaje", req.estatus, req.seguimiento);
}

// Un período vencido (fecha_vence ya pasó) deja de contar para el saldo
// disponible, aunque nadie haya actualizado su estatus a mano.
export function esPeriodoVigente(p: VacationPeriod): boolean {
  return p.estatus === "habilitado" && p.fechaVence >= today();
}

export function getVacationBalance(employeeId: string) {
  const periods = vacationPeriods.filter((p) => p.employeeId === employeeId);
  const totals = periods.filter(esPeriodoVigente).reduce(
    (acc, p) => ({
      total: acc.total + p.diasTotales,
      habilitados: acc.habilitados + p.diasHabilitados,
      disfrutados: acc.disfrutados + p.diasDisfrutados,
    }),
    { total: 0, habilitados: 0, disfrutados: 0 },
  );
  return { ...totals, saldo: totals.habilitados - totals.disfrutados, periods };
}

export function getTodayAttendance(employeeId: string): AttendanceRecord | null {
  return attendance.find((a) => a.employeeId === employeeId && a.fecha === today()) ?? null;
}

export function getTodayMealBreak(employeeId: string): MealBreak | null {
  return mealBreaks.find((m) => m.employeeId === employeeId && m.fecha === today()) ?? null;
}

export function listMyPermissionRequests(employeeId: string): PermissionRequest[] {
  return permissionRequests.filter((r) => r.employeeId === employeeId);
}

export function findTodayPermissionRequestByTipo(employeeId: string, tipo: PermisoTipo): PermissionRequest | null {
  return permissionRequests.find(
    (r) => r.employeeId === employeeId && r.tipo === tipo && r.fechaInicio === today(),
  ) ?? null;
}
export function findTodayLateArrivalRequest(employeeId: string): PermissionRequest | null {
  return findTodayPermissionRequestByTipo(employeeId, "entrada_tardia");
}

export function listMyVacationRequests(employeeId: string): VacationRequest[] {
  return vacationRequests.filter((r) => r.employeeId === employeeId);
}

export function listMyVacationCancellations(employeeId: string): VacationCancellation[] {
  return vacationCancellations.filter((c) => c.employeeId === employeeId);
}

export function listMyOvertimeRequests(employeeId: string): OvertimeRequest[] {
  return overtimeRequests.filter((r) => r.requestedBy === employeeId);
}

export function listMyMakeupDayRequests(employeeId: string): MakeupDayRequest[] {
  return makeupDayRequests.filter((r) => r.employeeId === employeeId);
}

export function listMyHomeOfficeRequests(employeeId: string): HomeOfficeRequest[] {
  return homeOfficeRequests.filter((r) => r.employeeId === employeeId);
}

export function listMyTravelRequests(employeeId: string): TravelRequest[] {
  return travelRequests.filter((r) => r.employeeId === employeeId);
}

export function listMotivosByTipo(tipo: PermisoTipo): PermisoMotivo[] {
  return permisoMotivos.filter((m) => m.tipo === tipo);
}

export function getMotivo(id: string): PermisoMotivo | undefined {
  return permisoMotivos.find((m) => m.id === id);
}

export function listAllPermissionRequests(): PermissionRequest[] {
  return permissionRequests;
}

export function listPendingManualAttendance(): AttendanceRecord[] {
  return attendance.filter((a) => a.origenEntrada === "manual" && a.estatusEntrada === "pendiente");
}

export function listAllVacationRequests(): VacationRequest[] {
  return vacationRequests;
}

export function listAllVacationCancellations(): VacationCancellation[] {
  return vacationCancellations;
}

export function listAllOvertimeRequests(): OvertimeRequest[] {
  return overtimeRequests;
}

export function listAllMakeupDayRequests(): MakeupDayRequest[] {
  return makeupDayRequests;
}

export function listAllHomeOfficeRequests(): HomeOfficeRequest[] {
  return homeOfficeRequests;
}

export function listAllTravelRequests(): TravelRequest[] {
  return travelRequests;
}

// Cuántas solicitudes pendientes le tocan resolver al usuario actual, a
// través de los 7 flujos con cadena de aprobación + asistencia manual —
// mismo criterio "pendiente + (admin o aprobador configurado)" que ya
// filtra cada tabla de AdminPermisos.tsx, solo que aquí se cuenta en vez
// de listarse (para el indicador del header).
export function contarMisAprobacionesPendientes(): number {
  const me = getCurrentEmployee();
  const esAdmin = me.role === "rh_admin";
  const mios = (aprobadorId?: string | null) => esAdmin || aprobadorId === me.id;
  return (
    listPendingManualAttendance().filter((r) => mios(getFirstApprover(r.employeeId, "permisos")?.id)).length +
    listAllPermissionRequests().filter((r) => r.estatus === "pendiente" && mios(getPendingApproverForPermission(r)?.id)).length +
    listAllVacationRequests().filter((r) => r.estado === "pendiente" && mios(getPendingApproverForVacation(r)?.id)).length +
    listAllVacationCancellations().filter((r) => r.estado === "pendiente" && mios(getPendingApproverForVacationCancellation(r)?.id)).length +
    listAllOvertimeRequests().filter((r) => r.estado === "pendiente" && mios(getPendingApproverForOvertime(r)?.id)).length +
    listAllMakeupDayRequests().filter((r) => r.estatus === "pendiente" && mios(getPendingApproverForMakeupDay(r)?.id)).length +
    listAllHomeOfficeRequests().filter((r) => r.estatus === "pendiente" && mios(getPendingApproverForHomeOffice(r)?.id)).length +
    listAllTravelRequests().filter((r) => r.estatus === "pendiente" && mios(getPendingApproverForTravel(r)?.id)).length
  );
}

// Períodos vigentes (no vencidos) de un empleado que vencen en los
// próximos 30 días — para avisarle antes de que pierda esos días.
export function contarVacacionesPorVencer(employeeId: string): number {
  const limite = new Date();
  limite.setDate(limite.getDate() + 30);
  const limiteISO = toISO(limite);
  return vacationPeriods.filter((p) => p.employeeId === employeeId && esPeriodoVigente(p) && p.fechaVence <= limiteISO).length;
}

// ── writes ────────────────────────────────────────────────────────────

// Datos opcionales del checador (GPS/foto) que Inicio.tsx intenta capturar
// antes de llamar a estas dos funciones -- nunca bloquean el registro si
// el permiso del navegador se niega o la captura falla (quedan null).
export interface ChecadorCaptura {
  lat?: number;
  lng?: number;
  fotoPath?: string;
}

// El reloj checador físico es quien registra la entrada normalmente. Esta
// función solo cubre el caso en que el empleado no marcó ahí: crea un
// registro manual que queda "pendiente" hasta que su supervisor lo autorice
// (esa pantalla de autorización es del módulo Admin/RH, fuera de alcance).
// El insert real lo hace la Edge Function "record-attendance" (no un
// insert directo del cliente): es la única forma de capturar también la
// IP real de quien marca, que el navegador no puede leer de sí mismo.
export async function requestManualCheckIn(employeeId: string, captura?: ChecadorCaptura): Promise<AttendanceRecord> {
  const existing = getTodayAttendance(employeeId);
  if (existing) return existing;
  const horaEntrada = new Date().toTimeString().slice(0, 5);
  const { data, error } = await supabase.functions.invoke("record-attendance", {
    body: { action: "checkin", horaEntrada, ...captura },
  });
  if (error) throw error;
  const rec = mapAttendanceRow(data as AttendanceRow);
  attendance.push(rec);
  return rec;
}

export async function checkOut(employeeId: string, captura?: ChecadorCaptura): Promise<AttendanceRecord | null> {
  const existing = getTodayAttendance(employeeId);
  if (!existing || existing.horaSalida) return existing;
  const horaSalida = new Date().toTimeString().slice(0, 5);
  const { data, error } = await supabase.functions.invoke("record-attendance", {
    body: { action: "checkout", horaSalida, ...captura },
  });
  if (error) throw error;
  const rec = mapAttendanceRow(data as AttendanceRow);
  const i = attendance.findIndex((a) => a.id === rec.id);
  if (i !== -1) attendance[i] = rec;
  return rec;
}

export async function startMeal(employeeId: string): Promise<MealBreak> {
  const existing = getTodayMealBreak(employeeId);
  if (existing) return existing;
  const horaInicio = new Date().toTimeString().slice(0, 5);
  const { data, error } = await supabase.from("meal_breaks").insert({
    employee_id: employeeId, fecha: today(), hora_inicio: horaInicio,
  }).select("*").single();
  if (error) throw error;
  const rec = mapMealBreakRow(data as MealBreakRow);
  mealBreaks.push(rec);
  return rec;
}

export async function endMeal(employeeId: string): Promise<MealBreak | null> {
  const rec = getTodayMealBreak(employeeId);
  if (!rec || rec.horaTermino) return rec;
  const horaTermino = new Date().toTimeString().slice(0, 5);
  const { error } = await supabase.from("meal_breaks").update({ hora_termino: horaTermino }).eq("id", rec.id);
  if (error) throw error;
  rec.horaTermino = horaTermino;
  // Mismo motivo que checkOut: nueva referencia para que setState re-renderice.
  return { ...rec };
}

function snapshotSolicitante(employeeId: string): SolicitanteSnapshot {
  const emp = getEmployeeById(employeeId);
  return {
    solicitanteNombre: emp?.nombre ?? "—",
    solicitantePuesto: emp?.puesto ?? "—",
    solicitanteFirmaUrl: emp?.firmaUrl ?? null,
  };
}

function initSeguimiento(employeeId: string, flow: FlowType): ApprovalStep {
  return { stepNumber: 0, totalSteps: effectiveChain(employeeId, flow).length, status: "pendiente", historial: [] };
}

export interface CreatePermissionInput {
  employeeId: string;
  tipo: PermisoTipo;
  motivoId: string;
  fechaInicio: string;
  fechaFin: string;
  comentarios: string;
  evidenciaNombre: string | null;
  horaCompensacion: string | null;
}

export async function createPermissionRequest(input: CreatePermissionInput): Promise<PermissionRequest> {
  const snapshot = snapshotSolicitante(input.employeeId);
  const seguimiento = initSeguimiento(input.employeeId, "permisos");
  const { data, error } = await supabase.from("permission_requests").insert({
    employee_id: input.employeeId, tipo: input.tipo, motivo_id: input.motivoId,
    fecha_inicio: input.fechaInicio, fecha_fin: input.fechaFin, comentarios: input.comentarios,
    evidencia_url: input.evidenciaNombre, hora_compensacion: input.horaCompensacion,
    solicitante_nombre: snapshot.solicitanteNombre, solicitante_puesto: snapshot.solicitantePuesto,
    solicitante_firma_url: snapshot.solicitanteFirmaUrl, seguimiento_total_steps: seguimiento.totalSteps,
  }).select("*").single();
  if (error) throw error;
  const req = mapPermissionRequestRow(data as PermissionRequestRow);
  permissionRequests.push(req);
  return req;
}

export async function createVacationRequest(input: {
  employeeId: string; fechaInicio: string; fechaFin: string; cantidadDias: number;
}): Promise<VacationRequest> {
  const snapshot = snapshotSolicitante(input.employeeId);
  const seguimiento = initSeguimiento(input.employeeId, "vacaciones");
  const { data, error } = await supabase.from("vacation_requests").insert({
    employee_id: input.employeeId, fecha_inicio: input.fechaInicio, fecha_fin: input.fechaFin,
    cantidad_dias: input.cantidadDias, solicitante_nombre: snapshot.solicitanteNombre,
    solicitante_puesto: snapshot.solicitantePuesto, solicitante_firma_url: snapshot.solicitanteFirmaUrl,
    seguimiento_total_steps: seguimiento.totalSteps,
  }).select("*").single();
  if (error) throw error;
  const req = mapVacationRequestRow(data as VacationRequestRow);
  vacationRequests.push(req);
  return req;
}

export async function createVacationCancellation(input: {
  employeeId: string; vacationRequestId: string; cantidadDias: number;
}): Promise<VacationCancellation> {
  const snapshot = snapshotSolicitante(input.employeeId);
  const seguimiento = initSeguimiento(input.employeeId, "cancelacion_vacaciones");
  const { data, error } = await supabase.from("vacation_cancellations").insert({
    employee_id: input.employeeId, vacation_request_id: input.vacationRequestId, cantidad_dias: input.cantidadDias,
    solicitante_nombre: snapshot.solicitanteNombre, solicitante_puesto: snapshot.solicitantePuesto,
    solicitante_firma_url: snapshot.solicitanteFirmaUrl, seguimiento_total_steps: seguimiento.totalSteps,
  }).select("*").single();
  if (error) throw error;
  const rec = mapVacationCancellationRow(data as VacationCancellationRow);
  vacationCancellations.push(rec);
  return rec;
}

export async function createOvertimeRequest(input: {
  requestedBy: string; origen: string;
  empleados: { employeeId: string; nombre: string; horas: number; fecha: string }[];
}): Promise<OvertimeRequest> {
  const snapshot = snapshotSolicitante(input.requestedBy);
  const seguimiento = initSeguimiento(input.requestedBy, "horas_extra");
  const { data, error } = await supabase.from("overtime_requests").insert({
    requested_by: input.requestedBy, origen: input.origen, solicitante_nombre: snapshot.solicitanteNombre,
    solicitante_puesto: snapshot.solicitantePuesto, solicitante_firma_url: snapshot.solicitanteFirmaUrl,
    seguimiento_total_steps: seguimiento.totalSteps,
  }).select("*").single();
  if (error) throw error;
  const { error: empError } = await supabase.from("overtime_request_employees").insert(
    input.empleados.map((e) => (
      { overtime_request_id: data.id, employee_id: e.employeeId, nombre: e.nombre, horas: e.horas, fecha: e.fecha }
    )),
  );
  if (empError) throw empError;
  const req = mapOvertimeRequestRow(data as OvertimeRequestRow, input.empleados.map((e) => ({
    id: "", overtime_request_id: data.id, employee_id: e.employeeId, nombre: e.nombre, horas: e.horas, fecha: e.fecha,
  })));
  overtimeRequests.push(req);
  return req;
}

export async function createMakeupDayRequest(input: {
  employeeId: string; diaAReponer: string; diaReposicion: string;
}): Promise<MakeupDayRequest> {
  const snapshot = snapshotSolicitante(input.employeeId);
  const seguimiento = initSeguimiento(input.employeeId, "reposicion");
  const { data, error } = await supabase.from("makeup_day_requests").insert({
    employee_id: input.employeeId, dia_a_reponer: input.diaAReponer, dia_reposicion: input.diaReposicion,
    solicitante_nombre: snapshot.solicitanteNombre, solicitante_puesto: snapshot.solicitantePuesto,
    solicitante_firma_url: snapshot.solicitanteFirmaUrl, seguimiento_total_steps: seguimiento.totalSteps,
  }).select("*").single();
  if (error) throw error;
  const req = mapMakeupDayRequestRow(data as MakeupDayRequestRow);
  makeupDayRequests.push(req);
  return req;
}

export async function createHomeOfficeRequest(input: {
  employeeId: string; diaHomeOffice: string;
}): Promise<HomeOfficeRequest> {
  const snapshot = snapshotSolicitante(input.employeeId);
  const seguimiento = initSeguimiento(input.employeeId, "home_office");
  const { data, error } = await supabase.from("home_office_requests").insert({
    employee_id: input.employeeId, dia_home_office: input.diaHomeOffice,
    solicitante_nombre: snapshot.solicitanteNombre, solicitante_puesto: snapshot.solicitantePuesto,
    solicitante_firma_url: snapshot.solicitanteFirmaUrl, seguimiento_total_steps: seguimiento.totalSteps,
  }).select("*").single();
  if (error) throw error;
  const req = mapHomeOfficeRequestRow(data as HomeOfficeRequestRow);
  homeOfficeRequests.push(req);
  return req;
}

export async function createTravelRequest(input: {
  employeeId: string; nombreEmpleado: string; tipoSolicitud: string; periodoInicio: string; periodoFin: string;
}): Promise<TravelRequest> {
  const snapshot = snapshotSolicitante(input.employeeId);
  const seguimiento = initSeguimiento(input.employeeId, "viaje");
  // El folio lo genera Postgres (secuencia) -- no es seguro inventarlo aquí
  // por longitud del arreglo local, dos envíos a la vez podrían repetirlo.
  const { data, error } = await supabase.from("travel_requests").insert({
    employee_id: input.employeeId, nombre_empleado: input.nombreEmpleado, tipo_solicitud: input.tipoSolicitud,
    periodo_inicio: input.periodoInicio, periodo_fin: input.periodoFin,
    solicitante_nombre: snapshot.solicitanteNombre, solicitante_puesto: snapshot.solicitantePuesto,
    solicitante_firma_url: snapshot.solicitanteFirmaUrl, seguimiento_total_steps: seguimiento.totalSteps,
  }).select("*").single();
  if (error) throw error;
  const req = mapTravelRequestRow(data as TravelRequestRow);
  travelRequests.push(req);
  return req;
}

// ── administración ───────────────────────────────────────────────────

// rh_admin resuelve cualquier cosa; cualquier otro solo lo que le toca
// aprobar a él. Defensa en profundidad: la UI ya solo muestra los botones
// Aprobar/Rechazar a quien corresponde, esto cierra el hueco por si acaso.
function puedeResolver(actingEmployeeId: string, approverId: string | undefined): boolean {
  return getEmployeeById(actingEmployeeId)?.role === "rh_admin" || actingEmployeeId === approverId;
}

// Los 7 de abajo ya no calculan el siguiente ApprovalStep en el cliente:
// llaman al RPC correspondiente (ver supabase/migrations/..._approval_engine.sql),
// que bloquea el renglón (FOR UPDATE), valida server-side que quien llama
// de verdad es el aprobador pendiente (o rh_admin), y devuelve la fila ya
// actualizada -- incluye el descuento de saldo de vacaciones al autorizar,
// todo dentro del mismo RPC. actingEmployeeId ya no se usa aquí (el RPC lee
// la identidad real del JWT), se conserva en la firma para no tocar los
// call-sites existentes.

export async function resolvePermissionRequest(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("hr_resolve_permission_request", { p_id: id, p_decision: decision });
  if (error) throw error;
  const req = mapPermissionRequestRow(data as PermissionRequestRow);
  const i = permissionRequests.findIndex((r) => r.id === id);
  if (i !== -1) permissionRequests[i] = req;
}

export async function resolveVacationRequest(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("hr_resolve_vacation_request", { p_id: id, p_decision: decision });
  if (error) throw error;
  const row = data as VacationRequestRow;
  const req = mapVacationRequestRow(row);
  const i = vacationRequests.findIndex((r) => r.id === id);
  if (i !== -1) vacationRequests[i] = req;
  // El RPC ya descontó dias_disfrutados en el servidor; se refleja aquí
  // también para que getVacationBalance (lectura local) no quede obsoleto
  // hasta el próximo loadRealSelfServiceData.
  if (req.estado === "autorizada") {
    const period = vacationPeriods.find((p) => p.employeeId === req.employeeId && p.estatus === "habilitado");
    if (period) period.diasDisfrutados += req.cantidadDias;
  }
}

export async function resolveVacationCancellationRequest(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("hr_resolve_vacation_cancellation", { p_id: id, p_decision: decision });
  if (error) throw error;
  const req = mapVacationCancellationRow(data as VacationCancellationRow);
  const i = vacationCancellations.findIndex((r) => r.id === id);
  if (i !== -1) vacationCancellations[i] = req;
}

export async function resolveOvertimeRequest(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("hr_resolve_overtime_request", { p_id: id, p_decision: decision });
  if (error) throw error;
  const i = overtimeRequests.findIndex((r) => r.id === id);
  if (i !== -1) {
    const empleadosRows = overtimeRequests[i].empleados.map((e) => ({
      id: "", overtime_request_id: id, employee_id: e.employeeId, nombre: e.nombre, horas: e.horas, fecha: e.fecha,
    }));
    overtimeRequests[i] = mapOvertimeRequestRow(data as OvertimeRequestRow, empleadosRows);
  }
}

export async function resolveMakeupDayRequest(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("hr_resolve_makeup_day_request", { p_id: id, p_decision: decision });
  if (error) throw error;
  const req = mapMakeupDayRequestRow(data as MakeupDayRequestRow);
  const i = makeupDayRequests.findIndex((r) => r.id === id);
  if (i !== -1) makeupDayRequests[i] = req;
}

export async function resolveHomeOfficeRequest(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("hr_resolve_home_office_request", { p_id: id, p_decision: decision });
  if (error) throw error;
  const req = mapHomeOfficeRequestRow(data as HomeOfficeRequestRow);
  const i = homeOfficeRequests.findIndex((r) => r.id === id);
  if (i !== -1) homeOfficeRequests[i] = req;
}

export async function resolveTravelRequest(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const { data, error } = await supabase.rpc("hr_resolve_travel_request", { p_id: id, p_decision: decision });
  if (error) throw error;
  const req = mapTravelRequestRow(data as TravelRequestRow);
  const i = travelRequests.findIndex((r) => r.id === id);
  if (i !== -1) travelRequests[i] = req;
}

export async function resolveManualAttendance(
  id: string, decision: "autorizada" | "rechazada", actingEmployeeId: string,
): Promise<void> {
  const rec = attendance.find((a) => a.id === id);
  if (!rec || rec.estatusEntrada !== "pendiente") return;
  if (!puedeResolver(actingEmployeeId, getFirstApprover(rec.employeeId, "permisos")?.id)) return;
  const horaEntrada = decision === "rechazada" ? null : rec.horaEntrada;
  const { error } = await supabase.from("attendance_records")
    .update({ estatus_entrada: decision, hora_entrada: horaEntrada }).eq("id", id);
  if (error) throw error;
  rec.estatusEntrada = decision;
  rec.horaEntrada = horaEntrada;
}

export async function createDepartment(
  nombre: string,
): Promise<{ ok: true; department: Department } | { ok: false; reason: string }> {
  const trimmed = nombre.trim();
  if (!trimmed) return { ok: false, reason: "El nombre no puede estar vacío." };
  if (departments.some((d) => d.nombre.toLowerCase() === trimmed.toLowerCase())) {
    return { ok: false, reason: "Ya existe un departamento con ese nombre." };
  }
  const { data, error } = await supabase.from("departments").insert({ nombre: trimmed }).select("*").single();
  if (error) return { ok: false, reason: error.message };
  const dept: Department = { id: data.id, nombre: data.nombre, approvalChains: emptyApprovalChains() };
  departments = [...departments, dept];
  return { ok: true, department: dept };
}

export async function deleteDepartment(id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const dept = departments.find((d) => d.id === id);
  if (!dept) return { ok: false, reason: "Departamento no encontrado." };
  const enUso = employees.filter((e) => e.departmentId === dept.id).length;
  if (enUso > 0) {
    return { ok: false, reason: `No se puede eliminar: ${enUso} empleado(s) siguen asignados a este departamento.` };
  }
  const { error } = await supabase.from("departments").delete().eq("id", id);
  if (error) return { ok: false, reason: error.message };
  departments = departments.filter((d) => d.id !== id);
  return { ok: true };
}

export async function addApprovalStep(
  departmentId: string, flow: FlowType, rol: string, employeeId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const dept = departments.find((d) => d.id === departmentId);
  if (!dept) return { ok: false, reason: "Departamento no encontrado." };
  const trimmed = rol.trim();
  if (!trimmed) return { ok: false, reason: "Indica un rol (ej. Supervisor, Gerente, Director)." };
  const employee = getEmployeeById(employeeId);
  if (!employee) return { ok: false, reason: "Empleado no encontrado." };
  if (!employee.activo) return { ok: false, reason: "No se puede agregar como aprobador a un empleado dado de baja." };
  // El próximo step_order se consulta en vivo (no desde el arreglo local en
  // memoria) para no chocar con huecos que deja removeApprovalStep al no
  // renumerar los pasos que quedan.
  const { data: maxRow } = await supabase
    .from("approval_chain_steps").select("step_order")
    .eq("department_id", departmentId).eq("flow", flow)
    .order("step_order", { ascending: false }).limit(1).maybeSingle();
  const stepOrder = (maxRow?.step_order ?? 0) + 1;
  const { data, error } = await supabase.from("approval_chain_steps")
    .insert({ department_id: departmentId, flow, step_order: stepOrder, rol: trimmed, employee_id: employeeId })
    .select("*").single();
  if (error) return { ok: false, reason: error.message };
  dept.approvalChains[flow] = [...dept.approvalChains[flow], { id: data.id, rol: trimmed, employeeId }];
  return { ok: true };
}

export async function removeApprovalStep(
  departmentId: string, flow: FlowType, stepId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const dept = departments.find((d) => d.id === departmentId);
  if (!dept) return { ok: false, reason: "Departamento no encontrado." };
  const { error } = await supabase.from("approval_chain_steps").delete().eq("id", stepId);
  if (error) return { ok: false, reason: error.message };
  dept.approvalChains[flow] = dept.approvalChains[flow].filter((s) => s.id !== stepId);
  return { ok: true };
}

export async function assignEmployeeToDepartment(
  employeeId: string, departmentId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const emp = getEmployeeById(employeeId);
  if (!emp) return { ok: false, reason: "Empleado no encontrado." };
  if (!departments.some((d) => d.id === departmentId)) {
    return { ok: false, reason: "Departamento no encontrado." };
  }
  const { error } = await supabase.from("employees").update({ department_id: departmentId }).eq("id", employeeId);
  if (error) return { ok: false, reason: error.message };
  emp.departmentId = departmentId;
  return { ok: true };
}

export async function removeEmployeeFromDepartment(employeeId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const emp = getEmployeeById(employeeId);
  if (!emp) return { ok: false, reason: "Empleado no encontrado." };
  const { error } = await supabase.from("employees").update({ department_id: null }).eq("id", employeeId);
  if (error) return { ok: false, reason: error.message };
  emp.departmentId = null;
  return { ok: true };
}

export interface EmployeeInput {
  claveNomina: string;
  // user_id del empleado en BioStar; con él se enlazan las checadas
  // (sin ceros a la izquierda: "7" en el reloj = "007" aquí).
  relojId: string;
  nombre: string;
  correo: string;
  puesto: string;
  area: string;
  fechaIngreso: string;
  departmentId: string | null;
  role: Role;
}

// Mismo criterio que hr_normalize_clave en Postgres: sin espacios ni ceros a la izquierda.
export function normalizarClave(clave: string): string {
  const t = clave.trim();
  if (!t) return "";
  return t.replace(/^0+/, "") || "0";
}

function validateEmployeeInput(
  input: EmployeeInput, ignoreId?: string,
): { ok: true } | { ok: false; reason: string } {
  if (!input.nombre.trim()) return { ok: false, reason: "El nombre no puede estar vacío." };
  if (!input.correo.trim()) return { ok: false, reason: "El correo no puede estar vacío." };
  const correoEnUso = employees.some(
    (e) => e.id !== ignoreId && e.correo.toLowerCase() === input.correo.trim().toLowerCase(),
  );
  if (correoEnUso) return { ok: false, reason: "Ya existe un empleado con ese correo." };
  const campos = [
    { valor: input.claveNomina, nombre: "clave de nómina", de: (e: Employee) => e.claveNomina },
    { valor: input.relojId, nombre: "ID en reloj", de: (e: Employee) => e.relojId },
  ];
  for (const c of campos) {
    const v = c.valor.trim();
    if (!v) continue;
    if (!/^\d+$/.test(v)) return { ok: false, reason: `La ${c.nombre} debe ser numérica.` };
    const enUso = employees.find((e) => e.id !== ignoreId && normalizarClave(c.de(e)) === normalizarClave(v));
    if (enUso) return { ok: false, reason: `La ${c.nombre} ${v} ya la tiene ${enUso.nombre}.` };
  }
  return { ok: true };
}

export async function createEmployee(
  input: EmployeeInput,
): Promise<{ ok: true; employee: Employee } | { ok: false; reason: string }> {
  const check = validateEmployeeInput(input);
  if (!check.ok) return check;
  // Sin departamento no hay cadena de aprobación propia (solo Super Admin queda así, a propósito).
  if (!input.departmentId) return { ok: false, reason: "Selecciona un departamento." };
  // Sin clave capturada se usa la siguiente libre (antes era employees.length + 1,
  // que podía repetir una clave editada a mano).
  const siguiente = Math.max(0, ...employees.map((e) => Number(normalizarClave(e.claveNomina)) || 0)) + 1;
  const claveNomina = input.claveNomina.trim() || String(siguiente).padStart(3, "0");
  const { data, error } = await supabase.from("employees").insert({
    clave_nomina: claveNomina, reloj_id: input.relojId.trim(), nombre: input.nombre.trim(), correo: input.correo.trim(),
    department_id: input.departmentId, area: input.area.trim(), puesto: input.puesto.trim(),
    fecha_ingreso: input.fechaIngreso, turno: "GENERAL", role: input.role, activo: true,
  }).select("*").single();
  if (error) return { ok: false, reason: error.message };
  const employee = mapEmployeeRow(data as EmployeeRow);
  employees = [...employees, employee];
  return { ok: true, employee };
}

export async function updateEmployee(
  id: string, input: EmployeeInput,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const emp = getEmployeeById(id);
  if (!emp) return { ok: false, reason: "Empleado no encontrado." };
  const check = validateEmployeeInput(input, id);
  if (!check.ok) return check;
  const { error } = await supabase.from("employees").update({
    clave_nomina: input.claveNomina.trim(), reloj_id: input.relojId.trim(), nombre: input.nombre.trim(), correo: input.correo.trim(), puesto: input.puesto.trim(),
    area: input.area.trim(), fecha_ingreso: input.fechaIngreso, department_id: input.departmentId, role: input.role,
  }).eq("id", id);
  if (error) return { ok: false, reason: error.message };
  emp.claveNomina = input.claveNomina.trim();
  emp.relojId = input.relojId.trim();
  emp.nombre = input.nombre.trim();
  emp.correo = input.correo.trim();
  emp.puesto = input.puesto.trim();
  emp.area = input.area.trim();
  emp.fechaIngreso = input.fechaIngreso;
  emp.departmentId = input.departmentId;
  emp.role = input.role;
  return { ok: true };
}

export function listVacationPeriods(employeeId: string): VacationPeriod[] {
  return vacationPeriods.filter((p) => p.employeeId === employeeId).sort((a, b) => b.anio - a.anio);
}

// Tabla de dias por antiguedad de la reforma "Vacaciones Dignas" (LFT art. 76,
// DOF 27-dic-2022, vigente desde 1-ene-2023): 12/14/16/18/20 los primeros 5
// anios, luego +2 dias cada 5 anios.
export function diasVacacionesLFT(aniosServicio: number): number {
  if (aniosServicio <= 0) return 0;
  if (aniosServicio <= 4) return 10 + 2 * aniosServicio;
  return 20 + 2 * Math.ceil((aniosServicio - 5) / 5);
}

if (import.meta.env.DEV) {
  const casos: [number, number][] = [[1, 12], [4, 18], [5, 20], [6, 22], [10, 22], [11, 24], [20, 26], [21, 28], [35, 32]];
  for (const [anios, dias] of casos) {
    console.assert(diasVacacionesLFT(anios) === dias, `LFT ${anios} años → esperado ${dias}, dio ${diasVacacionesLFT(anios)}`);
  }
}

export function suggestVacationPeriod(
  fechaIngreso: string, existentes: VacationPeriod[],
): { anio: number; dias: number; fechaVence: string } | null {
  const ingreso = new Date(fechaIngreso + "T00:00:00");
  const hoy = new Date();
  let anios = hoy.getFullYear() - ingreso.getFullYear();
  const aniversarioEsteAnio = new Date(ingreso);
  aniversarioEsteAnio.setFullYear(ingreso.getFullYear() + anios);
  if (aniversarioEsteAnio > hoy) anios -= 1;
  if (anios < 1) return null;
  const aniversario = new Date(ingreso);
  aniversario.setFullYear(ingreso.getFullYear() + anios);
  const anio = aniversario.getFullYear();
  if (existentes.some((p) => p.anio === anio)) return null;
  const vence = new Date(aniversario);
  vence.setFullYear(vence.getFullYear() + 1);
  return { anio, dias: diasVacacionesLFT(anios), fechaVence: toISO(vence) };
}

export async function createVacationPeriod(
  employeeId: string,
  input: { anio: number; diasTotales: number; diasHabilitados: number; fechaVence: string; estatus: VacationPeriod["estatus"] },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!getEmployeeById(employeeId)) return { ok: false, reason: "Empleado no encontrado." };
  const { data, error } = await supabase.from("vacation_periods").insert({
    employee_id: employeeId, anio: input.anio, dias_totales: input.diasTotales,
    dias_habilitados: input.diasHabilitados, dias_disfrutados: 0,
    fecha_vence: input.fechaVence, estatus: input.estatus,
  }).select("*").single();
  if (error) return { ok: false, reason: error.message };
  vacationPeriods = [...vacationPeriods, mapVacationPeriodRow(data as VacationPeriodRow)];
  return { ok: true };
}

export async function removeVacationPeriod(id: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { error } = await supabase.from("vacation_periods").delete().eq("id", id);
  if (error) return { ok: false, reason: error.message };
  vacationPeriods = vacationPeriods.filter((p) => p.id !== id);
  return { ok: true };
}

export async function setEmployeeFirma(id: string, firmaUrl: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const emp = getEmployeeById(id);
  if (!emp) return { ok: false, reason: "Empleado no encontrado." };
  const { error } = await supabase.from("employees").update({ firma_url: firmaUrl }).eq("id", id);
  if (error) return { ok: false, reason: error.message };
  emp.firmaUrl = firmaUrl;
  return { ok: true };
}

// Usado tanto para el gating de /admin/permisos (Layout.tsx) como para el
// guard de baja de setEmployeeActivo de abajo.
export function isApprover(employeeId: string): boolean {
  return departments.some((d) =>
    (Object.values(d.approvalChains) as ApprovalChainStep[][]).some((chain) =>
      chain.some((s) => s.employeeId === employeeId)),
  );
}

// Baja lógica, no borrado duro: así las solicitudes históricas del empleado
// no quedan con un employeeId que ya no existe.
export async function setEmployeeActivo(
  id: string, activo: boolean,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const emp = getEmployeeById(id);
  if (!emp) return { ok: false, reason: "Empleado no encontrado." };
  if (!activo) {
    if (id === currentEmployeeId) {
      return { ok: false, reason: "No puedes desactivar al empleado con el que iniciaste sesión." };
    }
    if (isApprover(id)) {
      return { ok: false, reason: "No se puede desactivar: aparece como aprobador en una cadena de aprobación." };
    }
  }
  const { error } = await supabase.from("employees").update({ activo }).eq("id", id);
  if (error) return { ok: false, reason: error.message };
  emp.activo = activo;
  return { ok: true };
}

// --- Reloj checador (BioStar 2) -------------------------------------------
// Las checadas las escribe el conector local vía la Edge Function
// ingest-punches; aquí solo se lee el estado para RH (RLS: solo rh_admin).
export interface ClockStatus {
  lastPunchAt: string | null;
  lastRunAt: string | null;
  lastResult: { recibidas?: number; nuevas?: number; dias_actualizados?: number; sin_empleado?: number } | null;
  sinEmpleado: { biostarUserId: string; checadas: number; ultima: string }[];
}

export async function loadClockStatus(): Promise<ClockStatus> {
  const [state, unmatched] = await Promise.all([
    supabase.from("clock_sync_state").select("last_punch_at, last_run_at, last_result").eq("id", 1).maybeSingle(),
    supabase.rpc("hr_clock_unmatched_users"),
  ]);
  if (state.error) throw state.error;
  if (unmatched.error) throw unmatched.error;
  const rows = (unmatched.data ?? []) as { biostar_user_id: string; checadas: number; ultima: string }[];
  return {
    lastPunchAt: state.data?.last_punch_at ?? null,
    lastRunAt: state.data?.last_run_at ?? null,
    lastResult: state.data?.last_result ?? null,
    sinEmpleado: rows.map((r) => ({ biostarUserId: r.biostar_user_id, checadas: Number(r.checadas), ultima: r.ultima })),
  };
}
