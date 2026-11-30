/**
 * Rutas de la bitácora. Sin core router: solo listar y anotar.
 *
 * Los permisos son los de `case` (sin configurar nada nuevo en Users &
 * Permissions): ver la bitácora exige `case.find` y anotar exige `case.update`.
 * El controller además limita al especialista a sus casos.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/actividades',
      handler: 'actividad.find',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/actividades',
      handler: 'actividad.create',
      config: { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] },
    },
  ],
};
