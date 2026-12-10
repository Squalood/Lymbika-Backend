/**
 * Permisos del usuario del POS. `mis-permisos` va con `auth: false` a propósito: el controller
 * valida el JWT (ver controllers/permisos.ts), así no hay que habilitar esa ruta en cada rol.
 *
 * `cambiar-sucursal` es lo contrario: una casilla en Users & Permissions (Pos-stock →
 * cambiarSucursal) que el POS lee para dejar cambiar de farmacia. Nadie necesita llamarla.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/pos-stock/mis-permisos',
      handler: 'permisos.misPermisos',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/pos-stock/cambiar-sucursal',
      handler: 'permisos.cambiarSucursal',
      config: { policies: [], middlewares: [] },
    },
  ],
};
