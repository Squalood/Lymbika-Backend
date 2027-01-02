/**
 * Paquetes de cirugía. Sin core router: nadie lee fichas por la API genérica, y ni Public ni
 * Authenticated tienen permisos. Entran el equipo y los médicos con los permisos de `case`
 * (find para leer, update para escribir), como la consulta; el controller decide el resto.
 */
const leer = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'GET', path: '/paquetes-cirugia/mi-perfil', handler: 'paquete-cirugia.miPerfil', config: leer },
    { method: 'PUT', path: '/paquetes-cirugia/perfiles/:doctor', handler: 'paquete-cirugia.corregirPerfil', config: escribir },
    { method: 'GET', path: '/paquetes-cirugia/permisos', handler: 'paquete-cirugia.verPermisos', config: leer },
    { method: 'PUT', path: '/paquetes-cirugia/permisos', handler: 'paquete-cirugia.cambiarPermiso', config: escribir },
    { method: 'GET', path: '/paquetes-cirugia/ultima-solicitud', handler: 'paquete-cirugia.ultimaSolicitud', config: leer },
    { method: 'GET', path: '/paquetes-cirugia/opciones', handler: 'paquete-cirugia.opciones', config: leer },
    { method: 'GET', path: '/paquetes-cirugia/plantillas/:servicio', handler: 'paquete-cirugia.verPlantilla', config: leer },
    { method: 'PUT', path: '/paquetes-cirugia/plantillas/:servicio/protocolo', handler: 'paquete-cirugia.aprobarProtocolo', config: escribir },
    { method: 'PUT', path: '/paquetes-cirugia/plantillas/:servicio/porcentajes', handler: 'paquete-cirugia.porcentajes', config: escribir },
    { method: 'GET', path: '/paquetes-cirugia/caso/:caso', handler: 'paquete-cirugia.verCaso', config: leer },
    { method: 'PUT', path: '/paquetes-cirugia/caso/:caso', handler: 'paquete-cirugia.guardarCaso', config: escribir },
    { method: 'PUT', path: '/paquetes-cirugia/caso/:caso/requisito/:clave', handler: 'paquete-cirugia.requisito', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/caso/:caso/requisito/:clave/conseguir', handler: 'paquete-cirugia.conseguir', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/caso/:caso/cotizacion', handler: 'paquete-cirugia.cotizar', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/caso/:caso/cotizacion/elegir', handler: 'paquete-cirugia.elegirOpcionCotizada', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/caso/:caso/ajuste', handler: 'paquete-cirugia.ajuste', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/caso/:caso/listo', handler: 'paquete-cirugia.listo', config: escribir },
    { method: 'PUT', path: '/paquetes-cirugia/caso/:caso/documento/:clave', handler: 'paquete-cirugia.documento', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/solicitud', handler: 'paquete-cirugia.solicitar', config: escribir },
    { method: 'GET', path: '/paquetes-cirugia', handler: 'paquete-cirugia.mios', config: leer },
    { method: 'POST', path: '/paquetes-cirugia', handler: 'paquete-cirugia.crear', config: escribir },
    { method: 'GET', path: '/paquetes-cirugia/:id', handler: 'paquete-cirugia.ver', config: leer },
    { method: 'PUT', path: '/paquetes-cirugia/:id', handler: 'paquete-cirugia.guardar', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/:id/enviar', handler: 'paquete-cirugia.enviar', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/:id/aprobar', handler: 'paquete-cirugia.aprobar', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/:id/cambios', handler: 'paquete-cirugia.pedirCambios', config: escribir },
    { method: 'PUT', path: '/paquetes-cirugia/:id/porcentajes', handler: 'paquete-cirugia.porcentajesPaquete', config: escribir },
    { method: 'POST', path: '/paquetes-cirugia/:id/precio', handler: 'paquete-cirugia.cambiarPrecio', config: escribir },
  ],
};
