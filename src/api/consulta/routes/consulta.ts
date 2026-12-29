/**
 * Rutas de la consulta del doctor. Sin core router: nadie lista consultas por
 * la API genérica. El doctor y dirección médica entran con los permisos de
 * `case` (find para leer, update para escribir); el controller decide qué ve
 * cada quien. La farmacia (POS) entra con el permiso de crear ventas y solo
 * recibe el pedido (qué surtir), nunca la nota clínica.
 */
const leer = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] };
const pos = { auth: { scope: ['api::venta-pos.venta-pos.create'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'GET', path: '/consultas', handler: 'consulta.listar', config: leer },
    { method: 'GET', path: '/consultas/doctor/membrete', handler: 'consulta.membrete', config: leer },
    { method: 'PUT', path: '/consultas/doctor/membrete', handler: 'consulta.guardarMembrete', config: escribir },
    { method: 'GET', path: '/consultas/doctor/tratamientos', handler: 'consulta.tratamientos', config: leer },
    { method: 'POST', path: '/consultas/doctor/tratamientos', handler: 'consulta.guardarTratamiento', config: escribir },
    { method: 'DELETE', path: '/consultas/doctor/tratamientos/:tratamiento', handler: 'consulta.borrarTratamiento', config: escribir },
    { method: 'GET', path: '/consultas/doctor/productos', handler: 'consulta.productos', config: leer },
    { method: 'GET', path: '/consultas/doctor/clinica', handler: 'consulta.clinica', config: leer },
    { method: 'PUT', path: '/consultas/doctor/clinica', handler: 'consulta.guardarClinica', config: escribir },
    { method: 'GET', path: '/consultas/doctor/casos', handler: 'consulta.casos', config: leer },
    { method: 'GET', path: '/consultas/doctor/resumen', handler: 'consulta.resumen', config: leer },
    { method: 'GET', path: '/consultas/doctor/primera-vez', handler: 'consulta.primeraVez', config: leer },
    { method: 'PUT', path: '/consultas/doctor/primera-vez', handler: 'consulta.guardarPrimeraVez', config: escribir },
    { method: 'POST', path: '/consultas/doctor/dictado', handler: 'consulta.dictado', config: escribir },
    { method: 'POST', path: '/consultas/doctor/coordinar', handler: 'consulta.coordinarSinConsulta', config: escribir },
    { method: 'GET', path: '/consultas/pos/pedidos', handler: 'consulta.pedidosFarmacia', config: pos },
    { method: 'POST', path: '/consultas/pos/:id/surtir', handler: 'consulta.surtir', config: pos },
    { method: 'GET', path: '/consultas/:id', handler: 'consulta.ver', config: leer },
    { method: 'POST', path: '/consultas', handler: 'consulta.crear', config: escribir },
    { method: 'PUT', path: '/consultas/:id', handler: 'consulta.actualizar', config: escribir },
    { method: 'POST', path: '/consultas/:id/pedido', handler: 'consulta.pedido', config: escribir },
    { method: 'POST', path: '/consultas/:id/seguimiento', handler: 'consulta.seguimiento', config: escribir },
    { method: 'POST', path: '/consultas/:id/agente', handler: 'consulta.agente', config: escribir },
    { method: 'POST', path: '/consultas/:id/referir', handler: 'consulta.referir', config: escribir },
    { method: 'POST', path: '/consultas/:id/coordinar', handler: 'consulta.coordinar', config: escribir },
  ],
};
