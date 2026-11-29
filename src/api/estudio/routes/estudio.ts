/**
 * Estudios por caso. Permisos de `case` (como actividad y tarea): leer exige
 * `case.find`, registrar o cambiar estado `case.update`. Sin borrado: un
 * estudio se cancela.
 */
export default {
  routes: [
    { method: 'GET', path: '/estudios', handler: 'estudio.find', config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] } },
    { method: 'POST', path: '/estudios', handler: 'estudio.create', config: { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] } },
    { method: 'PUT', path: '/estudios/:id', handler: 'estudio.update', config: { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] } },
  ],
};
