/**
 * Revisión previa al cobro. Usa el permiso de crear ventas: quien puede cobrar puede revisar, sin
 * otra casilla que marcar por rol.
 */
export default {
  routes: [
    {
      method: 'POST',
      path: '/ventas-pos/revisar-costo',
      handler: 'venta-pos.revisarCosto',
      config: { auth: { scope: ['api::venta-pos.venta-pos.create'] }, policies: [], middlewares: [] },
    },
  ],
};
