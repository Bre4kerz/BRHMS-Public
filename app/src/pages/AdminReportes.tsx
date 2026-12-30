import { useMemo, useState } from "react";
import { Warning } from "@phosphor-icons/react";
import { DataTable, type Column } from "../components/DataTable";
import { SelectField } from "../components/FormField";
import { StatCard } from "../components/StatCard";
import {
  HORAS_JORNADA, esEntradaTardia, esSalidaAnticipada, getVacationBalance, horasTrabajadas, listActiveEmployees,
  listAllAttendance, listAllHomeOfficeRequests, listAllMealBreaks, listAllOvertimeRequests, listAllPermissionRequests,
  listAllTravelRequests, listAllVacationRequests, listDepartments, listDiasFestivos,
} from "../lib/data";
import {
  PERIODO_LABEL, detalleEmpleado, detallePorArea, rangoPeriodo,
  type DetalleArea, type DetalleEmpleado, type Periodo,
} from "../lib/reportes";
import { today } from "../lib/fecha";

const tipoLabels: Record<string, string> = {
  con_goce: "Con goce",
  sin_goce: "Sin goce",
  incapacidad: "Incapacidad",
  entrada_tardia: "Entrada tardía",
  salida_anticipada: "Salida anticipada",
};

interface PasivoRow {
  empleadoId: string;
  empleado: string;
  departamento: string;
  saldo: number;
}

interface PermisoMesRow {
  mes: string;
  tipo: string;
  cantidad: number;
}

interface AsistenciaMesRow {
  empleadoId: string;
  empleado: string;
  mes: string;
  retardos: number;
  salidasAnticipadas: number;
  horasTrabajadas: number;
  horasExtraReales: number;
  horasExtraAutorizadas: number;
}

export function AdminReportes() {
  const departamentos = listDepartments();
  const nombreDepto = (id: string | null) => departamentos.find((d) => d.id === id)?.nombre ?? "Sin asignar";

  const pasivo: PasivoRow[] = listActiveEmployees()
    .map((e) => ({
      empleadoId: e.id, empleado: e.nombre, departamento: nombreDepto(e.departmentId),
      saldo: getVacationBalance(e.id).saldo,
    }))
    .sort((a, b) => a.departamento.localeCompare(b.departamento) || a.empleado.localeCompare(b.empleado));
  const totalPasivo = pasivo.reduce((acc, r) => acc + r.saldo, 0);

  const conteos = new Map<string, number>();
  for (const r of listAllPermissionRequests()) {
    const mes = r.fechaInicio.slice(0, 7);
    const key = `${mes}__${r.tipo}`;
    conteos.set(key, (conteos.get(key) ?? 0) + 1);
  }
  const permisosPorMes: PermisoMesRow[] = [...conteos.entries()]
    .map(([key, cantidad]) => {
      const [mes, tipo] = key.split("__");
      return { mes, tipo: tipoLabels[tipo] ?? tipo, cantidad };
    })
    .sort((a, b) => b.mes.localeCompare(a.mes) || a.tipo.localeCompare(b.tipo));

  const pasivoColumns: Column<PasivoRow>[] = [
    { key: "empleado", header: "Empleado", render: (r) => r.empleado, sortValue: (r) => r.empleado },
    { key: "departamento", header: "Departamento", render: (r) => r.departamento, sortValue: (r) => r.departamento },
    { key: "saldo", header: "Días disponibles", render: (r) => r.saldo, sortValue: (r) => r.saldo },
  ];

  const permisosColumns: Column<PermisoMesRow>[] = [
    { key: "mes", header: "Mes", render: (r) => r.mes, sortValue: (r) => r.mes },
    { key: "tipo", header: "Tipo", render: (r) => r.tipo },
    { key: "cantidad", header: "Cantidad", render: (r) => r.cantidad, sortValue: (r) => r.cantidad },
  ];

  const nombreEmpleado = new Map(listActiveEmployees().map((e) => [e.id, e.nombre]));
  const mealBreaks = listAllMealBreaks();
  const asistenciaAcc = new Map<string, AsistenciaMesRow>();
  function getAsistenciaRow(employeeId: string, mes: string): AsistenciaMesRow {
    const key = `${employeeId}__${mes}`;
    let row = asistenciaAcc.get(key);
    if (!row) {
      row = {
        empleadoId: employeeId, empleado: nombreEmpleado.get(employeeId) ?? "—", mes,
        retardos: 0, salidasAnticipadas: 0, horasTrabajadas: 0, horasExtraReales: 0, horasExtraAutorizadas: 0,
      };
      asistenciaAcc.set(key, row);
    }
    return row;
  }
  for (const att of listAllAttendance()) {
    if (!nombreEmpleado.has(att.employeeId)) continue;
    const row = getAsistenciaRow(att.employeeId, att.fecha.slice(0, 7));
    if (esEntradaTardia(att.horaEntrada ?? "")) row.retardos += 1;
    if (esSalidaAnticipada(att.horaSalida ?? "")) row.salidasAnticipadas += 1;
    const meal = mealBreaks.find((m) => m.employeeId === att.employeeId && m.fecha === att.fecha) ?? null;
    const horas = horasTrabajadas(att, meal);
    if (horas != null) row.horasTrabajadas += horas;
    // Extra = lo que pase de la jornada de entrada a salida (comida incluida),
    // igual que la salida sugerida al pedir permiso de entrada tardía.
    const permanencia = horasTrabajadas(att);
    if (permanencia != null && permanencia > HORAS_JORNADA) row.horasExtraReales += permanencia - HORAS_JORNADA;
  }
  for (const r of listAllOvertimeRequests()) {
    if (r.estado !== "autorizada") continue;
    for (const e of r.empleados) {
      if (!nombreEmpleado.has(e.employeeId)) continue;
      getAsistenciaRow(e.employeeId, e.fecha.slice(0, 7)).horasExtraAutorizadas += e.horas;
    }
  }
  const asistenciaPorMes = [...asistenciaAcc.values()]
    .sort((a, b) => b.mes.localeCompare(a.mes) || a.empleado.localeCompare(b.empleado));

  const asistenciaColumns: Column<AsistenciaMesRow>[] = [
    { key: "empleado", header: "Empleado", render: (r) => r.empleado, sortValue: (r) => r.empleado },
    { key: "mes", header: "Mes", render: (r) => r.mes, sortValue: (r) => r.mes },
    { key: "retardos", header: "Retardos", render: (r) => r.retardos, sortValue: (r) => r.retardos },
    { key: "salidas", header: "Salidas anticipadas", render: (r) => r.salidasAnticipadas, sortValue: (r) => r.salidasAnticipadas },
    { key: "horas", header: "Horas trabajadas", render: (r) => r.horasTrabajadas.toFixed(1), sortValue: (r) => r.horasTrabajadas },
    {
      key: "extra",
      header: "Horas extra: reales vs. autorizadas",
      render: (r) => {
        const descuadre = Math.abs(r.horasExtraReales - r.horasExtraAutorizadas) > 0.1;
        return (
          <span
            className={`inline-flex items-center gap-1 tabular-nums ${descuadre ? "text-warning font-medium" : ""}`}
            title={descuadre ? "Las horas extra reales no coinciden con las autorizadas" : undefined}
          >
            {r.horasExtraReales.toFixed(1)} / {r.horasExtraAutorizadas.toFixed(1)}
            {descuadre ? <Warning size={14} aria-label="No coinciden" /> : null}
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-medium">Reportes</h1>

      <DetallePorPersona />

      <section className="space-y-2">
        <h2 className="font-medium">Pasivo de vacaciones (días disponibles por empleado)</h2>
        <p className="text-sm text-text-muted">Total de la empresa: {totalPasivo} días.</p>
        <DataTable columns={pasivoColumns} rows={pasivo} rowKey={(r) => r.empleadoId} csvFilename="pasivo-vacaciones" />
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Permisos por tipo y mes</h2>
        <DataTable
          columns={permisosColumns} rows={permisosPorMes} rowKey={(r) => `${r.mes}-${r.tipo}`}
          csvFilename="permisos-por-mes" emptyMessage="No hay solicitudes de permisos registradas."
        />
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Asistencia y horas extra (checador)</h2>
        <p className="text-sm text-text-muted">
          Horas extra reales = el tiempo entre entrada y salida que pasa de las 9 h de la jornada
          (08:30–17:30, comida incluida), sin importar si la marca fue por reloj o remota. Horas
          trabajadas sí descuenta la comida. Se marca en ámbar cuando lo real no coincide con lo
          autorizado en "Solicitud de horas extra" ese mes.
        </p>
        <DataTable
          columns={asistenciaColumns} rows={asistenciaPorMes} rowKey={(r) => `${r.empleadoId}-${r.mes}`}
          csvFilename="asistencia-horas-extra" emptyMessage="No hay registros de asistencia todavía."
        />
      </section>
    </div>
  );
}

const SIN_DEPTO = "__sin_departamento";

/** Permisos, retardos, salidas, vacaciones y faltas por persona y por área en un periodo. */
function DetallePorPersona() {
  const departamentos = listDepartments();
  const empleados = listActiveEmployees();
  const nombreDepto = (id: string | null) => departamentos.find((d) => d.id === id)?.nombre ?? "Sin departamento";

  const [periodo, setPeriodo] = useState<Periodo>("semana");
  const [deptoId, setDeptoId] = useState("");
  const [empleadoId, setEmpleadoId] = useState("");
  const { desde, hasta } = rangoPeriodo(periodo);

  const filas = useMemo(() => {
    const fuentes = {
      attendance: listAllAttendance(), permisos: listAllPermissionRequests(), vacaciones: listAllVacationRequests(),
      homeOffice: listAllHomeOfficeRequests(), viajes: listAllTravelRequests(),
      festivos: listDiasFestivos().map((d) => d.fecha),
    };
    const hoy = today();
    return empleados.map((e) => detalleEmpleado(e, desde, hasta, hoy, fuentes));
    // empleados/listas viven en memoria y no cambian mientras se ve esta página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desde, hasta]);

  const enDepto = (r: DetalleEmpleado) =>
    !deptoId || (deptoId === SIN_DEPTO ? r.departmentId === null : r.departmentId === deptoId);
  const filasVisibles = filas.filter((r) => enDepto(r) && (!empleadoId || r.employeeId === empleadoId));
  const areas = detallePorArea(filas);

  const lider = (campo: keyof Pick<DetalleArea, "faltas" | "retardos" | "totalPermisos">) =>
    [...areas].sort((a, b) => b[campo] - a[campo])[0];
  const tarjeta = (label: string, campo: "faltas" | "retardos" | "totalPermisos", unidad: string) => {
    const a = lider(campo);
    return a && a[campo] > 0
      ? <StatCard label={label} value={nombreDepto(a.departmentId)} sub={`${a[campo]} ${unidad} · ${PERIODO_LABEL[periodo].toLowerCase()}`} />
      : <StatCard label={label} value="—" sub={`Sin ${unidad} · ${PERIODO_LABEL[periodo].toLowerCase()}`} />;
  };

  const deptoOptions = [
    ...departamentos.map((d) => ({ value: d.id, label: d.nombre })),
    { value: SIN_DEPTO, label: "Sin departamento" },
  ];
  const empleadoOptions = empleados
    .filter((e) => !deptoId || (deptoId === SIN_DEPTO ? e.departmentId === null : e.departmentId === deptoId))
    .map((e) => ({ value: e.id, label: e.nombre }));

  const num = (get: (r: DetalleEmpleado) => number) => ({ render: get, sortValue: get });
  const personaColumns: Column<DetalleEmpleado>[] = [
    { key: "empleado", header: "Empleado", render: (r) => r.empleado, sortValue: (r) => r.empleado },
    { key: "depto", header: "Departamento", render: (r) => nombreDepto(r.departmentId), sortValue: (r) => nombreDepto(r.departmentId) },
    { key: "faltas", header: "Faltas", ...num((r) => r.faltas) },
    { key: "permisos", header: "Permisos", ...num((r) => r.totalPermisos) },
    { key: "con_goce", header: "Con goce", ...num((r) => r.permisos.con_goce) },
    { key: "sin_goce", header: "Sin goce", ...num((r) => r.permisos.sin_goce) },
    { key: "incapacidad", header: "Incapacidad", ...num((r) => r.permisos.incapacidad) },
    { key: "retardos", header: "Retardos", ...num((r) => r.retardos) },
    { key: "salidas", header: "Salidas anticipadas", ...num((r) => r.salidasAnticipadas) },
    { key: "vacaciones", header: "Días de vacaciones", ...num((r) => r.diasVacaciones) },
  ];
  const areaColumns: Column<DetalleArea>[] = [
    { key: "depto", header: "Departamento", render: (r) => nombreDepto(r.departmentId), sortValue: (r) => nombreDepto(r.departmentId) },
    { key: "empleados", header: "Empleados", render: (r) => r.empleados, sortValue: (r) => r.empleados },
    { key: "faltas", header: "Faltas", render: (r) => r.faltas, sortValue: (r) => r.faltas },
    { key: "permisos", header: "Permisos", render: (r) => r.totalPermisos, sortValue: (r) => r.totalPermisos },
    { key: "incapacidades", header: "Incapacidades", render: (r) => r.incapacidades, sortValue: (r) => r.incapacidades },
    { key: "retardos", header: "Retardos", render: (r) => r.retardos, sortValue: (r) => r.retardos },
    { key: "salidas", header: "Salidas anticipadas", render: (r) => r.salidasAnticipadas, sortValue: (r) => r.salidasAnticipadas },
    { key: "vacaciones", header: "Días de vacaciones", render: (r) => r.diasVacaciones, sortValue: (r) => r.diasVacaciones },
  ];
  const sufijo = `${desde}_a_${hasta}`;

  return (
    <section className="space-y-4">
      <div>
        <h2 className="font-medium">Detalle por persona y área</h2>
        <p className="text-sm text-text-muted">
          Del {desde} al {hasta}. Faltas: días hábiles (lunes a viernes sin festivos, ya terminados) sin
          entrada y sin vacaciones, permiso, incapacidad, home office ni viaje autorizado. Las checadas
          del reloj solo cuentan para quien tiene capturado su ID en reloj.
        </p>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <SelectField
          label="Periodo" options={Object.entries(PERIODO_LABEL).map(([value, label]) => ({ value, label }))}
          value={periodo} placeholder="Periodo" onChange={(e) => setPeriodo((e.target.value || "semana") as Periodo)}
        />
        <SelectField
          label="Departamento" options={deptoOptions} value={deptoId} placeholder="Todos"
          onChange={(e) => { setDeptoId(e.target.value); setEmpleadoId(""); }}
        />
        <SelectField
          label="Empleado" options={empleadoOptions} value={empleadoId} placeholder="Todos"
          onChange={(e) => setEmpleadoId(e.target.value)}
        />
      </div>

      <div className="grid sm:grid-cols-3 gap-5">
        {tarjeta("Área con más faltas", "faltas", "faltas")}
        {tarjeta("Área con más retardos", "retardos", "retardos")}
        {tarjeta("Área con más permisos", "totalPermisos", "permisos")}
      </div>

      <DataTable
        columns={personaColumns} rows={filasVisibles} rowKey={(r) => r.employeeId}
        csvFilename={`detalle-por-persona_${sufijo}`} emptyMessage="No hay empleados con ese filtro"
      />

      <h3 className="font-medium pt-2">Por área</h3>
      <DataTable
        columns={areaColumns} rows={areas} rowKey={(r) => r.departmentId ?? SIN_DEPTO}
        csvFilename={`detalle-por-area_${sufijo}`} emptyMessage="No hay datos en este periodo"
      />
    </section>
  );
}
