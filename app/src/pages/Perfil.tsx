import { useCallback, useEffect, useState } from "react";
import { Fingerprint, Plus, Trash } from "@phosphor-icons/react";
import { Button } from "../components/Button";
import { FileField } from "../components/FormField";
import { useAuth } from "../contexts/AuthContext";
import {
  ROLE_LABELS, getCurrentEmployee, getFirstApprover, getVacationBalance, listDepartments, setEmployeeFirma,
} from "../lib/data";
import { passkeyErrorMessage, passkeysSupported } from "../lib/passkeys";
import { getSignedUrl, uploadFirma } from "../lib/storage";
import { supabase } from "../lib/supabase";

interface Passkey { id: string; friendly_name?: string; created_at: string; last_used_at?: string }

const formatearFecha = (iso: string) => new Date(iso).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });

const laboralFields: { label: string; value: (e: ReturnType<typeof getCurrentEmployee>) => string }[] = [
  { label: "Clave / Nómina", value: (e) => e.claveNomina },
  { label: "Correo", value: (e) => e.correo },
  { label: "Fecha de ingreso", value: (e) => e.fechaIngreso },
  { label: "Departamento", value: (e) => listDepartments().find((d) => d.id === e.departmentId)?.nombre ?? "Sin asignar" },
  { label: "Área", value: (e) => e.area },
  { label: "Puesto", value: (e) => e.puesto },
  { label: "Turno", value: (e) => e.turno },
  { label: "Rol", value: (e) => ROLE_LABELS[e.role] },
  { label: "Aprueba permisos (1er paso)", value: (e) => getFirstApprover(e.id, "permisos")?.nombre ?? "Sin asignar" },
  { label: "Aprueba vacaciones (1er paso)", value: (e) => getFirstApprover(e.id, "vacaciones")?.nombre ?? "Sin asignar" },
];

export function Perfil() {
  const me = getCurrentEmployee();
  const balance = getVacationBalance(me.id);
  const { registerPasskey } = useAuth();
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [passkeysCargando, setPasskeysCargando] = useState(true);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [passkeyNotice, setPasskeyNotice] = useState<string | null>(null);
  const passkeysOk = passkeysSupported();
  const [firma, setFirma] = useState<File | null>(null);
  const [firmaError, setFirmaError] = useState<string | null>(null);
  const [firmaGuardada, setFirmaGuardada] = useState(false);
  const [guardando, setGuardando] = useState(false);
  // El bucket "firmas" es privado: lo que vive en me.firmaUrl es la ruta
  // del objeto, no una URL usable -- hay que resolverla a una URL firmada
  // para poder mostrarla en el <img>.
  const [firmaPreviewUrl, setFirmaPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    if (me.firmaUrl) {
      getSignedUrl("firmas", me.firmaUrl).then((url) => { if (vigente) setFirmaPreviewUrl(url); });
    } else {
      setFirmaPreviewUrl(null);
    }
    return () => { vigente = false; };
  }, [me.firmaUrl]);

  const cargarPasskeys = useCallback(async () => {
    setPasskeysCargando(true);
    const { data, error } = await supabase.auth.passkey.list();
    if (error) setPasskeyError(passkeyErrorMessage(error));
    else setPasskeys(data ?? []);
    setPasskeysCargando(false);
  }, []);

  useEffect(() => {
    void cargarPasskeys();
  }, [cargarPasskeys]);

  async function handleAgregarPasskey() {
    setPasskeyBusy(true);
    setPasskeyError(null);
    setPasskeyNotice(null);
    const { error } = await registerPasskey();
    if (error) setPasskeyError(error);
    else {
      setPasskeyNotice("Passkey agregada. La próxima vez usa \"Entrar con llave de acceso\" en el login.");
      await cargarPasskeys();
    }
    setPasskeyBusy(false);
  }

  async function handleEliminarPasskey(passkeyId: string) {
    setPasskeyBusy(true);
    setPasskeyError(null);
    setPasskeyNotice(null);
    const { error } = await supabase.auth.passkey.delete({ passkeyId });
    if (error) setPasskeyError(passkeyErrorMessage(error));
    else await cargarPasskeys();
    setPasskeyBusy(false);
  }

  function handleFirma(file: File | null) {
    setFirmaError(null);
    setFirmaGuardada(false);
    if (file && file.type !== "image/png") {
      setFirmaError("Solo se aceptan imágenes PNG.");
      return;
    }
    if (file && file.size > 500 * 1024) {
      setFirmaError("El archivo supera 500 KB.");
      return;
    }
    setFirma(file);
  }

  async function handleGuardarFirma() {
    if (!firma) return;
    setGuardando(true);
    try {
      const path = await uploadFirma(me.id, firma);
      const result = await setEmployeeFirma(me.id, path);
      if (!result.ok) {
        setFirmaError(result.reason);
        return;
      }
      setFirmaError(null);
      setFirmaGuardada(true);
      setFirma(null);
    } catch {
      setFirmaError("No se pudo subir la firma. Intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="bg-surface rounded-lg shadow-card p-6 flex items-center gap-4">
        <div className="h-[56px] w-[56px] rounded-full bg-accent text-accent-on flex items-center justify-center text-xl font-medium">
          {me.nombre[0]}
        </div>
        <div>
          <h1 className="text-xl font-medium">{me.nombre}</h1>
          <p className="text-sm text-text-muted">{[me.puesto, me.area].filter(Boolean).join(" · ")}</p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-surface rounded-lg shadow-card p-6">
          <h2 className="font-medium mb-4">Información laboral</h2>
          <dl className="divide-y divide-border text-sm">
            {laboralFields.map((f) => (
              <div key={f.label} className="flex justify-between py-2">
                <dt className="text-text-muted">{f.label}</dt>
                <dd className="font-medium">{f.value(me)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="bg-surface rounded-lg shadow-card p-6">
          <h2 className="font-medium mb-4">Historial de vacaciones</h2>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <Stat label="Días totales" value={balance.total} />
            <Stat label="Saldo disponible" value={balance.saldo} accent />
          </div>
          {balance.periods.map((p) => (
            <div key={p.id} className="rounded-md bg-bg p-3 text-sm flex justify-between">
              <span>Año {p.anio}</span>
              <span className="text-text-muted">vence {p.fechaVence}</span>
            </div>
          ))}
        </section>

        <section className="bg-surface rounded-lg shadow-card p-6">
          <h2 className="font-medium mb-4">Firma electrónica</h2>
          <div className="border border-dashed border-border-input rounded-md h-28 flex items-center justify-center text-text-muted text-sm mb-4 overflow-hidden">
            {firma ? (
              firma.name
            ) : firmaPreviewUrl ? (
              <img src={firmaPreviewUrl} alt="Firma registrada" className="max-h-24 max-w-full object-contain" />
            ) : (
              "Sin firma registrada"
            )}
          </div>
          <FileField label="Cargar nueva firma (PNG, máx. 500 KB)" accept="image/png" onChange={handleFirma} error={firmaError ?? undefined} />
          <Button size="sm" className="mt-3" disabled={!firma || guardando} onClick={handleGuardarFirma}>
            {guardando ? "Guardando…" : "Guardar firma"}
          </Button>
          {firmaGuardada ? <p className="text-xs text-success mt-2">Firma guardada.</p> : null}
        </section>

        <section className="bg-surface rounded-lg shadow-card p-6">
          <h2 className="font-medium mb-1">Llaves de acceso (passkeys)</h2>
          <p className="text-xs text-text-muted mb-4">
            Entra con tu huella, rostro, PIN o teléfono en vez de tu contraseña.
          </p>

          {!passkeysOk ? <p className="text-xs text-danger mb-3">Este navegador no soporta passkeys.</p> : null}
          {passkeyError ? <p role="alert" className="text-xs text-danger mb-3">{passkeyError}</p> : null}
          {passkeyNotice ? <p role="status" className="text-xs text-success mb-3">{passkeyNotice}</p> : null}

          {passkeysCargando ? (
            <div className="h-12 rounded-md bg-bg animate-pulse" />
          ) : passkeys.length === 0 ? (
            <p className="rounded-md border border-dashed border-border-input px-4 py-5 text-center text-sm text-text-muted">
              Todavía no tienes ninguna passkey registrada.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {passkeys.map((pk) => (
                <li key={pk.id} className="flex items-center gap-3 px-3 py-2.5">
                  <Fingerprint size={18} className="shrink-0 text-text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-text">{pk.friendly_name || "Passkey"}</span>
                    <span className="block text-xs text-text-muted">
                      Agregada {formatearFecha(pk.created_at)}
                      {pk.last_used_at ? `, usada por última vez ${formatearFecha(pk.last_used_at)}` : ", sin usar todavía"}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleEliminarPasskey(pk.id)}
                    disabled={passkeyBusy}
                    className="text-text-muted hover:text-danger disabled:opacity-50"
                    aria-label={`Eliminar ${pk.friendly_name || "passkey"}`}
                  >
                    <Trash size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <Button size="sm" variant="secondary" className="mt-3" icon={<Plus size={14} />} disabled={passkeyBusy || !passkeysOk} onClick={handleAgregarPasskey}>
            Agregar passkey
          </Button>
        </section>

        <section className="bg-surface rounded-lg shadow-card p-6">
          <h2 className="font-medium mb-1">Verificación en dos pasos</h2>
          <p className="text-xs text-text-muted mb-4">
            Todavía no está disponible. Mientras tanto, una passkey es la
            forma más segura de entrar.
          </p>
          <div className="space-y-2">
            <Button variant="secondary" size="sm" disabled title="Pendiente de implementar en el backend">
              Configurar con código QR
            </Button>
            <Button variant="secondary" size="sm" disabled title="Pendiente de implementar en el backend">
              Activar por correo
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div>
      <p className="text-sm text-text-muted">{label}</p>
      <p className={`text-xl font-medium tabular-nums mt-1 ${accent ? "text-accent" : ""}`}>{value}</p>
    </div>
  );
}
