import { CASILLAS, ruta } from '../utils/secciones';

/**
 * `mis-permisos` va con `auth: false` a propósito (el controller valida el JWT). Las de
 * casillas sí piden permiso: Pos-admin → verDashboard, verVentas, …, verTodasSucursales, exportarCSV.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/pos-admin/mis-permisos',
      handler: 'pos-admin.misPermisos',
      config: { auth: false, policies: [], middlewares: [] },
    },
    ...CASILLAS.map((casilla) => ({
      method: 'GET',
      path: ruta(casilla),
      handler: `pos-admin.${casilla}`,
      config: { policies: [], middlewares: [] },
    })),
  ],
};
