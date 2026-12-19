/**
 * Conteo de las páginas de farmacia (dic-2026). Sin core router.
 *
 * `POST /conteos` lo llama la página pública (sin JWT): entra con el permiso público de
 * `doctor.find`, como `/practicas/publico`, sin tocar el admin. Solo suma totales.
 * `GET /conteos/resumen` es del equipo (permiso `case.find`, como el panel de prácticas).
 */
const publico = { auth: { scope: ['api::doctor.doctor.find'] }, policies: [], middlewares: [] };
const leer = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'POST', path: '/conteos', handler: 'conteo.sumar', config: publico },
    { method: 'GET', path: '/conteos/resumen', handler: 'conteo.resumen', config: leer },
  ],
};
