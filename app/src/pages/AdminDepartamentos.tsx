import { FormEvent, useState } from "react";
import { Button } from "../components/Button";
import { SelectField, TextField } from "../components/FormField";
import {
  addApprovalStep, assignEmployeeToDepartment, createDepartment, deleteDepartment,
  listActiveEmployees, listAllEmployees, listDepartments, removeApprovalStep, removeEmployeeFromDepartment,
} from "../lib/data";
import type { Department, FlowType } from "../lib/types";

const flows: { flow: FlowType; label: string }[] = [
  { flow: "permisos", label: "Permisos" },
  { flow: "vacaciones", label: "Vacaciones" },
  { flow: "horas_extra", label: "Horas Extra" },
  { flow: "reposicion", label: "Reposición" },
  { flow: "home_office", label: "Home office" },
  { flow: "viaje", label: "Viaje" },
  { flow: "cancelacion_vacaciones", label: "Cancelación de vacaciones" },
];

export function AdminDepartamentos() {
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const [nombre, setNombre] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addSelection, setAddSelection] = useState<Record<string, string>>({});
  const [chainDraft, setChainDraft] = useState<Record<string, { rol: string; employeeId: string }>>({});

  const departments = listDepartments();
  // Lectura/visualización de nombres ya asignados: incluye inactivos (un
  // aprobador o miembro dado de baja no debe desaparecer de lo ya
  // configurado). Los selects de abajo para elegir a alguien nuevo usan
  // activeEmployees — no tiene sentido asignar algo nuevo a alguien inactivo.
  const employees = listAllEmployees();
  const activeEmployees = listActiveEmployees();

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    const result = await createDepartment(nombre);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setNombre("");
    setError(null);
    refresh();
  }

  async function handleDelete(id: string) {
    const result = await deleteDepartment(id);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setError(null);
    refresh();
  }

  async function handleAddEmployee(departmentId: string) {
    const employeeId = addSelection[departmentId];
    if (!employeeId) return;
    await assignEmployeeToDepartment(employeeId, departmentId);
    setAddSelection((s) => ({ ...s, [departmentId]: "" }));
    refresh();
  }

  async function handleRemoveEmployee(employeeId: string) {
    await removeEmployeeFromDepartment(employeeId);
    refresh();
  }

  function draftKey(departmentId: string, flow: FlowType) {
    return `${departmentId}:${flow}`;
  }

  async function handleAddStep(departmentId: string, flow: FlowType) {
    const key = draftKey(departmentId, flow);
    const draft = chainDraft[key];
    if (!draft?.employeeId) return;
    const result = await addApprovalStep(departmentId, flow, draft.rol, draft.employeeId);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setChainDraft((s) => ({ ...s, [key]: { rol: "", employeeId: "" } }));
    setError(null);
    refresh();
  }

  async function handleRemoveStep(departmentId: string, flow: FlowType, stepId: string) {
    await removeApprovalStep(departmentId, flow, stepId);
    refresh();
  }

  function renderChainEditor(dept: Department, flow: FlowType, label: string) {
    const key = draftKey(dept.id, flow);
    const draft = chainDraft[key] ?? { rol: "", employeeId: "" };
    const steps = dept.approvalChains[flow];
    return (
      <div key={flow} className="space-y-2">
        <p className="text-sm font-medium">Cadena de aprobación — {label}</p>
        {steps.length === 0 ? (
          <p className="text-sm text-text-muted">
            Sin pasos configurados — por ahora RH aprueba en un solo paso.
          </p>
        ) : (
          <ol className="space-y-1">
            {steps.map((s, i) => (
              <li key={s.id} className="flex items-center justify-between text-sm">
                <span>
                  {i + 1}. {s.rol}: {employees.find((e) => e.id === s.employeeId)?.nombre ?? "—"}
                </span>
                <Button size="sm" variant="danger" onClick={() => handleRemoveStep(dept.id, flow, s.id)}>
                  Quitar
                </Button>
              </li>
            ))}
          </ol>
        )}
        <div className="flex items-end gap-3">
          <div className="w-40">
            <TextField
              label="Rol"
              value={draft.rol}
              onChange={(v) => setChainDraft((s) => ({ ...s, [key]: { ...draft, rol: v } }))}
            />
          </div>
          <div className="flex-1">
            <SelectField
              label="Empleado"
              options={activeEmployees.map((e) => ({ value: e.id, label: e.nombre }))}
              value={draft.employeeId}
              placeholder="Seleccione un empleado..."
              onChange={(e) => setChainDraft((s) => ({ ...s, [key]: { ...draft, employeeId: e.target.value } }))}
            />
          </div>
          <Button size="sm" onClick={() => handleAddStep(dept.id, flow)} disabled={!draft.rol.trim() || !draft.employeeId}>
            Agregar paso
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-xl font-medium">Departamentos</h1>

      <form onSubmit={handleAdd} className="bg-surface rounded-lg shadow-card p-6 flex items-end gap-3" noValidate>
        <div className="min-w-0 flex-1">
          <TextField label="Nuevo departamento" value={nombre} onChange={setNombre} required />
        </div>
        <Button type="submit">Agregar</Button>
      </form>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}

      <div className="bg-surface rounded-lg shadow-card divide-y divide-border">
        {departments.length === 0 ? (
          <p className="text-sm text-text-muted p-6">No hay departamentos registrados.</p>
        ) : (
          departments.map((d) => {
            const miembros = employees.filter((e) => e.departmentId === d.id);
            const noMiembros = activeEmployees.filter((e) => e.departmentId !== d.id);
            const expanded = expandedId === d.id;
            return (
              <div key={d.id} className="px-6 py-4 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium text-sm">{d.nombre}</p>
                    <p className="text-xs text-text-muted">{miembros.length} empleado(s)</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Button size="sm" variant="secondary" onClick={() => setExpandedId(expanded ? null : d.id)}>
                      {expanded ? "Ocultar detalle" : "Ver detalle"}
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => handleDelete(d.id)}>
                      Eliminar
                    </Button>
                  </div>
                </div>

                {expanded ? (
                  <div className="rounded-md bg-bg p-4 space-y-5">
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Miembros</p>
                      {miembros.length === 0 ? (
                        <p className="text-sm text-text-muted">Sin empleados asignados.</p>
                      ) : (
                        <ul className="space-y-2">
                          {miembros.map((e) => (
                            <li key={e.id} className="flex items-center justify-between text-sm">
                              <span>{e.nombre}</span>
                              <Button size="sm" variant="danger" onClick={() => handleRemoveEmployee(e.id)}>
                                Quitar
                              </Button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex items-end gap-3">
                        <div className="flex-1">
                          <SelectField
                            label="Agregar empleado"
                            options={noMiembros.map((e) => ({ value: e.id, label: e.nombre }))}
                            value={addSelection[d.id] ?? ""}
                            placeholder="Seleccione un empleado..."
                            onChange={(e) => setAddSelection((s) => ({ ...s, [d.id]: e.target.value }))}
                          />
                        </div>
                        <Button size="sm" onClick={() => handleAddEmployee(d.id)} disabled={!addSelection[d.id]}>
                          Agregar
                        </Button>
                      </div>
                    </div>

                    {flows.map(({ flow, label }) => renderChainEditor(d, flow, label))}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
