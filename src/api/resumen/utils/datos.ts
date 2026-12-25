/**
 * Lectura de casos y actividades para los resúmenes, ya con el alcance del
 * usuario (especialista = solo sus casos) y sin casos de prueba en producción.
 * El cálculo vive en `calculo.ts`; aquí solo se arma la entrada.
 */

import { CAMPOS_USUARIO, DoctorAsignado, filtroCasoDeDoctor, miembro } from "../../case/utils/alcance";
import type { ActividadResumen, CasoResumen } from "./calculo";

const CAMPOS_CASO = [
  "documentId",
  "cirugiaRealizadaEn",
  "estadoContacto",
  "caseNumber",
  "fullName",
  "estado",
  "priority",
  "emergencyFlag",
  "nextAction",
  "nextActionDue",
  "nextReviewDate",
  "blocker",
  "surgeryDate",
  "surgeryDateConfirmed",
  "quoteValidUntil",
  "quotePresented",
  "surgeryIndicated",
  "intent",
  "channel",
  "originType",
  "source",
  "landingPath",
  "utm",
  "closeReason",
  "isTest",
  "createdAt",
  "updatedAt",
];

/**
 * En producción los casos `isTest` nunca entran a un resumen ni a un reporte.
 * Fuera de producción sí, para poder probar con datos sintéticos.
 */
export function incluirCasosDePrueba() {
  return process.env.NODE_ENV !== "production";
}

const comoTexto = (v: any) => (v instanceof Date ? v.toISOString() : v == null ? v : String(v));

export async function cargarCasos(strapi: any, doctor: DoctorAsignado | null): Promise<CasoResumen[]> {
  const filtros: any[] = [filtroCasoDeDoctor(doctor)];
  if (!incluirCasosDePrueba()) filtros.push({ isTest: { $ne: true } });
  const filas = await strapi.db.query("api::case.case").findMany({
    where: { $and: filtros },
    select: CAMPOS_CASO,
    populate: { nextActionOwner: { select: CAMPOS_USUARIO }, doctorReferente: { select: ["doctorName"] } },
  });
  return filas.map(({ doctorReferente, ...f }: any) => ({
    ...f,
    referente: doctorReferente?.doctorName ?? null,
    surgeryDate: comoTexto(f.surgeryDate),
    createdAt: comoTexto(f.createdAt),
    updatedAt: comoTexto(f.updatedAt),
    nextActionOwner: f.nextActionOwner ? { id: f.nextActionOwner.id, ...miembro(f.nextActionOwner) } : null,
  }));
}

/** Actividades desde una fecha (instante), con el documentId de su caso. */
export async function cargarActividades(strapi: any, desde: Date, tipos?: string[]): Promise<ActividadResumen[]> {
  const filas = await strapi.db.query("api::actividad.actividad").findMany({
    where: { fecha: { $gte: desde.toISOString() }, ...(tipos ? { tipo: { $in: tipos } } : {}) },
    select: ["tipo", "fecha", "cambios"],
    populate: { caso: { select: ["documentId"] } },
  });
  return filas
    .filter((f: any) => f.caso?.documentId)
    .map((f: any) => ({ casoDocumentId: f.caso.documentId, tipo: f.tipo, fecha: comoTexto(f.fecha), cambios: f.cambios }));
}
