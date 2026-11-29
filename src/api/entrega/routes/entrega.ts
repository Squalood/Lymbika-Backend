/**
 * Rutas de entregas. Sin core router: cada persona solo ve y responde lo suyo.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/entregas',
      handler: 'entrega.mias',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/entregas/:id/respuesta',
      handler: 'entrega.responder',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
  ],
};
