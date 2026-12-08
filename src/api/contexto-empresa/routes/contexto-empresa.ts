/**
 * Rutas del contexto de empresa. Sin core router: nadie lee ni escribe por la
 * API genérica. Todas exigen `case.find` (equipo); quién ve qué lo decide el
 * controller: solo dirección ve y edita. El equipo lo lee a través de
 * POST /operacion/conocimiento/lectura (registra cada lectura y quita lo
 * confidencial a quien no lo ve).
 */
const equipo = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'GET', path: '/contexto-empresa', handler: 'contexto-empresa.ver', config: equipo },
    { method: 'PUT', path: '/contexto-empresa', handler: 'contexto-empresa.guardar', config: equipo },
    { method: 'POST', path: '/contexto-empresa/propuestas/:documentId', handler: 'contexto-empresa.decidirPropuesta', config: equipo },
  ],
};
