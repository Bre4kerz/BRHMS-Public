import { FormEvent, useEffect, useState } from "react";
import { Button } from "../components/Button";
import { SelectField, TextField } from "../components/FormField";
import {
  ROLE_LABELS, createEmployee, loadClockStatus, createVacationPeriod, listAllEmployees, listDepartments,
  esPeriodoVigente, listVacationPeriods, removeVacationPeriod, setEmployeeActivo, suggestVacationPeriod, updateEmployee,
} from "../lib/data";
import type { ClockStatus, EmployeeInput } from "../lib/data";
import type { Role, VacationPeriod } from "../lib/types";
import { today } from "../lib/fecha";

const roleOptions = (Object.keys(ROLE_LABELS) as Role[]).map((value) => ({ value, label: ROLE_LABELS[value] }));

const estatusOptions: { value: VacationPeriod["estatus"]; label: string }[] = [
  { value: "por_habilitar", label: "Por habilitar" },
  { value: "habilitado", label: "Habilitado" },
  { value: "vencido", label: "Vencido" },
];

const formatFechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short", timeZone: "America/Mexico_City" });


const emptyForm: EmployeeInput = {
  claveNomina: "", relojId: "", nombre: "", correo: "", puesto: "", area: "", fechaIngreso: today(), departmentId: null, role: "empleado",
};

interface VacationDraft {
  anio: string;
  diasTotales: string;
  diasHabilitados: string;
  fechaVence: string;
  estatus: VacationPeriod["estatus"];
}

const emptyVacationDraft = (): VacationDraft => ({
  anio: String(new Date().getFullYear()), diasTotales: "", diasHabilitados: "", fechaVence: "", estatus: "habilitado",
});

export function AdminEmpleados() {
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const [form, setForm] = useState<EmployeeInput>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EmployeeInput | null>(null);
  const [vacationDraft, setVacationDraft] = useState<Record<string, VacationDraft>>({});
  const [clock, setClock] = useState<ClockStatus | null>(null);
  const [clockError, setClockError] = useState<string | null>(null);

  useEffect(() => {
    loadClockStatus().then(setClock).catch((e: Error) => setClockError(e.message));
  }, []);

  const employees = listAllEmployees();
  const departments = listDepartments();
  const departmentOptions = departments.map((d) => ({ value: d.id, label: d.nombre }));

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const result = await createEmployee(form);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setForm(emptyForm);
    setError(null);
    refresh();
  }

  function startEdit(id: string, current: EmployeeInput) {
    setExpandedId(expandedId === id ? null : id);
    setEditDraft(current);
    setError(null);
  }

  async function handleSaveEdit(id: string) {
    if (!editDraft) return;
    const result = await updateEmployee(id, editDraft);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setExpandedId(null);
    setEditDraft(null);
    setError(null);
    refresh();
  }

  async function handleToggleActivo(id: string, activo: boolean) {
    const result = await setEmployeeActivo(id, activo);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setError(null);
    refresh();
  }

  async function handleAddVacationPeriod(employeeId: string) {
    const draft = vacationDraft[employeeId] ?? emptyVacationDraft();
    if (!draft.diasTotales || !draft.diasHabilitados || !draft.fechaVence) return;
    const result = await createVacationPeriod(employeeId, {
      anio: Number(draft.anio), diasTotales: Number(draft.diasTotales),
      diasHabilitados: Number(draft.diasHabilitados), fechaVence: draft.fechaVence, estatus: draft.estatus,
    });
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setVacationDraft((s) => ({ ...s, [employeeId]: emptyVacationDraft() }));
    setError(null);
    refresh();
  }

  async function handleRemoveVacationPeriod(id: string) {
    const result = await removeVacationPeriod(id);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setError(null);
    refresh();
  }

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-xl font-medium">Empleados</h1>

      <section className="bg-surface rounded-lg shadow-card p-6 space-y-3" aria-labelledby="reloj-titulo">
        <h2 id="reloj-titulo" className="font-medium text-sm">Reloj checador</h2>
        {clockError ? (
          <p className="text-sm text-danger">No se pudo leer el estado del reloj: {clockError}</p>
        ) : !clock ? (
          <p className="text-sm text-text-muted">Cargando…</p>
        ) : !clock.lastRunAt ? (
          <p className="text-sm text-text-muted">
            El conector del reloj todavía no se ha conectado. Mientras tanto, la asistencia solo llega por registro manual.
          </p>
        ) : (
          <>
            <p className="text-sm">
              Última sincronización: {formatFechaHora(clock.lastRunAt)}
              {clock.lastPunchAt ? <> · última checada: {formatFechaHora(clock.lastPunchAt)}</> : null}
            </p>
            {clock.sinEmpleado.length === 0 ? (
              <p className="text-xs text-text-muted">Todas las checadas corresponden a un empleado.</p>
            ) : (
              <div className="text-xs space-y-1">
                <p className="text-warning">
                  Hay checadas de IDs del reloj que no tiene ningún empleado. Captura el ID en reloj
                  en el empleado correspondiente y se aplicarán en la siguiente sincronización:
                </p>
                <ul className="list-disc pl-5">
                  {clock.sinEmpleado.map((u) => (
                    <li key={u.biostarUserId}>
                      ID {u.biostarUserId}: {u.checadas} checada{u.checadas === 1 ? "" : "s"}, la última el {formatFechaHora(u.ultima)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      <form onSubmit={handleCreate} className="bg-surface rounded-lg shadow-card p-6 space-y-4" noValidate>
        <h2 className="font-medium text-sm">Nuevo empleado</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <TextField
            label="Clave de nómina" hint="Vacío = siguiente libre"
            value={form.claveNomina} onChange={(v) => setForm((f) => ({ ...f, claveNomina: v }))}
          />
          <TextField
            label="ID en reloj" hint="El ID del empleado en BioStar; con él llegan sus checadas"
            value={form.relojId} onChange={(v) => setForm((f) => ({ ...f, relojId: v }))}
          />
          <TextField label="Nombre" value={form.nombre} onChange={(v) => setForm((f) => ({ ...f, nombre: v }))} required />
          <TextField label="Correo" type="email" value={form.correo} onChange={(v) => setForm((f) => ({ ...f, correo: v }))} required />
          <TextField label="Puesto" value={form.puesto} onChange={(v) => setForm((f) => ({ ...f, puesto: v }))} />
          <TextField label="Área" value={form.area} onChange={(v) => setForm((f) => ({ ...f, area: v }))} />
          <TextField label="Fecha de ingreso" type="date" value={form.fechaIngreso} onChange={(v) => setForm((f) => ({ ...f, fechaIngreso: v }))} required />
          <SelectField
            label="Departamento"
            options={departmentOptions}
            value={form.departmentId ?? ""}
            placeholder="Selecciona un departamento"
            required
            onChange={(e) => setForm((f) => ({ ...f, departmentId: e.target.value || null }))}
          />
          <SelectField
            label="Rol"
            options={roleOptions}
            value={form.role}
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}
          />
        </div>
        <Button type="submit">Agregar empleado</Button>
      </form>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      <div className="bg-surface rounded-lg shadow-card divide-y divide-border">
        {employees.map((emp) => {
          const expanded = expandedId === emp.id;
          const deptName = departments.find((d) => d.id === emp.departmentId)?.nombre ?? "Sin asignar";
          return (
            <div key={emp.id} className={`px-6 py-4 space-y-4 ${emp.activo ? "" : "opacity-50"}`}>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-sm">{emp.nombre}</p>
                  <p className="text-xs text-text-muted">
                    Nómina {emp.claveNomina || "—"} · Reloj {emp.relojId || "—"} ·{emp.puesto || "Sin puesto"} · {deptName} · {ROLE_LABELS[emp.role]}
                    {emp.activo ? "" : " · Inactivo"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => startEdit(emp.id, {
                      claveNomina: emp.claveNomina, relojId: emp.relojId, nombre: emp.nombre, correo: emp.correo, puesto: emp.puesto,
                      area: emp.area, fechaIngreso: emp.fechaIngreso, departmentId: emp.departmentId, role: emp.role,
                    })}
                  >
                    {expanded ? "Cancelar" : "Editar"}
                  </Button>
                  {emp.activo ? (
                    <Button size="sm" variant="danger" onClick={() => handleToggleActivo(emp.id, false)}>
                      Desactivar
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => handleToggleActivo(emp.id, true)}>
                      Reactivar
                    </Button>
                  )}
                </div>
              </div>

              {expanded && editDraft ? (
                <div className="rounded-md bg-bg p-4 space-y-4">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <TextField
                      label="Clave de nómina" value={editDraft.claveNomina}
                      onChange={(v) => setEditDraft((d) => d && { ...d, claveNomina: v })}
                    />
                    <TextField
                      label="ID en reloj" value={editDraft.relojId}
                      onChange={(v) => setEditDraft((d) => d && { ...d, relojId: v })}
                    />
                    <TextField label="Nombre" value={editDraft.nombre} onChange={(v) => setEditDraft((d) => d && { ...d, nombre: v })} required />
                    <TextField label="Correo" type="email" value={editDraft.correo} onChange={(v) => setEditDraft((d) => d && { ...d, correo: v })} required />
                    <TextField label="Puesto" value={editDraft.puesto} onChange={(v) => setEditDraft((d) => d && { ...d, puesto: v })} />
                    <TextField label="Área" value={editDraft.area} onChange={(v) => setEditDraft((d) => d && { ...d, area: v })} />
                    <TextField label="Fecha de ingreso" type="date" value={editDraft.fechaIngreso} onChange={(v) => setEditDraft((d) => d && { ...d, fechaIngreso: v })} required />
                    <SelectField
                      label="Departamento"
                      options={departmentOptions}
                      value={editDraft.departmentId ?? ""}
                      placeholder="Sin departamento"
                      onChange={(e) => setEditDraft((d) => d && { ...d, departmentId: e.target.value || null })}
                    />
                    <SelectField
                      label="Rol"
                      options={roleOptions}
                      value={editDraft.role}
                      onChange={(e) => setEditDraft((d) => d && { ...d, role: e.target.value as Role })}
                    />
                  </div>
                  <Button size="sm" onClick={() => handleSaveEdit(emp.id)}>Guardar cambios</Button>

                  <div className="border-t border-border pt-4 space-y-3">
                    <h3 className="font-medium text-sm">Períodos de vacaciones</h3>
                    {(() => {
                      const sugerido = suggestVacationPeriod(emp.fechaIngreso, listVacationPeriods(emp.id));
                      if (!sugerido) return null;
                      return (
                        <div className="flex items-center justify-between gap-4 text-xs bg-bg rounded-md px-3 py-2">
                          <span>Falta el período {sugerido.anio} ({sugerido.dias} días por antigüedad, LFT).</span>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setVacationDraft((s) => ({
                              ...s,
                              [emp.id]: {
                                anio: String(sugerido.anio), diasTotales: String(sugerido.dias),
                                diasHabilitados: String(sugerido.dias), fechaVence: sugerido.fechaVence, estatus: "habilitado",
                              },
                            }))}
                          >
                            Calcular sugerido (LFT)
                          </Button>
                        </div>
                      );
                    })()}
                    {listVacationPeriods(emp.id).map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-4 text-xs bg-surface rounded-md px-3 py-2">
                        <span>
                          {p.anio} · {p.diasHabilitados - p.diasDisfrutados} disponibles de {p.diasTotales} totales ·
                          {" "}vence {p.fechaVence} ·{" "}
                          {esPeriodoVigente(p) ? estatusOptions.find((o) => o.value === p.estatus)?.label : "Vencido"}
                        </span>
                        <Button size="sm" variant="danger" onClick={() => handleRemoveVacationPeriod(p.id)}>Quitar</Button>
                      </div>
                    ))}
                    {(() => {
                      const draft = vacationDraft[emp.id] ?? emptyVacationDraft();
                      const setDraft = (patch: Partial<VacationDraft>) =>
                        setVacationDraft((s) => ({ ...s, [emp.id]: { ...draft, ...patch } }));
                      return (
                        <div className="grid sm:grid-cols-2 gap-3">
                          <TextField label="Año" type="number" value={draft.anio} onChange={(v) => setDraft({ anio: v })} />
                          <TextField label="Días totales" type="number" value={draft.diasTotales} onChange={(v) => setDraft({ diasTotales: v })} />
                          <TextField label="Días habilitados" type="number" value={draft.diasHabilitados} onChange={(v) => setDraft({ diasHabilitados: v })} />
                          <TextField label="Vence" type="date" value={draft.fechaVence} onChange={(v) => setDraft({ fechaVence: v })} />
                          <SelectField
                            label="Estatus"
                            options={estatusOptions}
                            value={draft.estatus}
                            onChange={(e) => setDraft({ estatus: e.target.value as VacationPeriod["estatus"] })}
                          />
                          <div className="flex items-end">
                            <Button size="sm" variant="secondary" onClick={() => handleAddVacationPeriod(emp.id)}>
                              Agregar período
                            </Button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
