/**
 * Citas de especialidad (agendar, confirmar o reprogramar una consulta con un
 * especialista) tienen un dueño fijo: el responsable del procedimiento
 * `citas-especialidad` (Configuración › Citas de especialidad), o su respaldo
 * si el responsable está fuera de su horario. Sin procedimiento, las tareas de
 * este tipo se reparten como las de agenda (área "agenda").
 */

import { CAMPOS_MIEMBRO, elegirDisponible } from "./equipo";

export const CLAVE_CITAS = "citas-especialidad";

export async function responsableDeCitas(strapi: any, ahora: Date = new Date()) {
  const proc = await strapi.db.query("api::procedimiento.procedimiento").findOne({
    where: { clave: CLAVE_CITAS, activo: { $ne: false } },
    populate: { responsable: { select: [...CAMPOS_MIEMBRO, "blocked"] }, respaldo: { select: [...CAMPOS_MIEMBRO, "blocked"] } },
  });
  const lista = [proc?.responsable, proc?.respaldo].filter((u) => u && !u.blocked);
  return lista.length ? elegirDisponible(lista, ahora) : null;
}
