/**
 * Importación de un chat de WhatsApp (encargo LOS, punto 17).
 *
 * Determinístico, sin modelo: el texto del chat no sale de este proceso ni se
 * guarda. Se lee en memoria, se detectan señales con reglas y se devuelven
 * propuestas (con aprobación) más un resumen breve sin contenido clínico.
 *
 * - Paciente: por teléfono (autor o número en el texto) o por nombre del autor.
 *   Caso existente → propuestas sobre ese caso; si no, propuesta de alta.
 * - Etapa, siguiente paso, fecha de cirugía y canal whatsapp → actualización.
 * - Estudio → propuesta de estudio (responsable: cotizaciones).
 * - Cotización → tarea de cotización. Cita → fechas + tarea de agenda.
 * - Pago o comprobante → tarea confidencial de pagos (para administración).
 * - Síntomas → alerta inmediata a coordinación y dirección médica, sin aprobación.
 * Todo lo demás solo con el botón Aprobar.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { buscarCasos, obtenerCaso } from "./casos.ts";
import { claveOperacion, diaJuarez } from "./claves.ts";
import { emitirAccion, proponerActualizacion, type PropuestaParaUI } from "./propuestas.ts";

export const MAX_CHAT = 200_000;
export const esquemaImportar = z.object({ texto: z.string().min(10).max(MAX_CHAT), caso: z.string().max(64).optional() }).strict();

// ── Lectura del chat ────────────────────────────────────────────────────────

export type Mensaje = { fecha: string | null; autor: string; texto: string };

// "[29/11/26, 10:15:32] Ana: hola"  o  "29/11/2026, 10:15 - Ana: hola"
const LINEA = /^‎?\[?(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:[ap]\.?\s?m\.?)?\]?\s*(?:-\s*)?([^:]{1,60}):\s?(.*)$/i;

export function leerMensajes(texto: string): Mensaje[] {
  const mensajes: Mensaje[] = [];
  for (const cruda of texto.replace(/\r\n?/g, "\n").split("\n")) {
    const linea = cruda.replace(/[‎‏]/g, "");
    const m = LINEA.exec(linea);
    if (m) {
      const anio = m[3].length === 2 ? `20${m[3]}` : m[3];
      mensajes.push({ fecha: `${anio}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`, autor: m[5].trim(), texto: m[6] });
    } else if (mensajes.length && linea.trim()) {
      mensajes[mensajes.length - 1].texto += `\n${linea}`;
    } else if (linea.trim()) {
      // Texto pegado sin formato de exportación: todo cuenta como del paciente.
      mensajes.push({ fecha: null, autor: "?", texto: linea });
    }
  }
  return mensajes;
}

export const sinAcentos = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const EQUIPO = /lymbika|coordinaci|asesor|recepci|healthpass/i;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Fechas en el texto: dd/mm(/aa) o "5 de diciembre". El año se infiere de la fecha del mensaje. */
export function fechasEn(texto: string, referencia: string): string[] {
  const t = sinAcentos(texto);
  const anioRef = Number(referencia.slice(0, 4));
  const res: string[] = [];
  const armar = (d: number, m: number, a?: number) => {
    if (d < 1 || d > 31 || m < 1 || m > 12) return;
    let anio = a ?? anioRef;
    let f = `${anio}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    if (!a && f < referencia) f = `${++anio}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    res.push(f);
  };
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)) {
    armar(Number(m[1]), Number(m[2]), m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : undefined);
  }
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2}) de (${MESES.join("|")})(?: de (\\d{4}))?`, "g"))) {
    armar(Number(m[1]), MESES.indexOf(m[2]) + 1, m[3] ? Number(m[3]) : undefined);
  }
  return res;
}

export const ESTUDIOS: Array<[RegExp, string]> = [
  [/biometria hematica|\bbh\b/, "Biometría hemática"],
  [/quimica sanguinea/, "Química sanguínea"],
  [/tiempos? de coagulacion|\btp\b.*\btpt\b/, "Tiempos de coagulación"],
  [/electrocardiograma|\becg\b|\bekg\b/, "Electrocardiograma"],
  [/radiografia|rayos x/, "Radiografía"],
  [/resonancia/, "Resonancia magnética"],
  [/tomografia/, "Tomografía"],
  [/ultrasonido|ecografia/, "Ultrasonido"],
  [/valoracion preoperatoria|valoracion cardiologica/, "Valoración preoperatoria"],
  [/examen general de orina|\bego\b/, "Examen general de orina"],
];
const SINTOMAS = /\b(dolor (muy )?fuerte|mucho dolor|fiebre|sangrad|sangra\b|hinchaz|inflamad|mareo|vomit|falta de aire|no puedo respirar|desmay|pus\b|infecci|calentura)/;
export const COTIZACION = /cotiza|presupuesto|cuanto (cuesta|sale|seria)|precio|costo/;
export const PAGO = /comprobante|transferencia|deposit|ya (pague|deposite|transferi)|anticipo|pago/;
export const CITA = /\bcita\b|agend|consulta|valoracion (con|el)/;
const CIRUGIA = /cirugia|operacion|operar|intervencion/;

export type Analisis = {
  mensajes: number;
  desde: string | null;
  hasta: string | null;
  paciente: { telefono: string | null; nombre: string | null };
  estudios: Array<{ tipo: string; fecha: string | null }>;
  cotizacion: boolean;
  citas: string[];
  cirugia: string | null;
  pago: boolean;
  sintomas: boolean;
  etapa: "in_coordination" | "in_assessment" | "in_decision" | "scheduled";
  siguientePaso: string;
  resumen: string;
};

export function analizarChat(texto: string, hoy: string): Analisis {
  const mensajes = leerMensajes(texto);
  if (!mensajes.length) throw new ErrorDeNegocio("VALIDATION", "No encontré mensajes en el texto.");
  const fechas = mensajes.map((m) => m.fecha).filter(Boolean) as string[];
  const autores = new Map<string, number>();
  for (const m of mensajes) if (!EQUIPO.test(m.autor) && m.autor !== "?") autores.set(m.autor, (autores.get(m.autor) ?? 0) + 1);
  const autor = [...autores.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const digitosAutor = autor?.replace(/\D/g, "") ?? "";
  const telEnTexto = mensajes.map((m) => /(\+?\d[\d\s-]{8,16}\d)/.exec(m.texto)?.[1]).find(Boolean)?.replace(/\D/g, "");
  const telefono = digitosAutor.length >= 10 ? digitosAutor : (telEnTexto && telEnTexto.length >= 10 ? telEnTexto : null);
  const nombre = autor && digitosAutor.length < 7 ? autor : null;

  const estudios: Analisis["estudios"] = [];
  const citas: string[] = [];
  let cirugia: string | null = null;
  let cotizacion = false, pago = false, sintomas = false;
  for (const m of mensajes) {
    const t = sinAcentos(m.texto);
    const ref = m.fecha ?? hoy;
    const deEquipo = EQUIPO.test(m.autor);
    for (const [re, tipo] of ESTUDIOS) {
      if (re.test(t) && !estudios.some((e) => e.tipo === tipo)) estudios.push({ tipo, fecha: fechasEn(m.texto, ref)[0] ?? null });
    }
    if (COTIZACION.test(t)) cotizacion = true;
    if (PAGO.test(t) && !/sin pago|forma de pago\?/.test(t)) pago = true;
    // Síntomas solo cuenta lo que escribe el paciente, no lo que pregunta el equipo.
    if (!deEquipo && SINTOMAS.test(t)) sintomas = true;
    // La fecha cuenta si está cerca de la palabra ("la cirugía queda para el 9/12"),
    // no si solo comparten mensaje ("para tu cirugía pide estudios el 2/12").
    const cerca = (re: RegExp) => {
      const trozo = new RegExp(`(?:${re.source})[^.?!\\n]{0,40}`).exec(t)?.[0];
      return trozo ? (fechasEn(trozo, ref)[0] ?? null) : null;
    };
    const fCirugia = cerca(CIRUGIA);
    const fCita = cerca(CITA);
    if (fCirugia) cirugia = fCirugia;
    else if (fCita && !citas.includes(fCita)) citas.push(fCita);
  }
  const etapa: Analisis["etapa"] = cirugia && pago ? "scheduled" : cotizacion ? "in_decision" : estudios.length ? "in_assessment" : "in_coordination";
  const siguientePaso = pago
    ? "Verificar el comprobante de pago con administración"
    : cotizacion
      ? "Enviar la cotización y confirmar la decisión"
      : estudios.length
        ? "Confirmar fecha y resultado de los estudios"
        : citas.length
          ? `Confirmar la cita del ${citas[citas.length - 1]}`
          : "Dar seguimiento por WhatsApp";
  const partes = [
    `Chat de WhatsApp importado (${mensajes.length} mensajes${fechas.length ? `, ${fechas[0]} a ${fechas[fechas.length - 1]}` : ""}).`,
    estudios.length ? `Estudios mencionados: ${estudios.map((e) => e.tipo).join(", ")}.` : null,
    cotizacion ? "Pide o recibió cotización." : null,
    citas.length ? `Cita: ${citas.join(", ")}.` : null,
    cirugia ? `Fecha de cirugía mencionada: ${cirugia}.` : null,
    pago ? "Menciona un pago o comprobante (pasa a administración)." : null,
    sintomas ? "Menciona síntomas: se avisó a coordinación médica." : null,
  ];
  return {
    mensajes: mensajes.length,
    desde: fechas[0] ?? null,
    hasta: fechas[fechas.length - 1] ?? null,
    paciente: { telefono, nombre },
    estudios,
    cotizacion,
    citas,
    cirugia,
    pago,
    sintomas,
    etapa,
    siguientePaso,
    // Resumen sin síntomas ni texto del paciente: es lo único que se guarda (al aprobar).
    resumen: partes.filter(Boolean).join(" "),
  };
}

// ── Importar: identificar caso, alertar y proponer ──────────────────────────

const ORDEN_ETAPAS = ["new", "in_coordination", "in_assessment", "in_decision", "scheduled", "in_surgery", "in_follow_up", "closed_won", "closed_lost"];

export async function importarChat(ctx: Contexto, entrada: z.input<typeof esquemaImportar>, avisar?: (etapa: string) => void) {
  const e = esquemaImportar.parse(entrada);
  const hoy = diaJuarez(ctx.ahora());
  avisar?.("Leyendo el chat…");
  const a = analizarChat(e.texto, hoy);

  avisar?.("Buscando al paciente…");
  let caso: any = null;
  let candidatos: Array<{ folio: string | null; nombrePila: string; telefonoTermina: string | null }> = [];
  if (e.caso) caso = await obtenerCaso(ctx, e.caso);
  else {
    for (const busqueda of [a.paciente.telefono ? { telefono: a.paciente.telefono } : null, a.paciente.nombre ? { nombre: a.paciente.nombre } : null]) {
      if (!busqueda || caso) continue;
      const r = await buscarCasos(ctx, busqueda);
      if (r.total === 1) caso = await obtenerCaso(ctx, r.resultados[0].documentId);
      else if (r.total > 1) candidatos = r.resultados.map((c: any) => ({ folio: c.folio, nombrePila: c.nombrePila, telefonoTermina: c.telefonoTermina }));
    }
  }

  // Síntomas: alerta inmediata, sin aprobación (punto 8 y 17). Solo folio.
  let alerta: unknown = null;
  if (a.sintomas) {
    avisar?.("Avisando a coordinación médica…");
    const opKey = claveOperacion("alerta-chat", [ctx.usuario.id, caso?.documentId ?? a.paciente.telefono ?? a.paciente.nombre, hoy]);
    alerta = (await ctx.strapi.post("/operacion/alertas", { data: { caso: caso?.documentId, fuente: "chat de WhatsApp", opKey } }))?.data ?? null;
  }

  avisar?.("Preparando propuestas…");
  const propuestas: PropuestaParaUI[] = [];
  if (!caso) {
    if (!candidatos.length) {
      emitirAccion(ctx, {
        k: "crear_caso",
        titulo: "Crear caso nuevo",
        casoDocumentId: null,
        folio: null,
        nota: a.resumen,
        cambios: [
          { campo: "Nombre", actual: null, propuesto: a.paciente.nombre ?? "(sin nombre en el chat)" },
          { campo: "Teléfono", actual: null, propuesto: a.paciente.telefono ? `termina en ${a.paciente.telefono.slice(-4)}` : "(sin teléfono)" },
          { campo: "Canal", actual: null, propuesto: "whatsapp" },
          { campo: "Siguiente paso", actual: null, propuesto: a.siguientePaso },
        ],
        datos: {
          fullName: a.paciente.nombre ?? "Paciente de WhatsApp",
          phone: a.paciente.telefono ?? undefined,
          channel: "whatsapp",
          estado: "new",
          nextAction: a.siguientePaso,
          nextActionDue: hoy,
        },
      });
    }
    propuestas.push(...ctx.emitidas);
    return {
      caso: null,
      candidatos,
      analisis: publico(a),
      alerta,
      propuestas: propuestas.map((p) => p.propuestaId),
      siguiente: candidatos.length
        ? "Hay varios casos posibles: indica el folio y vuelve a importar."
        : "No encontré el caso. Si apruebas el alta, vuelve a importar el chat para proponer estudios, cotización, cita y pago.",
    };
  }

  // 1) Actualización del caso (etapa solo hacia adelante).
  const cambios: Record<string, unknown> = { channel: "whatsapp", nextAction: a.siguientePaso };
  if (ORDEN_ETAPAS.indexOf(a.etapa) > ORDEN_ETAPAS.indexOf(caso.estado)) cambios.estado = a.etapa;
  if (a.cirugia) cambios.surgeryDate = a.cirugia;
  if (a.citas.length) cambios.nextReviewDate = a.citas[a.citas.length - 1];
  try {
    await proponerActualizacion(ctx, { caso: caso.documentId, nota: a.resumen, cambios });
  } catch (error) {
    if (!(error instanceof ErrorDeNegocio && error.code === "VALIDATION")) throw error; // sin cambios: sigue
  }
  // 2) Estudios (responsable por defecto: cotizaciones).
  for (const est of a.estudios) {
    emitirAccion(ctx, {
      k: "estudio",
      titulo: "Registrar estudio",
      casoDocumentId: caso.documentId,
      folio: caso.caseNumber,
      nota: a.resumen,
      cambios: [{ campo: "Estudio", actual: null, propuesto: est.tipo }, ...(est.fecha ? [{ campo: "Fecha prometida", actual: null, propuesto: est.fecha }] : [])],
      datos: { tipo: est.tipo, fechaPrometida: est.fecha ?? undefined, estado: "solicitado" },
    });
  }
  // 3) Tareas: cotización, cita, pago (el servidor elige responsable por área y capacidad).
  const tarea = (titulo: string, tipoTrabajo: string, vencimiento: string, extra: Record<string, unknown> = {}) =>
    emitirAccion(ctx, {
      k: "tarea",
      titulo: "Crear tarea",
      casoDocumentId: caso.documentId,
      folio: caso.caseNumber,
      nota: a.resumen,
      cambios: [{ campo: "Tarea", actual: null, propuesto: titulo }, { campo: "Área", actual: null, propuesto: AREA_VISIBLE[tipoTrabajo] ?? tipoTrabajo }, { campo: "Vence", actual: null, propuesto: vencimiento }],
      datos: { titulo, tipoTrabajo, vencimiento, origen: "whatsapp", ...extra },
    });
  if (a.cotizacion) tarea(`Preparar cotización de ${caso.caseNumber}`, "cotizacion", hoy);
  if (a.citas.length) tarea(`Confirmar cita del ${a.citas[a.citas.length - 1]} de ${caso.caseNumber}`, "agenda", hoy);
  if (a.pago) tarea(`Verificar comprobante de pago de ${caso.caseNumber}`, "pagos", hoy, { prioridad: "alta" });

  return {
    caso: { folio: caso.caseNumber, documentId: caso.documentId },
    candidatos: [],
    analisis: publico(a),
    alerta,
    propuestas: ctx.emitidas.map((p) => p.propuestaId),
    siguiente: "Revisa y aprueba las propuestas. El chat completo no se guarda.",
  };
}

const AREA_VISIBLE: Record<string, string> = { cotizacion: "Cotizaciones", agenda: "Agenda", pagos: "Administración (confidencial)" };

/** Lo que se muestra del análisis: sin teléfono completo ni texto del chat. */
function publico(a: Analisis) {
  return {
    mensajes: a.mensajes,
    desde: a.desde,
    hasta: a.hasta,
    paciente: { nombre: a.paciente.nombre, telefonoTermina: a.paciente.telefono?.slice(-4) ?? null },
    estudios: a.estudios,
    cotizacion: a.cotizacion,
    citas: a.citas,
    cirugia: a.cirugia,
    pago: a.pago,
    sintomas: a.sintomas,
    etapaSugerida: a.etapa,
    siguientePaso: a.siguientePaso,
    resumen: a.resumen,
  };
}
