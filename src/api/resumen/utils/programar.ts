/**
 * Programa los resúmenes por correo con hora de Ciudad Juárez:
 * diario 7:30 y semanal lunes 8:00.
 *
 * Apagado salvo RESUMENES_CRON=true: así un `strapi develop` local con datos
 * de prueba no manda correos, y en Render se enciende a propósito. Si el
 * servicio corre en más de una instancia, cada una enviaría su copia: hoy Render
 * corre una sola (mismo supuesto que el rate limit del intake).
 */

import { ZONA_OPERACION } from "../../case/utils/fechas";
import { enviarResumenDiario, enviarResumenSemanal } from "./correo";

export function programarResumenes(strapi) {
  if (process.env.RESUMENES_CRON !== "true") {
    strapi.log.info("[resumen] cron apagado (RESUMENES_CRON != true)");
    return;
  }
  strapi.cron.add({
    resumenDiario: {
      task: ({ strapi }) => enviarResumenDiario(strapi),
      options: { rule: "30 7 * * *", tz: ZONA_OPERACION },
    },
    resumenSemanal: {
      task: ({ strapi }) => enviarResumenSemanal(strapi),
      options: { rule: "0 8 * * 1", tz: ZONA_OPERACION },
    },
  });
  strapi.log.info(`[resumen] cron activo: diario 7:30 y semanal lunes 8:00 (${ZONA_OPERACION})`);
}
