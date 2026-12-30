import { useState } from "react";
import { Link } from "react-router-dom";
import { Airplane, ClipboardText, Laptop, XCircle, type Icon as PhosphorIcon } from "@phosphor-icons/react";
import { DigitalClock } from "../components/DigitalClock";
import { Button } from "../components/Button";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/Badge";
import {
  checkOut, esEntradaTardia, esSalidaAnticipada, findTodayPermissionRequestByTipo, getCurrentEmployee,
  getFirstApprover, getTodayAttendance, getTodayMealBreak, getVacationBalance, horasTrabajadas,
  listMyPermissionRequests, requestManualCheckIn,
} from "../lib/data";
import { capturarChecador } from "../lib/checador";

export function Inicio() {
  const me = getCurrentEmployee();
  const approver = getFirstApprover(me.id, "permisos");
  // Sin departamento, el aprobador de respaldo es el rh_admin más antiguo — que puede ser uno mismo.
  const quienAutoriza = approver?.id === me.id
    ? "tú, desde Permisos y autorizaciones"
    : approver ? `tu supervisor, ${approver.nombre}` : "tu supervisor";
  const [attendance, setAttendance] = useState(() => getTodayAttendance(me.id));
  const balance = getVacationBalance(me.id);
  const myPermisos = listMyPermissionRequests(me.id);
  const activeCount = myPermisos.filter((p) => p.estatus === "pendiente").length;
  const entradaPendiente = attendance?.origenEntrada === "manual" && attendance.estatusEntrada === "pendiente";
  const entradaTardia = esEntradaTardia(attendance?.horaEntrada ?? "");
  const permisoTardia = entradaTardia ? findTodayPermissionRequestByTipo(me.id, "entrada_tardia") : null;
  const salidaAnticipada = esSalidaAnticipada(attendance?.horaSalida ?? "");
  const permisoSalida = salidaAnticipada ? findTodayPermissionRequestByTipo(me.id, "salida_anticipada") : null;
  const horas = horasTrabajadas(attendance, getTodayMealBreak(me.id));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-medium first-letter:uppercase">
          {new Date().toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })}
        </h1>
        <p className="text-text-muted text-sm mt-1">Hola, {me.nombre.split(" ")[0]} · jornada de 8:30 a 17:30</p>
      </header>

      <section className="bg-surface rounded-lg shadow-card p-6">
        <h2 className="font-medium mb-4">Registro de asistencia</h2>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[auto_minmax(0,1fr)_minmax(220px,auto)]">
          <DigitalClock />
          <div className="grid auto-cols-fr grid-flow-col gap-3">
            <Marca label="Entrada" value={attendance?.horaEntrada} fuera={entradaTardia} />
            <Marca label="Salida" value={attendance?.horaSalida} fuera={salidaAnticipada} />
            {horas != null ? <Marca label="Horas" value={horas.toFixed(1)} /> : null}
          </div>
          {attendance?.horaSalida ? (
            <Button variant="secondary" size="lg" className="w-full xl:h-full" disabled>Jornada cerrada</Button>
          ) : entradaPendiente ? (
            <Button variant="secondary" size="lg" className="w-full xl:h-full" disabled>Pendiente de autorización</Button>
          ) : attendance ? (
            <Button
              variant="primary" size="lg" className="w-full xl:h-full"
              onClick={async () => setAttendance(await checkOut(me.id, await capturarChecador(me.id)))}
            >
              Registrar salida
            </Button>
          ) : (
            <Button
              variant="primary" size="lg" className="w-full xl:h-full"
              onClick={async () => setAttendance(await requestManualCheckIn(me.id, await capturarChecador(me.id)))}
            >
              Registrar entrada manual
            </Button>
          )}
        </div>
        {!attendance ? (
          <p className="text-xs text-text-muted mt-3">
            Tu entrada normalmente la registra el reloj checador. Si no marcaste ahí, puedes
            registrarla aquí, pero queda pendiente de autorización. Autoriza: {quienAutoriza}.
          </p>
        ) : null}
        {entradaPendiente ? (
          <p className="text-xs text-text-muted mt-3">
            Registro manual pendiente de autorización. Autoriza: {quienAutoriza}. Tu salida
            se habilita cuando se autorice.
          </p>
        ) : null}
        {entradaTardia ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {permisoTardia ? (
              <>
                <span className="text-text-muted">
                  Entrada tardía — recuperará a las {permisoTardia.horaCompensacion ?? "—"}:
                </span>
                <StatusBadge status={permisoTardia.estatus} />
              </>
            ) : (
              <>
                <span className="text-warning font-medium">
                  Tu entrada fue tardía y necesita permiso. Autoriza: {quienAutoriza}
                </span>
                <Link
                  to="/operacion/permisos/nuevo?tipo=entrada_tardia"
                  className="underline text-accent hover:no-underline"
                >
                  Solicitar permiso de entrada tardía
                </Link>
              </>
            )}
          </div>
        ) : null}
        {salidaAnticipada ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {permisoSalida ? (
              <>
                <span className="text-text-muted">
                  Salida anticipada — recuperará a las {permisoSalida.horaCompensacion ?? "—"}:
                </span>
                <StatusBadge status={permisoSalida.estatus} />
              </>
            ) : (
              <>
                <span className="text-warning font-medium">
                  Tu salida fue anticipada y necesita permiso. Autoriza: {quienAutoriza}
                </span>
                <Link
                  to="/operacion/permisos/nuevo?tipo=salida_anticipada"
                  className="underline text-accent hover:no-underline"
                >
                  Solicitar permiso de salida anticipada
                </Link>
              </>
            )}
          </div>
        ) : null}
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <StatCard
          label="Vacaciones disponibles" value={balance.saldo} sub={`Días de ${balance.total} totales`}
          progress={balance.total > 0 ? balance.saldo / balance.total : 0}
        />
        <StatCard label="Mis solicitudes activas" value={activeCount} sub="En proceso de aprobación" />
        <div className="rounded-lg shadow-card bg-surface p-5 flex flex-col gap-2">
          <p className="text-sm text-text-muted">Tu perfil</p>
          <p className="font-medium">{me.puesto}</p>
          <p className="text-xs text-text-muted">{me.area}</p>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-surface rounded-lg shadow-card p-6">
          <h2 className="font-medium mb-4">Mis solicitudes recientes</h2>
          {myPermisos.length === 0 ? (
            <p className="text-text-muted text-sm">Todavía no tienes solicitudes.</p>
          ) : (
            <ul className="divide-y divide-border">
              {myPermisos.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-[13px]">Permiso · {p.fechaInicio}</p>
                    <p className="mt-0.5 text-xs text-text-muted">
                      Seguimiento {p.seguimiento.stepNumber}/{p.seguimiento.totalSteps} ·{" "}
                      {Math.round((p.seguimiento.stepNumber / p.seguimiento.totalSteps) * 100)}%
                    </p>
                  </div>
                  <StatusBadge status={p.estatus} />
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-surface rounded-lg shadow-card p-6">
          <h2 className="font-medium mb-4">Acciones rápidas</h2>
          <div className="grid grid-cols-2 gap-3">
            <QuickAction to="/operacion/vacaciones" label="Vacaciones" icon={Airplane} />
            <QuickAction to="/operacion/permisos/nuevo" label="Permisos" icon={ClipboardText} />
            <QuickAction to="/operacion/home-office" label="Home office" icon={Laptop} />
            <QuickAction to="/operacion/vacaciones/cancelacion" label="Cancelar" icon={XCircle} />
          </div>
        </div>
      </section>
    </div>
  );
}

function QuickAction({
  to, label, icon: Icon,
}: { to: string; label: string; icon: PhosphorIcon }) {
  return (
    <Link
      to={to}
      className="flex flex-col items-center justify-center gap-2 rounded-md bg-bg py-5 text-sm font-medium text-text hover:bg-border transition-colors"
    >
      <Icon size={18} className="text-accent" />
      {label}
    </Link>
  );
}

/** Una hora marcada, en los mismos dígitos de 7 segmentos del reloj checador. */
function Marca({ label, value, fuera }: { label: string; value?: string | null; fuera?: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md bg-bg px-2 py-2 text-center">
      <p className="text-xs text-text-muted">{label}</p>
      <p className={`font-digital text-lg mt-1 ${fuera ? "text-warning" : "text-text"}`}>{value || "--:--"}</p>
    </div>
  );
}
