/**
 * Citas ya apartadas de un médico (21-dic-2026, Dr. Parra: «¿el asistente u
 * operador puede agendarle?»). Las citas que el paciente aparta en la página de
 * la farmacia (`POST /cases/cita`) viven solo en el caso (`citaConsulta`), no en
 * Google Calendar ni en Doctoralia, así que el asistente del equipo no las veía
 * al buscar horarios o proponer una cita. Esta lectura le da las horas ocupadas,
 * con el mismo criterio que la página (`citasDelDoctor` en el controller de
 * `case`): no cuentan las perdidas ni las declinadas.
 *
 * Solo hora, folio, si vino de la página y si el paciente la confirmó: nada del
 * paciente.
 */

export const MAX_DIAS_APARTADAS = 31;

export type CitaApartada = { inicio: string; folio: string | null; caso: string; desdeLaPagina: boolean; confirmada: boolean };

export async function citasApartadas(strapi: any, doctor: string, desde: Date, hasta: Date): Promise<CitaApartada[]> {
  const casos = await strapi.documents("api::case.case").findMany({
    filters: {
      selected_doctor: { documentId: { $eq: doctor } },
      citaConsulta: { $gte: desde.toISOString(), $lt: hasta.toISOString() },
      estado: { $ne: "closed_lost" },
      $or: [{ estadoContacto: { $null: true } }, { estadoContacto: { $ne: "declino" } }],
    },
    fields: ["citaConsulta", "caseNumber", "source", "citaConfirmada"],
    sort: ["citaConsulta:asc"],
    limit: 500,
  } as any);
  return casos
    .filter((c: any) => !Number.isNaN(new Date(c.citaConsulta).getTime()))
    .map((c: any) => ({
      inicio: new Date(c.citaConsulta).toISOString(),
      folio: c.caseNumber ?? null,
      caso: c.documentId,
      desdeLaPagina: c.source === "farmacia_cita",
      confirmada: Boolean(c.citaConfirmada),
    }));
}
