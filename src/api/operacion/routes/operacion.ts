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
    { method: 'GET', path: '/operacion/avisos', handler: 'operacion.avisos', config: leer },
    { method: 'GET', path: '/operacion/equipo/carga', handler: 'operacion.carga', config: leer },
    { method: 'GET', path: '/operacion/equipo', handler: 'operacion.equipo', config: leer },
    { method: 'POST', path: '/operacion/alertas', handler: 'operacion.alerta', config: escribir },
    { method: 'POST', path: '/operacion/escalar', handler: 'operacion.escalar', config: escribir },
    { method: 'GET', path: '/reportes/cirugias', handler: 'operacion.cirugias', config: leer },
    // Proyectos sin caso (Regulatorio Farma RC): el controller limita cerrar/reabrir a supervisión o dirección.
    { method: 'GET', path: '/operacion/proyectos', handler: 'operacion.proyectos', config: leer },
    { method: 'PUT', path: '/operacion/proyectos/:clave', handler: 'operacion.estadoProyecto', config: escribir },
    // Registros diarios del equipo y contexto individual (rutinas LOS).
    { method: 'GET', path: '/operacion/mi-rutina', handler: 'registros.miRutina', config: leer },
    { method: 'GET', path: '/registros/tipos', handler: 'registros.tipos', config: leer },
    { method: 'GET', path: '/registros', handler: 'registros.listar', config: leer },
    { method: 'POST', path: '/registros', handler: 'registros.crear', config: escribir },
    // Conocimiento organizacional (C6): el controller decide por nivel (no especialistas) y registra cada lectura.
    { method: 'POST', path: '/operacion/conocimiento/lectura', handler: 'conocimiento.lectura', config: leer },
    { method: 'GET', path: '/operacion/conocimiento/lecturas', handler: 'conocimiento.lecturas', config: leer },
    // Configuración para dirección (el controller exige nivel direccion o direccion_medica).
    { method: 'GET', path: '/operacion/configuracion', handler: 'configuracion.leer', config: leer },
    { method: 'POST', path: '/operacion/configuracion/equipo', handler: 'configuracion.altaPersona', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/equipo/:documentId', handler: 'configuracion.guardarPersona', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/agendas', handler: 'configuracion.crearAgenda', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/agendas/:documentId', handler: 'configuracion.guardarAgenda', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/triage', handler: 'configuracion.guardarTriage', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/citas', handler: 'configuracion.guardarCitas', config: escribir },
    // Correo de las rutinas ({ correoRutinas }) o funciones y horarios del equipo ({ personas: [...] }).
    { method: 'PUT', path: '/operacion/configuracion/rutinas', handler: 'configuracion.guardarRutinas', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/rutinas/vista-previa', handler: 'configuracion.vistaPreviaRutinas', config: escribir },
  ],
};
