// Siembra 4 cuentas reales (auth.users + employees vinculados), 4
// departamentos con sus cadenas de aprobación y un periodo de vacaciones
// habilitado cada uno. Usa la service-role key -- nunca correr esto
// contra un proyecto que no sea el propio de desarrollo.
//
// Uso: node --env-file=.env scripts/seed.mjs
import { createClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

const url = process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Faltan VITE_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno (.env).");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

function randomPassword() {
  return crypto.randomBytes(9).toString("base64url") + "!A1";
}

async function upsertDepartment(nombre) {
  const { data: existing } = await supabase.from("departments").select("id").eq("nombre", nombre).maybeSingle();
  if (existing) return existing.id;
  const { data, error } = await supabase.from("departments").insert({ nombre }).select("id").single();
  if (error) throw error;
  return data.id;
}

async function createAccount({ nombre, correo, puesto, area, departmentId, role }) {
  const { data: existingEmp } = await supabase.from("employees").select("id, user_id").eq("correo", correo).maybeSingle();
  if (existingEmp?.user_id) {
    console.log(`Ya existe cuenta vinculada para ${correo}, se omite.`);
    return existingEmp.id;
  }

  const password = randomPassword();
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email: correo,
    password,
    email_confirm: true,
  });
  if (authError) throw authError;

  // El trigger hr_link_new_auth_user solo vincula una fila de employees que
  // YA exista sin user_id -- si todavía no hay fila, la creamos directo con
  // user_id puesto (equivalente, mismo resultado que si RH la hubiera dado
  // de alta primero y la persona se registrara después).
  let employeeId = existingEmp?.id;
  if (employeeId) {
    await supabase.from("employees").update({ user_id: authUser.user.id }).eq("id", employeeId);
  } else {
    const { data: emp, error: empError } = await supabase
      .from("employees")
      .insert({ user_id: authUser.user.id, nombre, correo, puesto, area, department_id: departmentId, role })
      .select("id")
      .single();
    if (empError) throw empError;
    employeeId = emp.id;
  }

  console.log(`${nombre} <${correo}> — contraseña temporal: ${password}`);
  return employeeId;
}

async function ensureVacationPeriod(employeeId) {
  const anio = new Date().getFullYear();
  const { data: existing } = await supabase
    .from("vacation_periods").select("id").eq("employee_id", employeeId).eq("anio", anio).maybeSingle();
  if (existing) return;
  await supabase.from("vacation_periods").insert({
    employee_id: employeeId, anio, dias_totales: 12, dias_habilitados: 12, dias_disfrutados: 0,
    fecha_vence: `${anio}-12-31`, estatus: "habilitado",
  });
}

async function ensureChainStep(departmentId, flow, stepOrder, rol, employeeId) {
  const { data: existing } = await supabase
    .from("approval_chain_steps").select("id")
    .eq("department_id", departmentId).eq("flow", flow).eq("step_order", stepOrder).maybeSingle();
  if (existing) return;
  await supabase.from("approval_chain_steps").insert({ department_id: departmentId, flow, step_order: stepOrder, rol, employee_id: employeeId });
}

async function main() {
  const infraId = await upsertDepartment("Infraestructura");
  await upsertDepartment("Finanzas");
  await upsertDepartment("Operaciones");
  const rhId = await upsertDepartment("Recursos Humanos");

  // Mismos nombres/correos/puestos que el seed falso ya verificado en
  // data.ts (me/team/adminUser) -- para poder seguir probando con la
  // misma gente, ahora contra la base real.
  const danaId = await createAccount({
    nombre: "Dana Figueroa Reyes", correo: "dana.figueroa@tuempresa.example", puesto: "Coordinadora de Infraestructura",
    area: "Infraestructura", departmentId: infraId, role: "coordinador",
  });
  const ikerId = await createAccount({
    nombre: "Iker Montalvo Soto", correo: "iker.montalvo@tuempresa.example", puesto: "Analista de Soporte",
    area: "Infraestructura", departmentId: infraId, role: "empleado",
  });
  const renataId = await createAccount({
    nombre: "Renata Osorio Delgado", correo: "renata.osorio@tuempresa.example", puesto: "Analista de Soporte",
    area: "Infraestructura", departmentId: infraId, role: "empleado",
  });
  const valeriaId = await createAccount({
    nombre: "Valeria Noriega Campos", correo: "valeria.noriega@tuempresa.example", puesto: "RH Generalista",
    area: "Recursos Humanos", departmentId: rhId, role: "rh_admin",
  });

  for (const emp of [danaId, ikerId, renataId, valeriaId]) await ensureVacationPeriod(emp);

  // Infraestructura: permisos pasa por Dana (Supervisor) y luego Valeria
  // (Gerente); vacaciones igual, 2 pasos -- mismas cadenas que el seed
  // falso (data.ts líneas 84-91).
  await ensureChainStep(infraId, "permisos", 1, "Supervisor", danaId);
  await ensureChainStep(infraId, "permisos", 2, "Gerente", valeriaId);
  await ensureChainStep(infraId, "vacaciones", 1, "Gerente", danaId);
  await ensureChainStep(infraId, "vacaciones", 2, "Director", valeriaId);
  // Recursos Humanos: Valeria aprueba su propio departamento en 1 paso.
  await ensureChainStep(rhId, "permisos", 1, "RH", valeriaId);
  await ensureChainStep(rhId, "vacaciones", 1, "RH", valeriaId);
  // Finanzas/Operaciones quedan sin cadena configurada a propósito -- caen
  // al fallback de "RH" (Valeria) en hr_effective_chain, para poder probar
  // ese camino también.

  console.log("Seed completo.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
