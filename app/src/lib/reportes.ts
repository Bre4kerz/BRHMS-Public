// Detalle de asistencia y permisos por persona/área para AdminReportes.
// Funciones puras sobre los arreglos que ya carga data.ts: no consulta nada.
import { esEntradaTardia, esSalidaAnticipada } from "./data";
import type {
  AttendanceRecord, Employee, HomeOfficeRequest, PermissionRequest, PermisoTipo, TravelRequest, VacationRequest,
} from "./types";
import { toISO } from "./fecha";

export type Periodo = "semana" | "15dias" | "mes" | "mes_anterior";

export const PERIODO_LABEL: Record<Periodo, string> = {
  semana: "Esta semana",
  "15dias": "Últimos 15 días",
  mes: "Este mes",
  mes_anterior: "Mes anterior",
};

export function rangoPeriodo(p: Periodo, hoy = new Date()): { desde: string; hasta: string } {
  const y = hoy.getFullYear(), m = hoy.getMonth(), d = hoy.getDate();
  switch (p) {
    case "semana": return { desde: toISO(new Date(y, m, d - ((hoy.getDay() + 6) % 7))), hasta: toISO(hoy) };
    case "15dias": return { desde: toISO(new Date(y, m, d - 14)), hasta: toISO(hoy) };
    case "mes": return { desde: toISO(new Date(y, m, 1)), hasta: toISO(hoy) };
    case "mes_anterior": return { desde: toISO(new Date(y, m - 1, 1)), hasta: toISO(new Date(y, m, 0)) };
  }
}

/** Días lunes a viernes entre desde y hasta, ambos incluidos, sin los festivos. */
export function diasHabiles(desde: string, hasta: string, festivos: string[] = []): string[] {
  const dias: string[] = [];
  const [y, m, d] = desde.split("-").map(Number);
  for (let f = new Date(y, m - 1, d); toISO(f) <= hasta; f.setDate(f.getDate() + 1)) {
    if (f.getDay() !== 0 && f.getDay() !== 6 && !festivos.includes(toISO(f))) dias.push(toISO(f));
  }
  return dias;
}

const cubre = (dia: string, inicio: string, fin: string) => inicio <= dia && dia <= fin;

export interface FuentesReporte {
  attendance: AttendanceRecord[];
  permisos: PermissionRequest[];
  vacaciones: VacationRequest[];
  homeOffice: HomeOfficeRequest[];
  viajes: TravelRequest[];
  festivos: string[];
}

export interface DetalleEmpleado {
  employeeId: string;
  empleado: string;
  departmentId: string | null;
  permisos: Record<PermisoTipo, number>;
  totalPermisos: number;
  retardos: number;
  salidasAnticipadas: number;
  diasVacaciones: number;
  faltas: number;
}

// Permisos que justifican no marcar entrada ese día (los de entrada tardía y
// salida anticipada suponen que sí hubo entrada).
const PERMISOS_DE_AUSENCIA: PermisoTipo[] = ["con_goce", "sin_goce", "incapacidad"];

/**
 * Falta = día hábil ya terminado (antes de hoy), desde su ingreso, sin entrada
 * válida y sin vacaciones, permiso de ausencia, home office ni viaje autorizado.
 * Una entrada manual rechazada no cuenta como entrada; una pendiente sí (aún
 * no se sabe).
 * Los días festivos (tabla dias_festivos) no son hábiles.
 * shortcut: no considera turnos distintos al GENERAL.
 */
export function detalleEmpleado(
  emp: Employee, desde: string, hasta: string, hoy: string, f: FuentesReporte,
): DetalleEmpleado {
  const mias = <T extends { employeeId: string }>(xs: T[]) => xs.filter((x) => x.employeeId === emp.id);
  const asistencia = mias(f.attendance).filter((a) => cubre(a.fecha, desde, hasta));
  const permisos = mias(f.permisos).filter((p) => p.estatus !== "rechazada" && cubre(p.fechaInicio, desde, hasta));
  const vacAut = mias(f.vacaciones).filter((v) => v.estado === "autorizada");
  const permAut = mias(f.permisos).filter((p) => p.estatus === "autorizada" && PERMISOS_DE_AUSENCIA.includes(p.tipo));
  const hoAut = mias(f.homeOffice).filter((h) => h.estatus === "autorizada");
  const viajeAut = mias(f.viajes).filter((t) => t.estatus === "autorizada");

  const porTipo: Record<PermisoTipo, number> = {
    con_goce: 0, sin_goce: 0, incapacidad: 0, entrada_tardia: 0, salida_anticipada: 0,
  };
  for (const p of permisos) porTipo[p.tipo] += 1;

  const habiles = diasHabiles(desde < emp.fechaIngreso ? emp.fechaIngreso : desde, hasta, f.festivos);
  const conEntrada = new Set(asistencia.filter((a) => a.horaEntrada && a.estatusEntrada !== "rechazada").map((a) => a.fecha));
  const deVacaciones = (dia: string) => vacAut.some((v) => cubre(dia, v.fechaInicio, v.fechaFin));
  const justificado = (dia: string) =>
    deVacaciones(dia)
    || permAut.some((p) => cubre(dia, p.fechaInicio, p.fechaFin))
    || hoAut.some((h) => h.diaHomeOffice === dia)
    || viajeAut.some((t) => cubre(dia, t.periodoInicio, t.periodoFin));

  return {
    employeeId: emp.id,
    empleado: emp.nombre,
    departmentId: emp.departmentId,
    permisos: porTipo,
    totalPermisos: permisos.length,
    retardos: asistencia.filter((a) => esEntradaTardia(a.horaEntrada ?? "")).length,
    salidasAnticipadas: asistencia.filter((a) => esSalidaAnticipada(a.horaSalida ?? "")).length,
    diasVacaciones: habiles.filter(deVacaciones).length,
    faltas: habiles.filter((dia) => dia < hoy && !conEntrada.has(dia) && !justificado(dia)).length,
  };
}

export interface DetalleArea {
  departmentId: string | null;
  empleados: number;
  faltas: number;
  totalPermisos: number;
  incapacidades: number;
  retardos: number;
  salidasAnticipadas: number;
  diasVacaciones: number;
}

export function detallePorArea(filas: DetalleEmpleado[]): DetalleArea[] {
  const acc = new Map<string | null, DetalleArea>();
  for (const r of filas) {
    const a = acc.get(r.departmentId) ?? {
      departmentId: r.departmentId, empleados: 0, faltas: 0, totalPermisos: 0, incapacidades: 0,
      retardos: 0, salidasAnticipadas: 0, diasVacaciones: 0,
    };
    a.empleados += 1;
    a.faltas += r.faltas;
    a.totalPermisos += r.totalPermisos;
    a.incapacidades += r.permisos.incapacidad;
    a.retardos += r.retardos;
    a.salidasAnticipadas += r.salidasAnticipadas;
    a.diasVacaciones += r.diasVacaciones;
    acc.set(r.departmentId, a);
  }
  return [...acc.values()].sort((a, b) => b.faltas - a.faltas);
}

if (import.meta.env.DEV) {
  const hoyPrueba = new Date(2026, 11, 9); // miércoles 9 dic 2026
  console.assert(rangoPeriodo("semana", hoyPrueba).desde === "2026-12-07", "la semana debería empezar el lunes 7");
  console.assert(rangoPeriodo("mes_anterior", hoyPrueba).hasta === "2026-11-30", "el mes anterior debería terminar el 30 nov");
  console.assert(diasHabiles("2026-12-05", "2026-12-09").join() === "2026-12-07,2026-12-08,2026-12-09", "sáb y dom no son hábiles");
  const emp = { id: "e1", nombre: "Prueba", departmentId: "d1", fechaIngreso: "2026-01-01" } as Employee;
  const r = detalleEmpleado(emp, "2026-12-07", "2026-12-09", "2026-12-09", {
    attendance: [{ employeeId: "e1", fecha: "2026-12-07", horaEntrada: "08:50", horaSalida: "17:30", estatusEntrada: "automatica" } as AttendanceRecord],
    permisos: [{ employeeId: "e1", tipo: "incapacidad", estatus: "autorizada", fechaInicio: "2026-12-08", fechaFin: "2026-12-08" } as PermissionRequest],
    vacaciones: [], homeOffice: [], viajes: [], festivos: [],
  });
  // 7: entró (tarde) · 8: incapacidad · 9: es hoy, todavía no cuenta.
  console.assert(r.faltas === 0 && r.retardos === 1 && r.permisos.incapacidad === 1, "faltas/retardos/permisos mal contados");
  const r2 = detalleEmpleado(emp, "2026-12-07", "2026-12-09", "2026-12-10", {
    attendance: [], permisos: [], vacaciones: [], homeOffice: [], viajes: [], festivos: ["2026-12-08"],
  });
  console.assert(r2.faltas === 2, "el festivo del 8 no debería contar como falta");
}
