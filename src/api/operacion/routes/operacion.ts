/**
 * Rutas de operación (encargo LOS). Mismos permisos de `case`: leer exige
 * `case.find`; escribir o disparar, `case.update`. El controller restringe
 * además por perfil (quién dispara rutinas, qué es confidencial).
 */
const leer = { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ['api::case.case.update'] }, policies: [], middlewares: [] };
// Grupo de WhatsApp del equipo: servidor a servidor con X-Grupo-Clave (lo valida el controller; sin GRUPO_WHATSAPP_CLAVE, 404).
const grupo = { auth: false, policies: [], middlewares: [] };

// A dónde entra cada cuenta (acceso.ts): validan el JWT en el controller para que un médico que
// aún tiene el rol de cliente pueda consultarlas sin permisos nuevos en Authenticated.
const sesionPropia = { auth: false, policies: [], middlewares: [] };

export default {
  routes: [
    { method: 'GET', path: '/operacion/mi-acceso', handler: 'acceso.miAcceso', config: sesionPropia },
    { method: 'GET', path: '/operacion/mi-entorno', handler: 'acceso.miEntorno', config: sesionPropia },
    { method: 'POST', path: '/operacion/solicitud-medico', handler: 'acceso.solicitudMedico', config: sesionPropia },
    { method: 'PUT', path: '/operacion/mi-vista', handler: 'acceso.miVista', config: sesionPropia },
    { method: 'POST', path: '/operacion/rutinas/:rutina', handler: 'operacion.rutina', config: escribir },
    { method: 'GET', path: '/operacion/hoy', handler: 'operacion.hoy', config: leer },
    { method: 'GET', path: '/operacion/avisos', handler: 'operacion.avisos', config: leer },
    { method: 'GET', path: '/operacion/equipo/carga', handler: 'operacion.carga', config: leer },
    { method: 'GET', path: '/operacion/equipo/estado', handler: 'operacion.estadoEquipo', config: leer },
    { method: 'GET', path: '/operacion/panorama', handler: 'operacion.panorama', config: leer },
    { method: 'GET', path: '/operacion/cortes', handler: 'operacion.cortes', config: leer },
    { method: 'GET', path: '/operacion/puntos', handler: 'operacion.puntos', config: leer },
    { method: 'GET', path: '/operacion/precios', handler: 'operacion.precios', config: leer },
    // Citas ya apartadas de un médico (página de farmacia o asistente): solo horas y folios.
    { method: 'GET', path: '/operacion/citas/apartadas', handler: 'operacion.citasApartadas', config: leer },
    { method: 'GET', path: '/operacion/semana/pedir', handler: 'operacion.quePedirSemana', config: leer },
    { method: 'GET', path: '/operacion/atrasadas', handler: 'operacion.atrasadas', config: leer },
    { method: 'POST', path: '/operacion/atrasadas/depurar', handler: 'operacion.depurarAtrasadas', config: escribir },
    { method: 'PUT', path: '/operacion/puntos', handler: 'operacion.configurarPunto', config: escribir },
    // Mensajes directos del día (sin grupo de Meta): lista por persona con wa.me y sus respuestas.
    { method: 'GET', path: '/operacion/pm/mensajes', handler: 'grupo.pmMensajes', config: escribir },
    { method: 'POST', path: '/operacion/pm/reporte', handler: 'grupo.pmReporte', config: escribir },
    { method: 'GET', path: '/operacion/equipo', handler: 'operacion.equipo', config: leer },
    { method: 'POST', path: '/operacion/alertas', handler: 'operacion.alerta', config: escribir },
    { method: 'POST', path: '/operacion/escalar', handler: 'operacion.escalar', config: escribir },
    { method: 'GET', path: '/reportes/cirugias', handler: 'operacion.cirugias', config: leer },
    { method: 'POST', path: '/operacion/grupo/identificar', handler: 'grupo.identificar', config: grupo },
    { method: 'POST', path: '/operacion/grupo/sesion', handler: 'grupo.sesion', config: grupo },
    { method: 'GET', path: '/operacion/grupo/equipo', handler: 'grupo.equipo', config: grupo },
    { method: 'GET', path: '/operacion/grupo/resumen', handler: 'grupo.resumen', config: grupo },
    { method: 'POST', path: '/operacion/grupo/resumen/enviado', handler: 'grupo.resumenEnviado', config: grupo },
    // PM del grupo: pendientes numerados, revisiones, respuestas («1 hecho») y marcador.
    { method: 'GET', path: '/operacion/grupo/pm/:momento', handler: 'grupo.pm', config: grupo },
    { method: 'POST', path: '/operacion/grupo/pm/enviado', handler: 'grupo.pmEnviado', config: grupo },
    { method: 'POST', path: '/operacion/grupo/pm/respuesta', handler: 'grupo.pmRespuesta', config: grupo },
    { method: 'POST', path: '/operacion/grupo/pm/plan', handler: 'grupo.pmPlan', config: grupo },
    { method: 'POST', path: '/operacion/grupo/pm/detectar', handler: 'grupo.pmDetectar', config: grupo },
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
    // Semana de construir empresa (reparto del lunes, propuestas del viernes): el controller exige dirección.
    { method: 'GET', path: '/operacion/semana', handler: 'semana.ver', config: leer },
    { method: 'POST', path: '/operacion/semana/reparto/:documentId', handler: 'semana.reparto', config: escribir },
    { method: 'POST', path: '/operacion/semana/propuestas/:documentId/:indice', handler: 'semana.propuesta', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/equipo', handler: 'configuracion.altaPersona', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/equipo/:documentId', handler: 'configuracion.guardarPersona', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/doctores', handler: 'configuracion.activarDoctor', config: escribir },
    // Activa con un botón a quien mandó su registro corto (dirección ya verificó la cédula).
    { method: 'POST', path: '/operacion/configuracion/solicitudes/:documentId', handler: 'configuracion.activarSolicitud', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/asistentes', handler: 'configuracion.asisteA', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/agendas', handler: 'configuracion.crearAgenda', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/agendas/:documentId', handler: 'configuracion.guardarAgenda', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/triage', handler: 'configuracion.guardarTriage', config: escribir },
    { method: 'PUT', path: '/operacion/configuracion/citas', handler: 'configuracion.guardarCitas', config: escribir },
    // Acuerdos con los médicos administrados (cuota por consulta/procedimiento): solo dirección.
    { method: 'GET', path: '/operacion/configuracion/acuerdos', handler: 'configuracion.leerAcuerdos', config: leer },
    { method: 'PUT', path: '/operacion/configuracion/acuerdos', handler: 'configuracion.guardarAcuerdos', config: escribir },
    // Correo de las rutinas ({ correoRutinas }) o funciones y horarios del equipo ({ personas: [...] }).
    { method: 'PUT', path: '/operacion/configuracion/rutinas', handler: 'configuracion.guardarRutinas', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/archivar', handler: 'configuracion.archivarTareas', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/archivar/deshacer', handler: 'configuracion.deshacerArchivo', config: escribir },
    { method: 'POST', path: '/operacion/configuracion/rutinas/vista-previa', handler: 'configuracion.vistaPreviaRutinas', config: escribir },
    // «Mi trabajo» y recorrido especialista → equipo → especialista (el controller restringe por perfil y caso).
    { method: 'GET', path: '/operacion/mi-trabajo', handler: 'trabajo.miTrabajo', config: leer },
    { method: 'GET', path: '/operacion/trabajo/caso/:documentId', handler: 'trabajo.caso', config: leer },
    { method: 'POST', path: '/operacion/coordinar', handler: 'trabajo.coordinar', config: escribir },
    { method: 'POST', path: '/operacion/trabajo/:id/tomar', handler: 'trabajo.tomar', config: escribir },
    { method: 'POST', path: '/operacion/trabajo/:id/borrador', handler: 'trabajo.borrador', config: escribir },
    { method: 'POST', path: '/operacion/trabajo/:id/enviado', handler: 'trabajo.enviado', config: escribir },
    { method: 'POST', path: '/operacion/trabajo/:id/resolver', handler: 'trabajo.resolver', config: escribir },
    { method: 'POST', path: '/operacion/trabajo/:id/indicacion', handler: 'trabajo.indicacion', config: escribir },
    { method: 'POST', path: '/operacion/estudios/:id/incorporar', handler: 'trabajo.incorporar', config: escribir },
  ],
};
