/**
 * Lo que escribe el ritmo de la jornada (las reglas están en jornada.ts):
 * - al completar una tarea, se asigna de inmediato la siguiente sin
 *   responsable de su área, por prioridad;
 * - si no hay, o si tiene menos de 5 pendientes, se completa su día con
 *   tareas de captura (una por tipo y día: opKey `captura:<clave>:<persona>:<día>`).
 * Solo dentro de su jornada. Nunca lanza: si algo falla, la tarea que se
 * completó ya quedó guardada.
 */

import { hoyLocal } from "../../case/utils/fechas";
import { dentroDeHorario, miembroPorId, type Miembro } from "./equipo";
import { candidataDelArea, capturasPorCrear, opKeyCaptura, textoCorto } from "./jornada";
import { cargarSnapshot, type Snapshot } from "./snapshot";
import { crearTareaServidor } from "./tareas";

export async function completarConCaptura(strapi: any, m: Miembro, s: Snapshot, hoy: string, ahora: Date) {
  let creadas = 0;
  for (const item of capturasPorCrear(m, s, hoy, ahora)) {
    try {
      const r = await crearTareaServidor(strapi, {
        titulo: item.titulo,
        tipo: item.tipo,
        origen: "agente",
        prioridad: "normal",
        vencimiento: hoy,
        opKey: opKeyCaptura(item.clave, m, hoy),
        responsableFijoId: m.id,
        minutos: 15,
      });
      if (r.creada) creadas++;
    } catch (error: any) {
      strapi.log.error(`[operacion] captura ${item.clave} de ${m.nombre}: ${error.message}`);
    }
  }
  return creadas;
}

/** Después de completar una tarea: la siguiente de su área, o captura. Devuelve la tarea asignada. */
export async function asignarSiguiente(strapi: any, userId: number, ahora = new Date()) {
  try {
    const m = await miembroPorId(strapi, userId);
    if (!m || !dentroDeHorario(m, ahora)) return null;
    const hoy = hoyLocal(ahora);
    const s = await cargarSnapshot(strapi, hoy);
    const candidata = candidataDelArea(m, s);
    if (candidata) {
      await strapi.documents("api::tarea.tarea").update({
        documentId: candidata.documentId,
        data: { responsable: m.id, aceptacion: "aceptada", responsableSugerido: null } as any,
      });
      return { documentId: candidata.documentId, titulo: textoCorto(candidata), asignada: true };
    }
    await completarConCaptura(strapi, m, s, hoy, ahora);
    return null;
  } catch (error: any) {
    strapi.log.error(`[operacion] siguiente tarea para ${userId}: ${error.message}`);
    return null;
  }
}
