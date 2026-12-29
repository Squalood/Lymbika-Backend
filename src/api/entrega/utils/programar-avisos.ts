/**
 * Tarea programada del agente proactivo del médico (28-dic-2026, Dr. Parra: «calcula avisos y
 * retrasos con tarea programada, no solo al abrir Inicio, sin duplicar»).
 *
 * Cada hora de 7:00 a 20:00 (hora de Ciudad Juárez) calcula, para cada médico con el interruptor
 * encendido, sus avisos nuevos y las alertas de retraso al responsable y a dirección. Es la misma
 * cuenta que hace Inicio, con las mismas claves únicas y el mismo candado: correr de más no duplica.
 * Sin `AGENTE_PROACTIVO_MEDICOS` no se programa nada.
 */

import { ZONA_OPERACION } from "../../case/utils/fechas";
import { avisosProgramados } from "../controllers/aviso-medico";

export const REGLA_AVISOS_MEDICO = "0 7-20 * * *";

export function programarAvisosMedico(strapi: any, valor = process.env.AGENTE_PROACTIVO_MEDICOS) {
  if (!String(valor ?? "").trim()) {
    strapi.log.info("[aviso-medico] tarea programada apagada (sin AGENTE_PROACTIVO_MEDICOS)");
    return false;
  }
  // En la suite local se corre a mano (POST /avisos-medico/programado): así no cae a media prueba.
  if (process.env.AGENTE_PROACTIVO_PRUEBAS === "true") {
    strapi.log.info("[aviso-medico] tarea programada no se agenda en pruebas (se corre a mano)");
    return false;
  }
  strapi.cron.add({
    avisosMedico: {
      task: async ({ strapi }) => {
        const r = await avisosProgramados(strapi);
        strapi.log.info(`[aviso-medico] programado: ${r.map((x) => `${x.medico} ${x.avisos}${x.error ? " (error)" : ""}`).join(", ") || "sin médicos"}`);
      },
      options: { rule: REGLA_AVISOS_MEDICO, tz: ZONA_OPERACION },
    },
  });
  strapi.log.info(`[aviso-medico] tarea programada: cada hora de 7 a 20 (${ZONA_OPERACION})`);
  return true;
}
