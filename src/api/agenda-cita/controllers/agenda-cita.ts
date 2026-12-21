/**
 * agenda-cita controller. Sin rutas públicas: la agenda se edita en el admin y el público solo ve
 * las horas libres que calcula GET /citas/disponibilidad.
 */

import { factories } from "@strapi/strapi";

export default factories.createCoreController("api::agenda-cita.agenda-cita");
