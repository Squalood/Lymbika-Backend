import { reloj, siguienteFolio } from "./agendador";

const CITA = "api::cita.cita";

/**
 * Guarda una cita con su folio. Dos citas a la vez (de médicos distintos: cada uno tiene su fila)
 * pueden calcular el mismo; el unique hace fallar a la segunda y se reintenta. null = no se pudo.
 */
export async function crearCita(strapi: any, data: { zona: string } & Record<string, unknown>): Promise<{ documentId: string; folio: string } | null> {
  for (let intento = 0; intento < 3; intento++) {
    const anio = Number(reloj(new Date(), data.zona).fecha.slice(0, 4));
    const ultimo = await strapi.db.query(CITA).findOne({ where: { folio: { $startsWith: `CITA-${anio}-` } }, orderBy: { folio: "desc" }, select: ["folio"] });
    const folio = siguienteFolio(ultimo?.folio ?? null, anio);
    try {
      const creada = await strapi.documents(CITA).create({ data: { ...data, folio } as any });
      return { documentId: creada.documentId, folio };
    } catch (error) {
      strapi.log.warn(`[cita.crear] intento ${intento + 1} falló con ${folio}`, error);
    }
  }
  strapi.log.error("[cita.crear] no se pudo guardar la cita");
  return null;
}
