/**
 * Expediente completo de un caso para el asistente (decisión del Product
 * Owner, 29-nov-2026): el modelo ve lo mismo que la persona ve en Operación.
 * Todo va por GET /cases de Strapi con el JWT del usuario, así que el
 * especialista solo ve sus casos (un caso ajeno responde 404) y Strapi decide
 * qué puede leer cada rol. Es una excepción explícita a la lista blanca de
 * `privacidad.ts`, que sigue aplicando a búsquedas, listas y resúmenes.
 *
 * Condición pendiente: solo datos sintéticos hasta aprobar privacidad (aviso y
 * consentimiento que cubran IA y proveedor externo, y los términos de datos con
 * Anthropic). Se hace cumplir aquí: con AGENTE_EXPEDIENTE_COMPLETO apagada (por
 * defecto) solo se entrega el expediente de casos de prueba (`isTest`); un caso
 * real responde FORBIDDEN antes de que nada llegue al modelo. Quien aprueba
 * privacidad la prende en el servicio (AGENTE_EXPEDIENTE_COMPLETO=1).
 *
 * Nunca salen el token de acceso del paciente ni su enlace: abren el portal
 * del caso sin contraseña. Cada lectura deja un registro de auditoría (quién,
 * qué caso, cuándo; sin contenido) en el log del servicio.
 */

import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { obtenerCaso } from "./casos.ts";

/** ¿Se puede leer el expediente completo de casos reales? Apagado salvo AGENTE_EXPEDIENTE_COMPLETO=1. */
export const expedienteRealHabilitado = () => ["1", "true", "si", "sí"].includes((process.env.AGENTE_EXPEDIENTE_COMPLETO ?? "").trim().toLowerCase());

const POPULATE: Record<string, string> = {
  "populate[medical_service][fields][0]": "name",
  "populate[selected_doctor][fields][0]": "doctorName",
  "populate[hospital][fields][0]": "hospitalName",
  "populate[documents][fields][0]": "name",
  "populate[documents][fields][1]": "mime",
  "populate[documents][fields][2]": "size",
  "populate[documents][fields][3]": "createdAt",
  "populate[followUpTasks]": "true",
};

type EntradaBitacora = { fecha: string | null; tipo: string | null; texto: string | null; autor: string | null; cambios: unknown };

/** Cuántas entradas de la bitácora llegan al modelo (las más recientes). */
export const MAX_BITACORA = 30;

type Documento = { id: number | string; nombre: string; tipo: string | null; tamanoKb: number | null; subido: string | null };

export type Expediente = {
  documentId: string;
  folio: string | null;
  nombreCompleto: string | null;
  telefono: string | null;
  ciudad: string | null;
  etapa: string | null;
  prioridad: string | null;
  urgencia: boolean;
  intencion: string | null;
  indicacionQuirurgica: string | null;
  revisadoPorMedico: string | null;
  relato: string | null;
  notasInternas: string | null;
  siguientePasoPaciente: string | null;
  proximaAccion: string | null;
  fechaProximaAccion: string | null;
  fechaRevision: string | null;
  bloqueo: string | null;
  cotizacion: { monto: number | string | null; vigencia: string | null; presentada: boolean | null };
  cirugia: { fecha: string | null; confirmada: boolean | null; servicio: string | null; medico: string | null; hospital: string | null };
  canal: string | null;
  origen: string | null;
  detalleOrigen: string | null;
  fuente: string | null;
  consentimiento: boolean | null;
  estadoDocumentos: string | null;
  documentos: Documento[];
  tareasDeSeguimiento: unknown[];
  /** Historia del caso, lo más reciente primero: notas, cambios de etapa, resúmenes y lo capturado de WhatsApp. */
  bitacora: EntradaBitacora[];
  motivoCierre: string | null;
  creado: string | null;
  actualizado: string | null;
};

const o = <T>(v: T | undefined | null): T | null => (v === undefined ? null : v);

export function armarExpediente(c: any): Expediente {
  return {
    documentId: c.documentId,
    folio: o(c.caseNumber),
    nombreCompleto: o(c.fullName),
    telefono: o(c.phone),
    ciudad: o(c.city),
    etapa: o(c.estado),
    prioridad: o(c.priority),
    urgencia: Boolean(c.emergencyFlag),
    intencion: o(c.intent),
    indicacionQuirurgica: o(c.surgeryIndicated),
    revisadoPorMedico: o(c.reviewedByDoctor),
    relato: o(c.narrative),
    notasInternas: o(c.internalNotes),
    siguientePasoPaciente: o(c.patientNextStep),
    proximaAccion: o(c.nextAction),
    fechaProximaAccion: o(c.nextActionDue),
    fechaRevision: o(c.nextReviewDate),
    bloqueo: o(c.blocker),
    cotizacion: { monto: o(c.quoteAmount), vigencia: o(c.quoteValidUntil), presentada: o(c.quotePresented) },
    cirugia: {
      fecha: o(c.surgeryDate),
      confirmada: o(c.surgeryDateConfirmed),
      servicio: o(c.medical_service?.name),
      medico: o(c.selected_doctor?.doctorName),
      hospital: o(c.hospital?.hospitalName),
    },
    canal: o(c.channel),
    origen: o(c.originType),
    detalleOrigen: o(c.originDetail),
    fuente: o(c.source),
    consentimiento: o(c.consent),
    estadoDocumentos: o(c.documentsStatus),
    documentos: (Array.isArray(c.documents) ? c.documents : []).map((d: any) => ({
      id: d.id,
      nombre: String(d.name ?? "documento"),
      tipo: o(d.mime),
      tamanoKb: typeof d.size === "number" ? Math.round(d.size) : null,
      subido: o(d.createdAt),
    })),
    tareasDeSeguimiento: Array.isArray(c.followUpTasks) ? c.followUpTasks.map(({ id, ...resto }: any) => resto) : [],
    bitacora: [],
    motivoCierre: o(c.closeReason),
    creado: o(c.createdAt),
    actualizado: o(c.updatedAt),
  };
}

export async function leerExpediente(ctx: Contexto, entrada: { caso: string }): Promise<Expediente> {
  // Primero se resuelve el caso con la consulta de siempre (folio o documentId,
  // mismo filtro del especialista); luego se pide completo por documentId.
  const base = await obtenerCaso(ctx, entrada.caso);
  const r = await ctx.strapi.get(`/cases/${base.documentId}`, POPULATE);
  if (r?.data?.isTest !== true && !expedienteRealHabilitado()) {
    console.info(JSON.stringify({ evento: "expediente_apagado", usuario: ctx.usuario.id, caso: base.documentId, en: ctx.ahora().toISOString() }));
    throw new ErrorDeNegocio(
      "FORBIDDEN",
      "El expediente completo de casos reales está apagado hasta aprobar privacidad (AGENTE_EXPEDIENTE_COMPLETO). Lo básico del caso sí está disponible con leer_caso.",
    );
  }
  // Misma ruta y alcance que la bitácora del dashboard (el especialista solo ve sus casos).
  const actividades = await ctx.strapi.get("/actividades", { caso: base.documentId, pageSize: MAX_BITACORA });
  const expediente = armarExpediente(r.data);
  expediente.bitacora = (actividades?.data ?? []).map((a: any) => ({
    fecha: o(a.fecha),
    tipo: o(a.tipo),
    texto: o(a.texto),
    autor: a.autor?.nombre ?? null,
    cambios: o(a.cambios),
  }));
  console.info(
    JSON.stringify({ evento: "lectura_expediente", usuario: ctx.usuario.id, caso: expediente.documentId, en: ctx.ahora().toISOString() }),
  );
  return expediente;
}
