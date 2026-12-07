/**
 * Rutas de aprendizajes. Sin core router: nadie crea, edita ni borra por la
 * API genérica. Todas exigen `case.find` (quien usa el asistente); listar y
 * guardar además exigen dirección (lo revisa el controller).
 */
const equipo = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'POST', path: '/aprendizajes', handler: 'aprendizaje.crear', config: equipo },
    { method: 'GET', path: '/aprendizajes/activos', handler: 'aprendizaje.activos', config: equipo },
    { method: 'GET', path: '/aprendizajes', handler: 'aprendizaje.listar', config: equipo },
    { method: 'PUT', path: '/aprendizajes/:documentId', handler: 'aprendizaje.guardar', config: equipo },
  ],
};
