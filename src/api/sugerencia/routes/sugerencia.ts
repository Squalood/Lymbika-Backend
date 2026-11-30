/**
 * Rutas de sugerencias. Sin core router: nadie edita ni borra por API (el
 * estado se cambia en el admin).
 *
 * Ambas exigen `case.find` (quien usa el asistente). Leer además exige perfil
 * técnico, de dirección o `veConfidencial`; eso lo revisa el controller.
 */
export default {
  routes: [
    {
      method: 'POST',
      path: '/sugerencias',
      handler: 'sugerencia.crear',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/sugerencias',
      handler: 'sugerencia.listar',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
  ],
};
