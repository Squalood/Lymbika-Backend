/**
 * Casilla Caja-pos → cambiarSucursal (ver el controller). Va en singular (`/caja-pos/...`)
 * para no chocar con `GET /cajas-pos/:id` del router de fábrica.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/caja-pos/cambiar-sucursal',
      handler: 'caja-pos.cambiarSucursal',
      config: { policies: [], middlewares: [] },
    },
  ],
};
