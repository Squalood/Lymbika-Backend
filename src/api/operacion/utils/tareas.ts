/**
 * Alta de tareas desde el servidor (detección, seguimiento de pacientes,
 * estudios, escalamiento) y desde el agente. Una sola regla para todos:
 *
 * - confidencialidad derivada del tipo (nadie la apaga a mano);
 * - responsable por tipo y capacidad (`elegirResponsable`): si no cabe en la
 *   jornada de nadie, queda sin responsable con `responsableSugerido` y la
 *   sobrecarga aparece en la supervisión de control;
 * - idempotente por `opKey` (índice único creado en el arranque).
 */

import { hoyLocal } from "../../case/utils/fechas";
import { cargarEquipo, cargarTareasAbiertas, elegirResponsable, type Miembro, type TareaCarga } from "./equipo";
import { MINUTOS_POR_TIPO, type TipoTrabajo, esConfidencial } from "./tipos";
import { responsableDeCitas } from "./citas";

const UID = "api::tarea.tarea";

export type NuevaTarea = {
  casoDocumentId?: string | null;
  titulo: string;
  tipo: TipoTrabajo;
  vencimiento?: string | null;
  prioridad?: "normal" | "alta" | "urgente";
  origen: "agente" | "deteccion" | "seguimiento_paciente" | "estudio" | "whatsapp" | "escalamiento" | "manual" | "medico" | "planeador" | "compromiso";
  /** Objetivo o compromiso del contexto de empresa al que sirve (planeador). */
  objetivo?: string | null;
  /** Cómo se sabe que quedó terminada (planeador). */
  criterio?: string | null;
  /** Detalle visible en el pendiente (p. ej. lo que pidió el médico). */
  motivo?: string | null;
  estudioDocumentId?: string | null;
  /** Queda por aceptar: quien la recibe la "toma" (el médico ve quién la tomó). */
  porAceptar?: boolean;
  opKey: string;
  preferidoId?: number | null; // p. ej. responsable del caso
  responsableFijoId?: number | null; // sin elegir (p. ej. escalamiento a dirección)
  minutos?: number;
  autorId?: number | null;
};

export type Contexto = { equipo: Miembro[]; tareas: TareaCarga[]; hoy: string };

export async function contextoDeAsignacion(strapi: any, hoy = hoyLocal()): Promise<Contexto> {
  const [equipo, tareas] = await Promise.all([cargarEquipo(strapi), cargarTareasAbiertas(strapi)]);
  return { equipo, tareas, hoy };
}

export type ResultadoAlta = { documentId: string; creada: boolean; responsableId: number | null; sobrecarga: boolean };

export async function crearTareaServidor(strapi: any, t: NuevaTarea, ctx?: Contexto): Promise<ResultadoAlta> {
  const previa = await strapi.db.query(UID).findOne({
    where: { opKey: t.opKey },
    select: ["documentId"],
    populate: { responsable: { select: ["id"] } },
  });
  if (previa) return { documentId: previa.documentId, creada: false, responsableId: previa.responsable?.id ?? null, sobrecarga: false };

  const c = ctx ?? (await contextoDeAsignacion(strapi));
  const minutos = t.minutos ?? MINUTOS_POR_TIPO[t.tipo] ?? 30;
  let responsableId: number | null = null;
  let sugeridoId: number | null = null;
  let sobrecarga = false;

  // Citas de especialidad: siempre a su dueño configurado (o su respaldo).
  const fijoId = t.responsableFijoId ?? (t.tipo === "cita_especialidad" ? ((await responsableDeCitas(strapi))?.id ?? null) : null);
  if (fijoId) {
    responsableId = fijoId;
  } else {
    const e = elegirResponsable(c.equipo, c.tareas, t.tipo, minutos, { preferidoId: t.preferidoId, hoy: c.hoy });
    if (e.responsable) responsableId = e.responsable.id;
    else {
      sugeridoId = e.sugerido?.id ?? null;
      sobrecarga = e.sobrecarga;
    }
  }
  // Una tarea confidencial nunca cae en alguien que no ve lo confidencial.
  if (esConfidencial(t.tipo) && responsableId) {
    const m = c.equipo.find((x) => x.id === responsableId);
    if (!m?.veConfidencial) {
      sugeridoId = responsableId;
      responsableId = null;
    }
  }

  try {
    const creada = await strapi.documents(UID).create({
      data: {
        caso: t.casoDocumentId ?? null,
        titulo: t.titulo.slice(0, 200),
        tipoTrabajo: t.tipo,
        confidencial: esConfidencial(t.tipo),
        minutosEstimados: minutos,
        prioridad: t.prioridad ?? "normal",
        origen: t.origen,
        vencimiento: t.vencimiento ?? null,
        estado: "pendiente",
        aceptacion: t.porAceptar && responsableId ? "pendiente_aceptacion" : "aceptada",
        motivo: t.motivo ?? null,
        estudio: t.estudioDocumentId ?? null,
        responsable: responsableId,
        responsableSugerido: sugeridoId,
        autor: t.autorId ?? null,
        objetivo: t.objetivo?.slice(0, 200) ?? null,
        criterio: t.criterio?.slice(0, 300) ?? null,
        opKey: t.opKey,
      } as any,
    });
    // La carga en memoria se actualiza para que el siguiente alta del mismo
    // ciclo ya vea esta tarea (si no, todas irían a la misma persona).
    c.tareas.push({ responsableId, minutos, vencimiento: t.vencimiento ?? null, estado: "pendiente" });
    return { documentId: creada.documentId, creada: true, responsableId, sobrecarga };
  } catch (error) {
    const ganadora = await strapi.db.query(UID).findOne({ where: { opKey: t.opKey }, select: ["documentId"] });
    if (ganadora) return { documentId: ganadora.documentId, creada: false, responsableId, sobrecarga: false };
    throw error;
  }
}

/** ¿Hay ya una tarea abierta con este prefijo de opKey (misma condición, mismo caso)? */
export async function hayTareaAbierta(strapi: any, prefijo: string) {
  const n = await strapi.db.query(UID).count({
    where: { opKey: { $startsWith: prefijo }, estado: { $in: ["pendiente", "en_curso", "bloqueada"] } },
  });
  return n > 0;
}
