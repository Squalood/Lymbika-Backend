/**
 * Mantiene de acuerdo la cita y su caso (`cita.caso`, las que agenda el asistente) mientras el caso
 * conserve su copia en `citaConsulta` (agenda única, paso 2). Los llaman los lifecycles: vale para el
 * dashboard, el asistente y el admin. Nunca lanzan: el cambio que los disparó ya quedó guardado.
 */
const CITA = "api::cita.cita";
const CASO = "api::case.case";

/** Se canceló la cita: el caso deja de tenerla. Si el contacto ya declinó, eso se respeta. */
export async function soltarCaso(strapi: any, citaDocumentId: string) {
  try {
    const cita = await strapi.documents(CITA).findOne({ documentId: citaDocumentId, fields: ["inicio"], populate: { caso: { fields: ["citaConsulta", "estadoContacto"] } } });
    const caso = cita?.caso;
    if (!caso?.citaConsulta || new Date(caso.citaConsulta).getTime() !== new Date(cita.inicio).getTime()) return;
    await strapi.documents(CASO).update({
      documentId: caso.documentId,
      data: { citaConsulta: null, citaConfirmada: false, ...(caso.estadoContacto === "agendado" ? { estadoContacto: null } : {}) } as any,
    });
  } catch (error) {
    strapi.log.error(`[cita.caso] no se pudo soltar el caso de la cita ${citaDocumentId}`, error);
  }
}

/** El contacto declinó o el caso se perdió: sus citas por venir se cancelan y la hora queda libre. */
export async function cancelarCitasDelCaso(strapi: any, casoDocumentId: string, declino: boolean) {
  try {
    const citas = await strapi.documents(CITA).findMany({
      filters: { caso: { documentId: { $eq: casoDocumentId } }, estado: { $in: ["apartada", "confirmada"] }, inicio: { $gt: new Date().toISOString() } },
      fields: ["documentId"],
      limit: 20,
    } as any);
    for (const c of citas) {
      await strapi.documents(CITA).update({
        documentId: c.documentId,
        data: { estado: "cancelada", canceladaPor: declino ? "paciente" : "equipo", motivoCancelacion: declino ? "El paciente ya no quiso la consulta." : "Se cerró su caso." } as any,
      });
    }
  } catch (error) {
    strapi.log.error(`[cita.caso] no se pudieron cancelar las citas del caso ${casoDocumentId}`, error);
  }
}
