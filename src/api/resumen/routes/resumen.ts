/**
 * Resúmenes y reporte de origen. Permiso de `case.find`: quien ve casos ve sus
 * resúmenes, sin configurar nada nuevo en Users & Permissions. El envío por
 * correo no tiene ruta: lo dispara el cron (utils/programar.ts).
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/resumenes/diario',
      handler: 'resumen.diario',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/resumenes/semanal',
      handler: 'resumen.semanal',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/reportes/origen',
      handler: 'resumen.origen',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
  ],
};
