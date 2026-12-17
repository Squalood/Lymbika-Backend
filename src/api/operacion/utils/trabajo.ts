/**
 * «Mi trabajo»: cada tarea abierta se presenta como un pendiente que se
 * reconoce sin folio: paciente · acción, por qué aparece hoy, su estado
 * visual y la acción principal que lo resuelve.
 *
 * Regla de identidad (encargo «Mi trabajo», dic-2026): el folio (LYM-…) y los
 * ids técnicos solo sirven para resolver el caso por dentro. Nada de lo que
 * sale de aquí para mostrarse lleva folio: el caso se nombra por paciente y
 * acción y, si hace falta distinguir dos casos del mismo paciente, por
 * procedimiento, fecha o consultorio. El `documentId` va aparte para abrirlo.
 */

import { CAMPOS_USUARIO, nombreDeUsuario } from "../../case/utils/alcance";
import { nombrePaciente } from "./pacientes";
import { AREA_POR_TIPO, ESTADOS_ABIERTOS, type TipoTrabajo } from "./tipos";

export const TAREA = "api::tarea.tarea";

export type EstadoVisual = "accionable" | "por_tomar" | "estudio_disponible" | "en_espera" | "requiere_decision";
export type TipoAccion = "tomar" | "preparar_mensaje" | "incorporar_estudio" | "registrar_indicacion" | "registrar_decision" | "resolver";

export type Persona = { documentId: string; nombre: string };

export type CasoPendiente = {
  documentId: string;
  procedimiento: string | null;
  consultorio: string | null;
  hospital: string | null;
  fechaCirugia: string | null;
};

export type Pendiente = {
  id: string;
  /** «María R. · Confirmar fecha de resonancia» (sin paciente: solo la acción). */
  titulo: string;
  paciente: string | null;
  accion: string;
  /** Por qué aparece hoy, en una frase. */
  motivoHoy: string;
  /** Detalle de quien lo pidió o del escalamiento (sin folio). */
  detalle: string | null;
  estado: EstadoVisual;
  accionPrincipal: { tipo: TipoAccion; etiqueta: string };
  responsable: Persona | null;
  /** Área que lo atiende ("Agenda", "Cotizaciones y estudios"…), para «Por asignar». */
  area: string;
  tipo: string;
  origen: string;
  prioridad: string;
  vencimiento: string | null;
  diasAtraso: number;
  aceptacion: string;
  caso: CasoPendiente | null;
  /** Para distinguir dos casos del mismo paciente: procedimiento, fecha o consultorio. */
  distintivo: string | null;
  estudio: { documentId: string; tipo: string; estado: string; nota: string | null; motivoRevision: string | null; documentoId: number | null } | null;
  borrador: { estado: "listo" | "enviado"; texto: string; enviadoEn: string | null } | null;
  /** Otras personas con trabajo abierto en el mismo caso: a quién se espera y qué falta. */
  esperaA: Array<{ persona: string; accion: string }>;
  creadoEn: string | null;
};

export const ETIQUETA_AREA: Record<string, string> = {
  seguimiento: "Seguimiento",
  cotizaciones: "Cotizaciones y estudios",
  agenda: "Agenda",
  farmacia: "Farmacia",
  administracion: "Administración",
  control: "Control",
  datos: "Datos",
  comercial: "Comercial",
  regulatorio: "Regulatorio",
  direccion_medica: "Dirección médica",
  coordinacion_medica: "Coordinación médica",
  direccion: "Dirección",
};

export const ETIQUETA_ETAPA: Record<string, string> = {
  new: "Nuevo",
  in_coordination: "En coordinación",
  in_assessment: "En valoración",
  in_decision: "En decisión",
  scheduled: "Programado",
  in_surgery: "En cirugía",
  in_follow_up: "En seguimiento",
  closed_won: "Cerrado",
  closed_lost: "Cerrado sin cirugía",
};

/**
 * Quita el folio de un texto visible. Se lleva la preposición que lo
 * introducía ("Definir siguiente paso de LYM-…" → "Definir siguiente paso").
 */
export function sinFolio(texto: unknown): string {
  return String(texto ?? "")
    .replace(/\s*(?:\b(?:de|del|en|para|a|con|sobre)\s+)?\(?\bLYM-[\w-]+\)?/gi, "")
    .replace(/\s+:/g, ":")
    .replace(/^\s*[:·\-–]\s*/, "")
    .replace(/[:·\-–]\s*$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const capital = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function diasEntre(desde: string, hasta: string) {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);
}

const fechaCorta = (dia: string) =>
  new Date(`${dia}T12:00:00Z`).toLocaleDateString("es-MX", { day: "numeric", month: "short", timeZone: "UTC" });

/** Campos de tarea y relaciones que necesita `aPendiente`. */
export const SELECT_TAREA = [
  "id",
  "documentId",
  "titulo",
  "estado",
  "prioridad",
  "vencimiento",
  "aceptacion",
  "tipoTrabajo",
  "confidencial",
  "origen",
  "motivo",
  "borrador",
  "createdAt",
];
export const POPULATE_TAREA = {
  responsable: { select: CAMPOS_USUARIO },
  responsableAnterior: { select: CAMPOS_USUARIO },
  autor: { select: CAMPOS_USUARIO },
  estudio: { select: ["documentId", "tipo", "estado", "nota", "motivoRevision", "documentoId"] },
  caso: {
    select: ["id", "documentId", "fullName", "surgeryDate", "estadoContacto"],
    populate: {
      medical_service: { select: ["name"] },
      selected_doctor: { select: ["doctorName"] },
      hospital: { select: ["hospitalName"] },
    },
  },
};

/** Lo que pide una decisión (no un contacto de WhatsApp por atender, que es trabajo normal). */
export const requiereDecision = (t: { origen?: string | null; tipoTrabajo?: string; titulo?: string }) =>
  t.origen === "escalamiento" || ["decision_clinica", "decision_direccion"].includes(t.tipoTrabajo ?? "") || /^Cirugía en riesgo/.test(t.titulo ?? "");

function accionDe(t: any, estado: EstadoVisual, esMia: boolean): { tipo: TipoAccion; etiqueta: string } {
  if (estado === "por_tomar") return { tipo: "tomar", etiqueta: esMia ? "Tomar" : "Tomarlo yo" };
  if (t.tipoTrabajo === "revision_estudio") return { tipo: "registrar_indicacion", etiqueta: "Revisar y dejar indicación" };
  if (estado === "requiere_decision") return { tipo: "registrar_decision", etiqueta: "Registrar decisión" };
  if (t.tipoTrabajo === "estudio" && t.estudio && t.estudio.estado !== "resultado_recibido") return { tipo: "incorporar_estudio", etiqueta: "Incorporar estudio" };
  const contacto = ["seguimiento", "agenda", "cita_especialidad", "estudio", "cotizacion"].includes(t.tipoTrabajo) && t.caso;
  if (contacto && t.borrador?.estado !== "enviado") return { tipo: "preparar_mensaje", etiqueta: t.borrador?.estado === "listo" ? "Revisar borrador" : "Preparar mensaje" };
  return { tipo: "resolver", etiqueta: "Marcar como hecho" };
}

/**
 * Tarea → pendiente. `yoId` decide si "Tomar" es para mí; `hoy` el atraso.
 * `esperas` trae, por caso, el trabajo abierto de otras personas.
 */
export function aPendiente(t: any, yoId: number, hoy: string, esperas: Map<string, Array<{ persona: string; accion: string; tareaId: string; responsableId: number | null }>> = new Map()): Pendiente {
  const c = t.caso ?? null;
  const paciente = c ? nombrePaciente(c.fullName) : null;
  const accion = capital(sinFolio(t.titulo)) || "Pendiente";
  const fecha = t.vencimiento ? String(t.vencimiento).slice(0, 10) : null;
  const diasAtraso = fecha && fecha < hoy ? diasEntre(fecha, hoy) : 0;
  const responsable = t.responsable?.documentId ? { documentId: t.responsable.documentId, nombre: nombreDeUsuario(t.responsable) } : null;
  const esMia = t.responsable?.id === yoId;
  const area = ETIQUETA_AREA[AREA_POR_TIPO[t.tipoTrabajo as TipoTrabajo] ?? ""] ?? "Equipo";
  const decision = requiereDecision(t);

  let estado: EstadoVisual = "accionable";
  if (t.tipoTrabajo === "revision_estudio") estado = "estudio_disponible";
  else if (decision) estado = "requiere_decision";
  else if (!responsable || t.aceptacion === "pendiente_aceptacion") estado = "por_tomar";
  else if (t.estado === "bloqueada" || (t.borrador?.estado === "enviado" && c?.estadoContacto === "esperando_respuesta")) estado = "en_espera";

  const quien = t.autor ? nombreDeUsuario(t.autor) : null;
  const doctor = c?.selected_doctor?.doctorName ?? null;
  let motivoHoy: string;
  if (estado === "estudio_disponible") motivoHoy = "El equipo incorporó el estudio que pediste";
  else if (estado === "en_espera" && t.borrador?.enviadoEn) motivoHoy = `Esperando respuesta del paciente desde el ${fechaCorta(String(t.borrador.enviadoEn).slice(0, 10))}`;
  else if (estado === "en_espera") motivoHoy = "En espera";
  else if (decision) motivoHoy = quien ? `Lo escaló ${quien}` : "Escalado para decisión";
  else if (t.origen === "medico") motivoHoy = `Lo pidió ${doctor ?? "el especialista"}`;
  else if (t.aceptacion === "pendiente_aceptacion" && t.responsableAnterior) motivoHoy = `Te lo pasó ${nombreDeUsuario(t.responsableAnterior)}`;
  else if (diasAtraso === 1) motivoHoy = "Venció ayer";
  else if (diasAtraso > 1) motivoHoy = `Venció hace ${diasAtraso} días`;
  else if (fecha === hoy) motivoHoy = "Vence hoy";
  else if (fecha) motivoHoy = `Vence el ${fechaCorta(fecha)}`;
  else motivoHoy = "Abierto, sin fecha";

  const caso: CasoPendiente | null = c
    ? {
        documentId: c.documentId,
        procedimiento: c.medical_service?.name ?? null,
        consultorio: doctor,
        hospital: c.hospital?.hospitalName ?? null,
        fechaCirugia: c.surgeryDate ? String(c.surgeryDate).slice(0, 10) : null,
      }
    : null;
  const distintivo = caso ? caso.procedimiento ?? (caso.fechaCirugia ? `Cirugía ${fechaCorta(caso.fechaCirugia)}` : caso.consultorio) : null;
  const b = t.borrador && typeof t.borrador === "object" && typeof t.borrador.texto === "string" ? t.borrador : null;

  return {
    id: t.documentId,
    titulo: paciente ? `${paciente} · ${accion}` : accion,
    paciente,
    accion,
    motivoHoy,
    detalle: t.motivo ? sinFolio(t.motivo) : null,
    estado,
    accionPrincipal: accionDe(t, estado, esMia),
    responsable,
    area,
    tipo: t.tipoTrabajo,
    origen: t.origen ?? "manual",
    prioridad: t.prioridad ?? "normal",
    vencimiento: fecha,
    diasAtraso,
    aceptacion: t.aceptacion ?? "aceptada",
    caso,
    distintivo,
    estudio: t.estudio?.documentId ? { documentId: t.estudio.documentId, tipo: t.estudio.tipo, estado: t.estudio.estado, nota: t.estudio.nota ?? null, motivoRevision: t.estudio.motivoRevision ?? null, documentoId: t.estudio.documentoId ?? null } : null,
    borrador: b ? { estado: b.estado === "enviado" ? "enviado" : "listo", texto: b.texto, enviadoEn: b.enviadoEn ?? null } : null,
    esperaA: c ? (esperas.get(c.documentId) ?? []).filter((e) => e.tareaId !== t.documentId && e.responsableId !== yoId).map(({ persona, accion }) => ({ persona, accion })) : [],
    creadoEn: t.createdAt ? new Date(t.createdAt).toISOString() : null,
  };
}

const PESO: Record<EstadoVisual, number> = { requiere_decision: 0, estudio_disponible: 1, accionable: 2, por_tomar: 3, en_espera: 4 };

/** Orden de «Mi trabajo»: decisiones y estudios arriba, luego lo más atrasado; lo que espera respuesta al final. */
export function ordenar(p: Pendiente[]): Pendiente[] {
  return [...p].sort(
    (a, b) =>
      PESO[a.estado] - PESO[b.estado] ||
      b.diasAtraso - a.diasAtraso ||
      (a.prioridad === "urgente" ? -1 : 0) - (b.prioridad === "urgente" ? -1 : 0) ||
      String(a.vencimiento ?? "9999").localeCompare(String(b.vencimiento ?? "9999")) ||
      String(a.creadoEn).localeCompare(String(b.creadoEn)),
  );
}

/**
 * Trabajo abierto por caso (quién tiene qué), para «esperando a…». Excluye lo
 * confidencial si quien mira no lo ve.
 */
export async function esperasPorCaso(strapi: any, casoIds: number[], veConfidencial: boolean) {
  const mapa = new Map<string, Array<{ persona: string; accion: string; tareaId: string; responsableId: number | null }>>();
  if (!casoIds.length) return mapa;
  const filas = await strapi.db.query(TAREA).findMany({
    where: {
      $and: [
        { caso: { id: { $in: casoIds } } },
        { estado: { $in: [...ESTADOS_ABIERTOS] } },
        ...(veConfidencial ? [] : [{ confidencial: { $ne: true } }]),
      ],
    },
    select: ["documentId", "titulo", "tipoTrabajo"],
    populate: { responsable: { select: CAMPOS_USUARIO }, caso: { select: ["documentId"] } },
    limit: 500,
  });
  for (const f of filas) {
    const k = f.caso?.documentId;
    if (!k) continue;
    const persona = f.responsable ? nombreDeUsuario(f.responsable) : `Por asignar · ${ETIQUETA_AREA[AREA_POR_TIPO[f.tipoTrabajo as TipoTrabajo] ?? ""] ?? "Equipo"}`;
    mapa.set(k, [...(mapa.get(k) ?? []), { persona, accion: capital(sinFolio(f.titulo)), tareaId: f.documentId, responsableId: f.responsable?.id ?? null }]);
  }
  return mapa;
}

// ── Borrador para el paciente ───────────────────────────────────────────────

/** Mensaje para el paciente con el contexto disponible. Sin datos clínicos: solo logística. */
export function textoBorrador(t: any, yo: string): string {
  const nombre = String(t.caso?.fullName ?? "").trim().split(/\s+/)[0] || "";
  const saludo = `Hola${nombre ? ` ${nombre}` : ""}, te escribe ${yo} de Lymbika.`;
  const doctor = t.caso?.selected_doctor?.doctorName;
  const proc = t.caso?.medical_service?.name;
  const accion = sinFolio(t.titulo).replace(/^[A-ZÁÉÍÓÚ]/, (l: string) => l.toLowerCase());
  // Vigía: caso nuevo que nadie ha contactado (sin datos clínicos: solo que recibimos su solicitud).
  if (/^primer contacto/i.test(String(t.titulo ?? ""))) {
    return `${saludo} Recibimos tu solicitud${proc ? ` sobre ${proc}` : ""} y queremos ayudarte. ¿Prefieres que te llamemos o seguimos por aquí? ¿Qué horario te acomoda?`;
  }
  if (t.tipoTrabajo === "estudio") {
    const estudio = t.estudio?.tipo ?? (accion.replace(/^recuperar estudio:?\s*/i, "") || "el estudio pendiente");
    return `${saludo} Para avanzar con tu caso${doctor ? ` con ${doctor}` : ""} necesitamos ${estudio}. ¿Ya lo tienes? Si es así, compártenoslo por aquí, por favor.`;
  }
  if (t.tipoTrabajo === "agenda" || t.tipoTrabajo === "cita_especialidad") {
    return `${saludo} ${doctor ? `${doctor} nos pidió` : "Queremos"} coordinar tu siguiente paso${proc ? ` (${proc})` : ""}. ¿Qué días y horarios te acomodan esta semana?`;
  }
  if (t.tipoTrabajo === "cotizacion") {
    return `${saludo} Estamos preparando tu cotización${proc ? ` de ${proc}` : ""}. ¿Tienes algún seguro o preferencia de hospital que debamos considerar?`;
  }
  return `${saludo} Te contactamos para dar seguimiento a tu caso${proc ? ` de ${proc}` : ""}. ¿Cómo vas? Quedo al pendiente para lo que necesites.`;
}

/** wa.me con el texto: lo abre la persona; nadie envía en automático. */
export function enlaceWhatsapp(telefono: unknown, texto: string): string | null {
  const d = String(telefono ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  const numero = d.length === 10 ? `52${d}` : d;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}
