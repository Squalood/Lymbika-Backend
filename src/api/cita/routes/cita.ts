/**
 * Rutas públicas del agendador (sin el core router: en la API no se lista ni se edita ninguna cita).
 * `auth: false` como el intake de casos: apartar no exige login y el pase se autoriza con el token
 * secreto de la cita. Las rutas del pase llevan dos segmentos para no chocar con nada futuro.
 */
export default {
  routes: [
    { method: "GET", path: "/citas/disponibilidad", handler: "cita.disponibilidad", config: { auth: false, policies: [], middlewares: [] } },
    { method: "POST", path: "/citas", handler: "cita.apartar", config: { auth: false, policies: [], middlewares: [] } },
    { method: "GET", path: "/citas/pase/:token", handler: "cita.pase", config: { auth: false, policies: [], middlewares: [] } },
    { method: "POST", path: "/citas/pase/:token/cancelar", handler: "cita.cancelar", config: { auth: false, policies: [], middlewares: [] } },
    { method: "GET", path: "/citas/pase/:token/calendario.ics", handler: "cita.calendario", config: { auth: false, policies: [], middlewares: [] } },
  ],
};
