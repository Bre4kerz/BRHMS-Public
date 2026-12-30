import { FormEvent, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "../components/Button";
import { FileField, SelectField, TextAreaField, TextField } from "../components/FormField";
import { createPermissionRequest, getCurrentEmployee, getFirstApprover, getTodayAttendance, listMotivosByTipo, salidaParaCumplirJornada } from "../lib/data";
import { uploadEvidencia } from "../lib/storage";
import type { PermisoTipo } from "../lib/types";
import { today } from "../lib/fecha";


const tipoOptions: { value: PermisoTipo; label: string }[] = [
  { value: "con_goce", label: "Permisos con goce" },
  { value: "sin_goce", label: "Permisos sin goce" },
  { value: "incapacidad", label: "Incapacidades" },
  { value: "entrada_tardia", label: "Entrada tardía" },
  { value: "salida_anticipada", label: "Salida anticipada" },
];

export function SolicitudPermisosNuevo() {
  const me = getCurrentEmployee();
  const approver = getFirstApprover(me.id, "permisos");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const tipoInicial = params.get("tipo") as PermisoTipo | null;

  const [tipo, setTipo] = useState<PermisoTipo | "">(tipoInicial ?? "");
  const esEntradaTardia = tipo === "entrada_tardia";
  const esSalidaAnticipada = tipo === "salida_anticipada";
  const requiereCompensacion = esEntradaTardia || esSalidaAnticipada;
  const horaLlegada = esEntradaTardia ? getTodayAttendance(me.id)?.horaEntrada ?? null : null;
  const horaSalida = esSalidaAnticipada ? getTodayAttendance(me.id)?.horaSalida ?? null : null;
  const [motivoId, setMotivoId] = useState("");
  const tipoFechaFija = (t: PermisoTipo | null) => t === "entrada_tardia" || t === "salida_anticipada";
  const [fechaInicio, setFechaInicio] = useState(tipoFechaFija(tipoInicial) ? today() : "");
  const [fechaFin, setFechaFin] = useState(tipoFechaFija(tipoInicial) ? today() : "");
  const [comentarios, setComentarios] = useState("");
  const [evidencia, setEvidencia] = useState<File | null>(null);
  // Entrada tardía: se sugiere la salida que cubre la jornada completa desde la llegada (editable).
  const salidaSugerida = () => {
    const llegada = getTodayAttendance(me.id)?.horaEntrada;
    return llegada ? salidaParaCumplirJornada(llegada) : "";
  };
  const [horaCompensacion, setHoraCompensacion] = useState(() => (tipoInicial === "entrada_tardia" ? salidaSugerida() : ""));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const motivoOptions = useMemo(
    () => (tipo ? listMotivosByTipo(tipo).map((m) => ({ value: m.id, label: m.motivo })) : []),
    [tipo],
  );
  const motivoRequiereEvidencia = useMemo(
    () => (tipo ? listMotivosByTipo(tipo).find((m) => m.id === motivoId)?.requiereEvidencia : false),
    [tipo, motivoId],
  );

  function handleTipoChange(value: string) {
    setTipo(value as PermisoTipo);
    setMotivoId(""); // el motivo depende del tipo: se reinicia al cambiar
    setHoraCompensacion(value === "entrada_tardia" ? salidaSugerida() : "");
    if (tipoFechaFija(value as PermisoTipo)) {
      setFechaInicio(today());
      setFechaFin(today());
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!tipo || !motivoId || !fechaInicio || !fechaFin) {
      setError("Completa tipo, motivo y fechas antes de guardar.");
      return;
    }
    if (fechaFin < fechaInicio) {
      setError("La fecha final no puede ser anterior a la fecha de inicio.");
      return;
    }
    if (motivoRequiereEvidencia && !evidencia) {
      setError("Este motivo requiere adjuntar evidencia.");
      return;
    }
    if (requiereCompensacion && !horaCompensacion) {
      setError("Indica a qué hora recuperarás el tiempo.");
      return;
    }
    setEnviando(true);
    try {
      const evidenciaNombre = evidencia ? await uploadEvidencia(me.id, evidencia) : null;
      await createPermissionRequest({
        employeeId: me.id,
        tipo,
        motivoId,
        fechaInicio,
        fechaFin,
        comentarios,
        evidenciaNombre,
        horaCompensacion: requiereCompensacion ? horaCompensacion : null,
      });
      setSaved(true);
      setTimeout(() => navigate("/operacion/permisos"), 700);
    } catch {
      setError("No se pudo guardar la solicitud. Intenta de nuevo.");
      setEnviando(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-medium">Solicitud de permisos</h1>
      <form onSubmit={handleSubmit} className="bg-surface rounded-lg shadow-card p-6 space-y-5" noValidate>
        <div className="grid sm:grid-cols-2 gap-4">
          <SelectField
            label="Tipo de permiso"
            options={tipoOptions}
            value={tipo}
            placeholder="Seleccione un tipo..."
            onChange={(e) => handleTipoChange(e.target.value)}
            required
          />
          <SelectField
            label="Motivo"
            options={motivoOptions}
            value={motivoId}
            placeholder={tipo ? "Seleccione un motivo..." : "Elige primero un tipo"}
            onChange={(e) => setMotivoId(e.target.value)}
            disabled={!tipo}
            required
          />
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <TextField label="Fecha de inicio" type="date" value={fechaInicio} onChange={setFechaInicio} required disabled={requiereCompensacion} />
          <TextField label="Fecha de fin" type="date" value={fechaFin} onChange={setFechaFin} required disabled={requiereCompensacion} />
        </div>

        {requiereCompensacion ? (
          <div className="grid sm:grid-cols-2 gap-4 items-start">
            <div>
              <p className="text-sm text-text mb-1">{esEntradaTardia ? "Hora de llegada" : "Hora de salida"}</p>
              <p className="rounded-sm border border-border-input bg-bg px-3 py-2 text-sm text-text-muted">
                {(esEntradaTardia ? horaLlegada : horaSalida) ?? "—"}
              </p>
            </div>
            <TextField
              label="Recuperaré el tiempo saliendo a las"
              type="time"
              value={horaCompensacion}
              onChange={setHoraCompensacion}
              hint={esEntradaTardia && horaLlegada ? "Calculada para cubrir tus 9 h desde la llegada; puedes cambiarla" : undefined}
              required
            />
          </div>
        ) : null}

        <TextAreaField
          label="Comentarios"
          value={comentarios}
          onChange={(e) => setComentarios(e.target.value)}
        />

        <FileField
          label={`Evidencia (PDF o imagen)${motivoRequiereEvidencia ? " — requerida para este motivo" : " — opcional"}`}
          accept=".pdf,image/*"
          onChange={setEvidencia}
        />

        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        {saved ? (
          <p role="status" className="text-sm text-success">
            Solicitud enviada a tu supervisor{approver ? `, ${approver.nombre},` : ""} para autorización.
          </p>
        ) : null}

        <div className="flex justify-between pt-2">
          <Button type="button" variant="secondary" onClick={() => navigate("/operacion/permisos")}>
            Regresar
          </Button>
          <Button type="submit" disabled={saved || enviando}>{enviando ? "Guardando…" : "Guardar"}</Button>
        </div>
      </form>
    </div>
  );
}
