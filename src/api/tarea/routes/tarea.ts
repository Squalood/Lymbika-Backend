/**
 * Rutas de tareas. Sin core router ni borrado: una tarea se cancela, no se borra.
 *
 * Permisos de `case`: listar exige `case.find`; crear y actualizar, `case.update`.
 * El controller limita al especialista a las tareas de sus casos.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/tareas',
      handler: 'tarea.find',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/tareas',
      handler: 'tarea.create',
      config: { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] },
    },
    {
      // Solo sugiere (no escribe): basta con poder ver casos.
      method: 'POST',
      path: '/tareas/reparto',
      handler: 'tarea.reparto',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'PUT',
      path: '/tareas/:id/aceptar',
      handler: 'tarea.aceptar',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      // Fecha de compromiso de una tarea vencida (solo su responsable; lo valida el controller).
      method: 'PUT',
      path: '/tareas/:id/compromiso',
      handler: 'tarea.compromiso',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
    {
      method: 'PUT',
      path: '/tareas/:id',
      handler: 'tarea.update',
      config: { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] },
    },
  ],
};
