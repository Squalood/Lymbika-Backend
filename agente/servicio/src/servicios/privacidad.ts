/**
 * Excepción (decisión del Product Owner, 29-nov-2026): la herramienta
 * leer_expediente entrega el expediente completo que el usuario ya ve en
 * Operación (servicios/expediente.ts). Con datos reales solo si está prendida
 * AGENTE_EXPEDIENTE_COMPLETO (apagada por defecto; lo hace cumplir expediente.ts), hasta la
 * aprobación de privacidad. Esta lista blanca sigue aplicando a búsquedas,
 * listas, prospectos y resúmenes.
 *
 * Lo único de un caso que puede llegar al modelo (alcance fase 1, §6):
 * folio, etapa, próxima acción, responsable, fechas, canal, origen y nombre de
 * pila. Excepción (decisión de la usuaria, 7-dic-2026: con solo el nombre de
 * pila el equipo confundía pacientes): en /asistente también el nombre
 * completo (`nombre`), el mismo que ya ve el usuario en Operación. En el grupo
 * de WhatsApp y al atender un mensaje entrante, solo el nombre de pila. Nunca teléfono completo, relato, documentos, notas internas, montos ni
 * respuestas clínicas del intake. Lista blanca: un campo nuevo en `case` no
 * llega al modelo hasta que se agregue aquí a propósito.
 */

export type CasoParaModelo = {
  documentId: string;
  folio: string | null;
  nombrePila: string;
  /** Nombre completo, solo en /asistente (no en el grupo ni con un mensaje entrante). */
  nombre?: string;
  etapa: string;
  proximaAccion: string | null;
  responsable: string | null;
  fechaProximaAccion: string | null;
  fechaRevision: string | null;
  fechaCirugia: string | null;
  cirugiaConfirmada: boolean | null;
  canal: string | null;
  origen: string | null;
  detalleOrigen: string | null;
  /** Triage de WhatsApp: agendado | esperando_respuesta | declino | escalado. */
  contacto: string | null;
  citaConsulta: string | null;
  citaConfirmada: boolean | null;
  creado: string | null;
  actualizado: string | null;
};

export function nombreDePila(fullName: unknown): string {
  return typeof fullName === "string" ? (fullName.trim().split(/\s+/)[0] ?? "") : "";
}

/** Últimos 4 dígitos: suficiente para que el usuario confirme a quién se refiere. */
export function terminacionTelefono(phone: unknown): string | null {
  const digitos = typeof phone === "string" ? phone.replace(/\D/g, "") : "";
  return digitos.length >= 4 ? digitos.slice(-4) : null;
}

export function minimizarCaso(c: any, opciones: { nombreCompleto?: boolean } = {}): CasoParaModelo {
  const completo = typeof c.fullName === "string" ? c.fullName.trim().replace(/\s+/g, " ") : "";
  return {
    documentId: c.documentId,
    folio: c.caseNumber ?? null,
    nombrePila: nombreDePila(c.fullName),
    ...(opciones.nombreCompleto && completo ? { nombre: completo } : {}),
    etapa: c.estado,
    proximaAccion: c.nextAction ?? null,
    responsable: c.nextActionOwner?.nombre ?? null,
    fechaProximaAccion: c.nextActionDue ?? null,
    fechaRevision: c.nextReviewDate ?? null,
    fechaCirugia: c.surgeryDate ?? null,
    cirugiaConfirmada: c.surgeryDate ? Boolean(c.surgeryDateConfirmed) : null,
    canal: c.channel ?? null,
    origen: c.originType ?? null,
    detalleOrigen: c.originDetail ?? null,
    contacto: c.estadoContacto ?? null,
    citaConsulta: c.citaConsulta ?? null,
    citaConfirmada: c.citaConsulta ? Boolean(c.citaConfirmada) : null,
    creado: c.createdAt ?? null,
    actualizado: c.updatedAt ?? null,
  };
}

/** Campos que se piden a Strapi para operar (no todos llegan al modelo). */
export const CAMPOS_CASO_OPERACION = [
  "documentId",
  "caseNumber",
  "fullName",
  "phone",
  "estado",
  "nextAction",
  "nextActionDue",
  "nextReviewDate",
  "blocker",
  "surgeryDate",
  "surgeryDateConfirmed",
  "channel",
  "originType",
  "originDetail",
  "estadoContacto",
  "citaConsulta",
  "citaConfirmada",
  "surgeryIndicated",
  "intent",
  "createdAt",
  "updatedAt",
];
