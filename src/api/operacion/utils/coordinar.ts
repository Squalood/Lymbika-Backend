/**
 * «Pedir al equipo» (Coordinar con Lymbika): lo que un médico puede delegar y cómo se vuelve
 * trabajo trazable. Una tarea por necesidad (con área, responsable por reparto, plazo de un
 * día y `porAceptar`), una nota en la bitácora del caso y el caso pasa a «en coordinación».
 * Lo usan «Coordinar este caso» (operacion/coordinar) y la consulta (consultas/:id/coordinar).
 * Repetir con la misma opKey no duplica nada.
 */

import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { crearTareaServidor } from "./tareas";
import type { TipoTrabajo } from "./tipos";

const CASO = "api::case.case";
const ESTUDIO = "api::estudio.estudio";
const ACT = "api::actividad.actividad";

/** Lo que el médico puede pedir al equipo y en qué se convierte (visión Lymbika OS, dic-2026). */
export const NECESIDADES: Record<string, { tipo: TipoTrabajo; accion: (d: string) => string }> = {
  // Las de «Coordinar este caso» (especialista).
  disponibilidad: { tipo: "agenda", accion: (d) => (d ? `Confirmar disponibilidad: ${d}` : "Confirmar disponibilidad del paciente") },
  estudio: { tipo: "estudio", accion: (d) => `Recuperar estudio: ${d || "estudio pendiente"}` },
  cotizacion: { tipo: "cotizacion", accion: (d) => (d ? `Preparar cotización: ${d}` : "Preparar cotización") },
  agenda: { tipo: "agenda", accion: (d) => (d ? `Agendar: ${d}` : "Agendar cita") },
  cirugia: { tipo: "logistica_quirurgica", accion: (d) => (d ? `Coordinar cirugía: ${d}` : "Coordinar cirugía") },
  seguimiento: { tipo: "seguimiento", accion: (d) => (d ? `Dar seguimiento: ${d}` : "Dar seguimiento al paciente") },
  // Desde la consulta (Coordinar con Lymbika).
  referencia: { tipo: "cita_especialidad", accion: (d) => (d ? `Referencia a especialista: ${d}` : "Referencia a especialista") },
  valoracion: { tipo: "cita_especialidad", accion: (d) => (d ? `Valoración especializada: ${d}` : "Valoración especializada") },
  laboratorio: { tipo: "estudio", accion: (d) => (d ? `Programar laboratorio: ${d}` : "Programar laboratorio") },
  imagen: { tipo: "estudio", accion: (d) => (d ? `Programar estudio de imagen: ${d}` : "Programar estudio de imagen") },
  farmacia: { tipo: "farmacia", accion: (d) => (d ? `Surtir y entregar: ${d}` : "Surtir y entregar la receta") },
  hospital: { tipo: "cotizacion", accion: (d) => (d ? `Cotización hospitalaria: ${d}` : "Cotización hospitalaria") },
  materiales: { tipo: "cotizacion", accion: (d) => (d ? `Cotizar materiales e implantes: ${d}` : "Cotizar materiales e implantes") },
  aseguradora: { tipo: "administracion_apoyo", accion: (d) => (d ? `Gestión con aseguradora: ${d}` : "Gestión con aseguradora") },
  financiamiento: { tipo: "administracion_apoyo", accion: (d) => (d ? `Opciones de financiamiento: ${d}` : "Opciones de financiamiento") },
};

export type Necesidad = { tipo: string; detalle: string };

export async function pedirAlEquipo(
  strapi: any,
  e: { caso: { documentId: string; estado?: string | null }; necesidades: Necesidad[]; nota: string; opKey: string; quien: string; autorId: number },
): Promise<string[]> {
  const creadas: string[] = [];
  for (const [i, n] of e.necesidades.entries()) {
    const def = NECESIDADES[n.tipo];
    let estudioDocumentId: string | null = null;
    if (n.tipo === "estudio") {
      const clave = `${e.opKey}:estudio:${i}`;
      const previo = await strapi.db.query(ESTUDIO).findOne({ where: { opKey: clave }, select: ["documentId"] });
      estudioDocumentId =
        previo?.documentId ??
        (await strapi.documents(ESTUDIO).create({ data: { caso: e.caso.documentId, tipo: n.detalle || "Estudio", estado: "solicitado", opKey: clave } as any })).documentId;
    }
    const r = await crearTareaServidor(strapi, {
      casoDocumentId: e.caso.documentId,
      titulo: def.accion(n.detalle),
      tipo: def.tipo,
      origen: "medico",
      opKey: `${e.opKey}:${i}`,
      motivo: `${e.quien} pidió: ${n.detalle || def.accion("")}${e.nota ? `. Nota: ${e.nota}` : ""}`,
      estudioDocumentId,
      porAceptar: true,
      autorId: e.autorId,
      vencimiento: sumarDias(hoyLocal(), 1),
    });
    creadas.push(r.documentId);
  }
  await strapi.service(ACT).registrar({
    casoDocumentId: e.caso.documentId,
    autorId: e.autorId,
    tipo: "nota",
    texto: `${e.quien} pidió al equipo: ${e.necesidades.map((n) => NECESIDADES[n.tipo].accion(n.detalle).toLowerCase()).join("; ")}${e.nota ? `. Nota: ${e.nota}` : ""}`,
    opKey: `${e.opKey}:nota`,
    tipoRegistro: "solicitud_medico",
  });
  if (!e.caso.estado || e.caso.estado === "new") await strapi.documents(CASO).update({ documentId: e.caso.documentId, data: { estado: "in_coordination" } as any });
  return creadas;
}

// ── Caso de un paciente que manda un médico (25-dic-2026) ─────────────────────
// Lo usan «Coordinar con Lymbika» desde una consulta y, sin consulta, desde Inicio del
// médico (POST /consultas/doctor/coordinar). Antes de crear, busca un caso abierto con el
// mismo WhatsApp: si es de este médico lo reusa; si es de otro, crea el suyo (no le
// enseña al médico casos ajenos) y deja la sospecha de duplicado en las notas internas
// para que coordinación los junte.

const CERRADOS = ["closed_won", "closed_lost"];

export type CasoDelMedico = { documentId: string; estado: string | null; caseNumber: string | null; creado: boolean };

export async function casoDelMedico(
  strapi: any,
  e: {
    nombre: string;
    telefono: string; // 10 dígitos
    /** Ficha del médico que envía (documentId); null = dirección sin ficha. */
    doctorDocumentId: string | null;
    origenDetalle: string;
    narrativa: string;
    /** El médico ya dijo que es otra persona con ese WhatsApp (p. ej. un familiar): caso aparte. */
    otroPaciente?: boolean;
  },
): Promise<CasoDelMedico> {
  const abiertos = await strapi.db.query(CASO).findMany({
    where: { $and: [{ phone: { $endsWith: e.telefono } }, { estado: { $notIn: CERRADOS } }] },
    select: ["documentId", "estado", "caseNumber"],
    populate: { selected_doctor: { select: ["documentId"] }, doctorReferente: { select: ["documentId"] } },
    orderBy: { createdAt: "desc" },
    limit: 20,
  });
  const propio = e.doctorDocumentId
    ? abiertos.find((c: any) => c.selected_doctor?.documentId === e.doctorDocumentId || c.doctorReferente?.documentId === e.doctorDocumentId)
    : null;
  if (propio && !e.otroPaciente) return { documentId: propio.documentId, estado: propio.estado ?? null, caseNumber: propio.caseNumber ?? null, creado: false };

  const doctorId = e.doctorDocumentId
    ? (await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: e.doctorDocumentId }, select: ["id"] }))?.id ?? null
    : null;
  const posibles = abiertos.map((c: any) => c.caseNumber).filter(Boolean);
  const nuevo = await strapi.documents(CASO).create({
    data: {
      fullName: e.nombre,
      phone: e.telefono,
      consent: true,
      consentAt: new Date().toISOString(),
      estado: "in_coordination",
      source: "consultorio",
      channel: "in_person",
      originType: "doctor",
      originDetail: e.origenDetalle.slice(0, 250),
      referredBy: "doctor",
      narrative: e.narrativa.slice(0, 2000),
      ...(posibles.length ? { internalNotes: `Posible duplicado: mismo WhatsApp que ${posibles.join(", ")}. Revisar y juntar.` } : {}),
      // El médico que envía queda como referente. `selected_doctor` también, por compatibilidad
      // (su vista y los conteos lo leen); coordinación lo cambia al cirujano cuando se asigne.
      ...(doctorId ? { selected_doctor: doctorId, doctorReferente: doctorId } : {}),
    } as any,
  });
  return { documentId: nuevo.documentId, estado: "in_coordination", caseNumber: (nuevo as any).caseNumber ?? null, creado: true };
}
