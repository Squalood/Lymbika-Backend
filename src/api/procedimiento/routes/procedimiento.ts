/**
 * Guía operativa. Solo lectura por API: los procedimientos se capturan y editan
 * en el admin de Strapi (Content Manager). Mismo permiso de lectura que `case`.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/procedimientos',
      handler: 'procedimiento.find',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
  ],
};
