/**
 * Rutas públicas del paciente, aparte del core router de `case.ts`.
 *
 * Van con `auth: false`: el intake no exige login, y la vista "Mi caso" se
 * autoriza con el token secreto del caso, no con un rol. Las rutas por token
 * llevan dos segmentos despues de /cases para no chocar con GET /cases/:id.
 */
export default {
  routes: [
    {
      method: 'POST',
      path: '/cases/intake',
      handler: 'case.intake',
      config: { auth: false, policies: [], middlewares: [] },
    },
    // Citas desde las páginas de farmacia (19-dic-2026): horas ocupadas (sin datos del
    // paciente) y apartar una. Públicas como el intake, con el mismo límite por IP.
    {
      method: 'GET',
      path: '/cases/cita/ocupados',
      handler: 'case.citaOcupados',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/cases/cita',
      handler: 'case.apartarCita',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'GET',
      path: '/cases/by-token/:token',
      handler: 'case.porToken',
      config: { auth: false, policies: [], middlewares: [] },
    },
    // Primer pago ($899, incluye la valoración) con Stripe Checkout. Autoriza el token del caso.
    {
      method: 'POST',
      path: '/cases/by-token/:token/pago',
      handler: 'case.primerPago',
      config: { auth: false, policies: [], middlewares: [] },
    },
    {
      method: 'POST',
      path: '/cases/by-token/:token/documents',
      handler: 'case.subirDocumentos',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
