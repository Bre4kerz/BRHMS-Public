// Genera el "formato de solicitud" en PDF, con las firmas ya agregadas del
// solicitante y de cada aprobador que la fue autorizando — mismo concepto
// que el formato impreso que firmaba cada quien en papel.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import logoUrl from "../assets/logo.png";
import { downloadBytes, displayNameFromEvidenciaPath } from "./storage";
import type {
  ApprovalHistoryEntry, HomeOfficeRequest, MakeupDayRequest, OvertimeRequest, PermissionRequest,
  TravelRequest, VacationCancellation, VacationRequest,
} from "./types";
import { today } from "./fecha";

interface FormatoCampo {
  label: string;
  value: string;
}

interface FormatoBase {
  titulo: string;
  folio: string;
  solicitanteNombre: string;
  solicitantePuesto: string;
  solicitanteFirmaUrl: string | null;
  fechaSolicitud: string;
  campos: FormatoCampo[];
  historial: ApprovalHistoryEntry[];
}

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 50;

async function fetchPngBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  return new Uint8Array(await res.arrayBuffer());
}

async function drawFirma(
  pdfDoc: PDFDocument, page: PDFPage, firmaUrl: string | null, x: number, y: number, font: PDFFont,
) {
  const boxWidth = 140;
  const boxHeight = 42;
  if (firmaUrl) {
    try {
      // firmaUrl es la ruta dentro del bucket privado "firmas" (ver
      // lib/storage.ts), no una URL usable directo -- se baja el archivo
      // con el cliente autenticado (RLS: la propia, o cualquiera si
      // rh_admin, que es quien siempre genera estos PDF).
      const bytes = await downloadBytes("firmas", firmaUrl);
      const png = await pdfDoc.embedPng(bytes);
      const scale = Math.min(boxWidth / png.width, boxHeight / png.height, 1);
      const w = png.width * scale;
      const h = png.height * scale;
      page.drawImage(png, { x: x + (boxWidth - w) / 2, y: y + (boxHeight - h) / 2, width: w, height: h });
      return;
    } catch {
      // cae al placeholder de abajo si la firma no existe o no es un PNG válido
    }
  }
  page.drawText("Sin firma registrada", { x, y: y + boxHeight / 2 - 4, size: 8, font, color: rgb(0.55, 0.55, 0.55) });
}

async function buildFormatoPdf(data: FormatoBase): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Encabezado: rectángulo oscuro + logo de BRHMS — el logo es claro,
  // pensado para fondo oscuro (como en el panel lateral), por eso el
  // rectángulo detrás en vez de inventar una variante del logo.
  const headerHeight = 60;
  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - headerHeight, width: PAGE_WIDTH, height: headerHeight, color: rgb(0.08, 0.09, 0.14) });
  try {
    const logo = await pdfDoc.embedPng(await fetchPngBytes(logoUrl));
    const logoHeight = 24;
    const logoWidth = (logo.width / logo.height) * logoHeight;
    page.drawImage(logo, { x: MARGIN, y: PAGE_HEIGHT - headerHeight / 2 - logoHeight / 2, width: logoWidth, height: logoHeight });
  } catch {
    // shortcut: si el logo no carga, el formato sigue siendo válido sin
    // él — no es un dato requerido del formato.
  }

  let y = PAGE_HEIGHT - headerHeight - 30;
  page.drawText(data.titulo, { x: MARGIN, y, size: 16, font: bold, color: rgb(0, 0, 0) });
  y -= 18;
  page.drawText(`Folio: ${data.folio}`, { x: MARGIN, y, size: 9, font, color: rgb(0.3, 0.3, 0.3) });
  page.drawText(`Generado: ${new Date().toLocaleString("es-MX")}`, { x: MARGIN + 250, y, size: 9, font, color: rgb(0.3, 0.3, 0.3) });

  y -= 26;
  page.drawText("Datos del solicitante", { x: MARGIN, y, size: 11, font: bold });
  y -= 16;
  page.drawText(`Nombre: ${data.solicitanteNombre}`, { x: MARGIN, y, size: 10, font });
  y -= 14;
  page.drawText(`Puesto: ${data.solicitantePuesto}`, { x: MARGIN, y, size: 10, font });
  y -= 14;
  page.drawText(`Fecha de solicitud: ${data.fechaSolicitud}`, { x: MARGIN, y, size: 10, font });

  y -= 26;
  page.drawText("Detalle de la solicitud", { x: MARGIN, y, size: 11, font: bold });
  y -= 16;
  for (const campo of data.campos) {
    page.drawText(`${campo.label}: ${campo.value}`, { x: MARGIN, y, size: 10, font });
    y -= 14;
  }

  y -= 20;
  page.drawText("Firmas", { x: MARGIN, y, size: 11, font: bold });

  const rowHeight = 55;
  const firmantes: { nombre: string; puesto: string; etiqueta: string; firmaUrl: string | null }[] = [
    { nombre: data.solicitanteNombre, puesto: data.solicitantePuesto, etiqueta: "Solicitante", firmaUrl: data.solicitanteFirmaUrl },
    ...data.historial.map((h) => ({
      nombre: h.approverNombre,
      puesto: h.approverPuesto,
      etiqueta: `${h.rol} — ${h.decision === "autorizada" ? "Autorizó" : "Rechazó"} el ${new Date(h.fecha).toLocaleDateString("es-MX")}`,
      firmaUrl: h.approverFirmaUrl,
    })),
  ];

  for (const firmante of firmantes) {
    y -= rowHeight;
    page.drawRectangle({
      x: MARGIN, y, width: PAGE_WIDTH - MARGIN * 2, height: rowHeight - 8,
      borderColor: rgb(0.8, 0.8, 0.8), borderWidth: 1,
    });
    page.drawText(firmante.nombre, { x: MARGIN + 8, y: y + rowHeight - 24, size: 10, font: bold });
    page.drawText(`${firmante.puesto} · ${firmante.etiqueta}`, { x: MARGIN + 8, y: y + rowHeight - 38, size: 8, font, color: rgb(0.4, 0.4, 0.4) });
    await drawFirma(pdfDoc, page, firmante.firmaUrl, PAGE_WIDTH - MARGIN - 150, y + 4, font);
  }

  return pdfDoc.save();
}
// shortcut: una sola página de tamaño fijo, sin paginación/overflow. Subir
// de nivel si una cadena crece más de ~6 pasos o una solicitud de horas
// extra lista más de ~10 empleados (se agotaría el espacio vertical).

export function downloadPdf(bytes: Uint8Array, filename: string): void {
  // shortcut: cast de BlobPart — lib.dom tipa Uint8Array.buffer como
  // ArrayBufferLike, Blob espera ArrayBuffer; en runtime siempre es uno.
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

const tipoPermisoLabels: Record<PermissionRequest["tipo"], string> = {
  con_goce: "Con goce",
  sin_goce: "Sin goce",
  incapacidad: "Incapacidad",
  entrada_tardia: "Entrada tardía",
  salida_anticipada: "Salida anticipada",
};

export function generatePermisoPdf(req: PermissionRequest): Promise<Uint8Array> {
  const campos: FormatoCampo[] = [
    { label: "Tipo", value: tipoPermisoLabels[req.tipo] },
    { label: "Fecha inicio", value: req.fechaInicio },
    { label: "Fecha fin", value: req.fechaFin },
    { label: "Comentarios", value: req.comentarios || "—" },
  ];
  if (req.horaCompensacion) campos.push({ label: "Recupera a las", value: req.horaCompensacion });
  if (req.evidenciaNombre) {
    campos.push({ label: "Evidencia adjunta", value: displayNameFromEvidenciaPath(req.evidenciaNombre) });
  }
  return buildFormatoPdf({
    titulo: "Formato de Solicitud de Permiso", folio: req.id,
    solicitanteNombre: req.solicitanteNombre, solicitantePuesto: req.solicitantePuesto,
    solicitanteFirmaUrl: req.solicitanteFirmaUrl, fechaSolicitud: req.fechaInicio,
    campos, historial: req.seguimiento.historial,
  });
}

export function generateVacacionPdf(req: VacationRequest): Promise<Uint8Array> {
  return buildFormatoPdf({
    titulo: "Formato de Solicitud de Vacaciones", folio: req.id,
    solicitanteNombre: req.solicitanteNombre, solicitantePuesto: req.solicitantePuesto,
    solicitanteFirmaUrl: req.solicitanteFirmaUrl, fechaSolicitud: req.fechaInicio,
    campos: [
      { label: "Fecha inicio", value: req.fechaInicio },
      { label: "Fecha fin", value: req.fechaFin },
      { label: "Días solicitados", value: String(req.cantidadDias) },
    ],
    historial: req.seguimiento.historial,
  });
}

export function generateCancelacionVacacionesPdf(req: VacationCancellation): Promise<Uint8Array> {
  return buildFormatoPdf({
    titulo: "Formato de Cancelación de Vacaciones", folio: req.id,
    solicitanteNombre: req.solicitanteNombre, solicitantePuesto: req.solicitantePuesto,
    solicitanteFirmaUrl: req.solicitanteFirmaUrl, fechaSolicitud: today(),
    campos: [{ label: "Días a cancelar", value: String(req.cantidadDias) }],
    historial: req.seguimiento.historial,
  });
}

export function generateHorasExtraPdf(req: OvertimeRequest): Promise<Uint8Array> {
  return buildFormatoPdf({
    titulo: "Formato de Solicitud de Horas Extra", folio: req.id,
    solicitanteNombre: req.solicitanteNombre, solicitantePuesto: req.solicitantePuesto,
    solicitanteFirmaUrl: req.solicitanteFirmaUrl, fechaSolicitud: req.fechaSolicitud,
    campos: [
      { label: "Origen", value: req.origen },
      { label: "Empleados", value: req.empleados.map((e) => `${e.nombre} (${e.horas}h)`).join(", ") },
    ],
    historial: req.seguimiento.historial,
  });
}

export function generateReposicionPdf(req: MakeupDayRequest): Promise<Uint8Array> {
  return buildFormatoPdf({
    titulo: "Formato de Solicitud de Reposición", folio: req.id,
    solicitanteNombre: req.solicitanteNombre, solicitantePuesto: req.solicitantePuesto,
    solicitanteFirmaUrl: req.solicitanteFirmaUrl, fechaSolicitud: req.diaAReponer,
    campos: [
      { label: "Día a reponer", value: req.diaAReponer },
      { label: "Día de reposición", value: req.diaReposicion },
    ],
    historial: req.seguimiento.historial,
  });
}

export function generateHomeOfficePdf(req: HomeOfficeRequest): Promise<Uint8Array> {
  return buildFormatoPdf({
    titulo: "Formato de Solicitud de Home Office", folio: req.id,
    solicitanteNombre: req.solicitanteNombre, solicitantePuesto: req.solicitantePuesto,
    solicitanteFirmaUrl: req.solicitanteFirmaUrl, fechaSolicitud: req.diaHomeOffice,
    campos: [{ label: "Día de home office", value: req.diaHomeOffice }],
    historial: req.seguimiento.historial,
  });
}

export function generateViajePdf(req: TravelRequest): Promise<Uint8Array> {
  return buildFormatoPdf({
    titulo: "Formato de Solicitud de Viaje", folio: req.folio,
    solicitanteNombre: req.solicitanteNombre, solicitantePuesto: req.solicitantePuesto,
    solicitanteFirmaUrl: req.solicitanteFirmaUrl, fechaSolicitud: req.periodoInicio,
    campos: [
      { label: "Tipo de solicitud", value: req.tipoSolicitud },
      { label: "Periodo", value: `${req.periodoInicio} – ${req.periodoFin}` },
    ],
    historial: req.seguimiento.historial,
  });
}
