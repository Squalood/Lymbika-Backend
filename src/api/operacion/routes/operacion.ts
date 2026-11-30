/**
 * Rutas de operación (encargo LOS). Mismos permisos de `case`: leer exige
 * `case.find`; escribir o disparar, `case.update`. El controller restringe
 * además por perfil (quién dispara rutinas, qué es confidencial).
 */
const leer = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'POST', path: '/operacion/rutinas/:rutina', handler: 'operacion.rutina', config: escribir },
    { method: 'GET', path: '/operacion/hoy', handler: 'operacion.hoy', config: leer },
    { method: 'GET', path: '/operacion/equipo/carga', handler: 'operacion.carga', config: leer },
    { method: 'GET', path: '/operacion/equipo', handler: 'operacion.equipo', config: leer },
    { method: 'POST', path: '/operacion/alertas', handler: 'operacion.alerta', config: escribir },
    { method: 'POST', path: '/operacion/escalar', handler: 'operacion.escalar', config: escribir },
    { method: 'GET', path: '/reportes/cirugias', handler: 'operacion.cirugias', config: leer },
  ],
};
