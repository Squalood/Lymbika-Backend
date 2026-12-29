const leer = { auth: { scope: ["api::case.case.find"] }, policies: [], middlewares: [] };
const escribir = { auth: { scope: ["api::case.case.update"] }, policies: [], middlewares: [] };

/**
 * Rutas públicas del agendador (sin el core router: en la API no se lista ni se edita ninguna cita).
 * `auth: false` como el intake de casos: apartar no exige login y el pase se autoriza con el token
 * secreto de la cita. Las rutas del pase llevan dos segmentos para no chocar con nada futuro.
 *
 * `/citas/mias` y `vincular` son del paciente con cuenta: `auth: false` porque el controller valida la
 * sesión (`usuarioDeSesion`), sin depender de permisos del rol en el admin.
 *
 * `/citas/panel` es la del dashboard: con sesión y los permisos de `case`, como el resto de la
 * operación; el controller limita al médico a las suyas.
 */
export default {
  routes: [
    { method: "GET", path: "/citas/panel", handler: "panel.listar", config: leer },
    { method: "POST", path: "/citas/panel", handler: "panel.crear", config: escribir },
    { method: "POST", path: "/citas/panel/:documentId/estado", handler: "panel.cambiarEstado", config: escribir },
    { method: "GET", path: "/citas/disponibilidad", handler: "cita.disponibilidad", config: { auth: false, policies: [], middlewares: [] } },
    { method: "POST", path: "/citas", handler: "cita.apartar", config: { auth: false, policies: [], middlewares: [] } },
    { method: "GET", path: "/citas/mias", handler: "cita.mias", config: { auth: false, policies: [], middlewares: [] } },
    { method: "POST", path: "/citas/pase/:token/vincular", handler: "cita.vincular", config: { auth: false, policies: [], middlewares: [] } },
    { method: "GET", path: "/citas/pase/:token", handler: "cita.pase", config: { auth: false, policies: [], middlewares: [] } },
    { method: "POST", path: "/citas/pase/:token/cancelar", handler: "cita.cancelar", config: { auth: false, policies: [], middlewares: [] } },
    { method: "GET", path: "/citas/pase/:token/calendario.ics", handler: "cita.calendario", config: { auth: false, policies: [], middlewares: [] } },
  ],
};
