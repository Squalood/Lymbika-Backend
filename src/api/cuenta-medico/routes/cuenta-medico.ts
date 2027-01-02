/**
 * Cuenta personal del médico (30-dic-2026). Entra con los permisos de `case`, como el consultorio;
 * el controller exige que sea la cuenta del doctor y solo lee y escribe lo de ese usuario.
 */
const leer = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'GET', path: '/cuenta-medico', handler: 'cuenta-medico.ver', config: leer },
    { method: 'PUT', path: '/cuenta-medico/lugares/:clave', handler: 'cuenta-medico.guardarLugar', config: escribir },
    { method: 'POST', path: '/cuenta-medico/movimientos', handler: 'cuenta-medico.contar', config: escribir },
    { method: 'POST', path: '/cuenta-medico/movimientos/anular', handler: 'cuenta-medico.anular', config: escribir },
  ],
};
