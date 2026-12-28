/**
 * Consultas que no se capturaron en el Consultorio (21-dic-2026, Dr. Parra:
 * el asistente registró una consulta, entró como caso nuevo y el contador
 * seguía en 0; la semana salió con 6 consultas «sin doctor»).
 *
 * Una consulta existe aunque nadie haya abierto el Consultorio: la cita que
 * aparta el paciente en la página de la farmacia o la que deja el equipo con
 * el asistente es un caso con `citaConsulta`. Aquí se suman al conteo las de
 * hoy o antes (la de mañana todavía no es consulta) que no tengan ya su hoja
 * en el Consultorio, con el doctor del caso. Declinadas y perdidas no cuentan.
 *
 * Y a la hoja del Consultorio sin doctor se le pone el del caso o el de quien
 * la capturó, si esa cuenta es de un doctor: «sin doctor» queda solo cuando de
 * verdad nadie lo sabe.
 */

export type ConsultaContada = { fecha: string; doctor: string | null; doctorNombre: string | null; caso: string | null; origen: "consultorio" | "agendada" };

/** Hojas del Consultorio + citas agendadas sin hoja, entre `desde` y el final de `hoy` (ISO UTC). */
export function unirConsultas(
  hojas: Array<{ fecha: string; doctor: string | null; doctorNombre: string | null; caso: string | null; doctorCaso?: { id: string; nombre: string } | null; doctorAutor?: { id: string; nombre: string } | null }>,
  citas: Array<{ caso: string; fecha: string; doctor: string | null; doctorNombre: string | null }>,
  hastaIso: string,
): ConsultaContada[] {
  const conHoja = new Set(hojas.map((h) => h.caso).filter(Boolean) as string[]);
  const deHojas = hojas.map((h): ConsultaContada => {
    const respaldo = h.doctor ? null : (h.doctorCaso ?? h.doctorAutor ?? null);
    return { fecha: h.fecha, doctor: h.doctor ?? respaldo?.id ?? null, doctorNombre: h.doctorNombre ?? respaldo?.nombre ?? null, caso: h.caso, origen: "consultorio" };
  });
  const deCitas = citas
    .filter((c) => !conHoja.has(c.caso) && c.fecha <= hastaIso)
    .map((c): ConsultaContada => ({ fecha: c.fecha, doctor: c.doctor, doctorNombre: c.doctorNombre, caso: c.caso, origen: "agendada" }));
  return [...deHojas, ...deCitas];
}

/** Lee hojas y citas desde `desdeIso` hasta el final del día `hoy` (zona de operación ≈ UTC−6/−7: margen hasta las 07:00Z del día siguiente). */
export async function cargarConsultas(strapi: any, desdeIso: string, hastaIso: string, extra: { farmacia?: boolean; detalle?: boolean } = {}) {
  const [hojas, citas] = await Promise.all([
    strapi.db
      .query("api::consulta.consulta")
      .findMany({
        // Las consultas de EJEMPLO (primera vez del médico) no cuentan.
        where: { fecha: { $gte: desdeIso }, $or: [{ esEjemplo: false }, { esEjemplo: { $null: true } }] },
        select: ["fecha", ...(extra.detalle ? ["receta", "pedidoEstado"] : [])],
        populate: {
          doctor: { select: ["documentId", "doctorName"] },
          caso: { select: ["documentId"], populate: { selected_doctor: { select: ["documentId", "doctorName"] } } },
          autor: { select: ["id"], populate: { doctor: { select: ["documentId", "doctorName"] } } },
          ...(extra.farmacia ? { farmacia: { select: ["documentId"] } } : {}),
          ...(extra.detalle ? { cobroConsulta: { select: ["package_label"], populate: { medical_service: { select: ["name"] } } } } : {}),
        },
        limit: 10000,
      })
      .catch(() => []),
    strapi.db
      .query("api::case.case")
      .findMany({
        where: {
          citaConsulta: { $gte: desdeIso, $lte: hastaIso },
          estado: { $ne: "closed_lost" },
          $or: [{ estadoContacto: { $null: true } }, { estadoContacto: { $ne: "declino" } }],
        },
        select: ["documentId", "citaConsulta"],
        populate: { selected_doctor: { select: ["documentId", "doctorName"] } },
        limit: 5000,
      })
      .catch(() => []),
  ]);
  const iso = (v: any) => new Date(v).toISOString();
  const doc = (d: any) => (d?.documentId ? { id: String(d.documentId), nombre: String(d.doctorName ?? "") } : null);
  const unidas = unirConsultas(
    hojas.map((h: any) => ({
      fecha: iso(h.fecha),
      doctor: h.doctor?.documentId ?? null,
      doctorNombre: h.doctor?.doctorName ?? null,
      caso: h.caso?.documentId ?? null,
      doctorCaso: doc(h.caso?.selected_doctor),
      doctorAutor: doc(h.autor?.doctor),
    })),
    citas.map((c: any) => ({ caso: String(c.documentId), fecha: iso(c.citaConsulta), doctor: c.selected_doctor?.documentId ?? null, doctorNombre: c.selected_doctor?.doctorName ?? null })),
    hastaIso,
  );
  return { unidas, hojas };
}
