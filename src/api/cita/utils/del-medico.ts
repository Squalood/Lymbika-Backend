/**
 * Citas de la colección `cita` para las pantallas del médico («Tu día», próximas citas), con la
 * misma forma que las que salen de un caso (`citaConsulta`). Paso 2 de la agenda única
 * (29-dic-2026): mientras haya citas en los dos lados, cada pantalla suma las dos.
 */
import type { CitaProxima } from "../../practica/utils/por-cita";

/** Vigentes de un médico entre dos instantes, por hora. `caso` es null si no está ligada a uno. */
export async function citasVigentes(strapi: any, doctor: string, desde: Date, hasta: Date): Promise<CitaProxima[]> {
  const citas = await strapi.documents("api::cita.cita").findMany({
    filters: { doctor: { documentId: { $eq: doctor } }, estado: { $in: ["apartada", "confirmada"] }, inicio: { $gte: desde.toISOString(), $lte: hasta.toISOString() } },
    fields: ["folio", "estado", "inicio", "nombre", "telefono"],
    populate: { caso: { fields: ["documentId"] } },
    sort: ["inicio:asc"],
    limit: 200,
  } as any);
  return citas.map((c: any) => ({
    caso: c.caso?.documentId ?? null,
    inicio: new Date(c.inicio).toISOString(),
    paciente: String(c.nombre ?? "").trim() || null,
    telefono: c.telefono ?? null,
    confirmada: c.estado === "confirmada",
    folio: c.folio ?? null,
  }));
}

/** Junta las de casos y las de `cita` por hora; la ligada a un caso que ya trae la suya sale una vez. */
export function unirCitas(deCasos: CitaProxima[], citas: CitaProxima[]): CitaProxima[] {
  const conCita = new Set(citas.map((c) => c.caso).filter(Boolean));
  return [...deCasos.filter((c) => !conCita.has(c.caso)), ...citas].sort((a, b) => a.inicio.localeCompare(b.inicio));
}
