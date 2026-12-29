/**
 * Horas ya apartadas de un médico, de los dos lugares donde hoy viven sus citas (29-dic-2026):
 * - la colección `cita` (agendador del perfil del doctor, `src/api/cita`);
 * - los casos (`citaConsulta`): página de la farmacia (`POST /cases/cita`) y asistente del equipo.
 *
 * Es la única lectura de horas ocupadas: la usan el agendador, las páginas de farmacia y, por
 * `GET /operacion/citas/apartadas`, el asistente. Quien aparte citas de otra forma debe sumarse
 * aquí, o habrá dos pacientes a la misma hora. Nada de esto está en Google Calendar ni Doctoralia.
 *
 * Solo hora, duración, folio, si vino de una página y si está confirmada: nada del paciente.
 */

export const MAX_DIAS_APARTADAS = 31;

export type CitaApartada = {
  inicio: string;
  /** Minutos. `null` en las de un caso: no lo guarda, dura lo que la consulta del médico. */
  duracion: number | null;
  folio: string | null;
  /** documentId del caso; `null` si la cita no viene de uno. */
  caso: string | null;
  desdeLaPagina: boolean;
  confirmada: boolean;
};

export async function citasApartadas(strapi: any, doctor: string, desde: Date, hasta: Date): Promise<CitaApartada[]> {
  const rango = { $gte: desde.toISOString(), $lt: hasta.toISOString() };
  const [casos, citas] = await Promise.all([
    strapi.documents("api::case.case").findMany({
      filters: {
        selected_doctor: { documentId: { $eq: doctor } },
        citaConsulta: rango,
        estado: { $ne: "closed_lost" },
        $or: [{ estadoContacto: { $null: true } }, { estadoContacto: { $ne: "declino" } }],
      },
      fields: ["citaConsulta", "caseNumber", "source", "citaConfirmada"],
      sort: ["citaConsulta:asc"],
      limit: 500,
    } as any),
    strapi.documents("api::cita.cita").findMany({
      filters: { doctor: { documentId: { $eq: doctor } }, inicio: rango, estado: { $in: ["apartada", "confirmada"] } },
      fields: ["inicio", "duracionMin", "folio", "estado", "origen"],
      populate: { caso: { fields: ["documentId"] } },
      sort: ["inicio:asc"],
      limit: 1000,
    } as any),
  ]);
  // La que agenda el asistente está en los dos lados: cuenta la de `cita`, que trae su duración.
  const ligados = new Set(citas.map((c: any) => c.caso?.documentId).filter(Boolean));
  return [
    ...casos.filter((c: any) => !ligados.has(c.documentId)).map((c: any) => ({
      inicio: c.citaConsulta,
      duracion: null,
      folio: c.caseNumber ?? null,
      caso: c.documentId,
      desdeLaPagina: c.source === "farmacia_cita",
      confirmada: Boolean(c.citaConfirmada),
    })),
    ...citas.map((c: any) => ({
      inicio: c.inicio,
      duracion: c.duracionMin ?? null,
      folio: c.folio ?? null,
      caso: c.caso?.documentId ?? null,
      desdeLaPagina: c.origen !== "panel",
      confirmada: c.estado === "confirmada",
    })),
  ]
    .filter((c) => !Number.isNaN(new Date(c.inicio).getTime()))
    .map((c) => ({ ...c, inicio: new Date(c.inicio).toISOString() }))
    .sort((a, b) => a.inicio.localeCompare(b.inicio));
}
