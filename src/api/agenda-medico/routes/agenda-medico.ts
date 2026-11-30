/**
 * Agendas de médicos. Solo lectura por API y solo para el equipo (mismo permiso
 * de lectura que `case`): las agendas se capturan en el admin de Strapi. No hay
 * permiso público: el calendario y el WhatsApp del médico no salen al sitio.
 */
export default {
  routes: [
    {
      method: 'GET',
      path: '/agendas',
      handler: 'agenda-medico.find',
      config: { auth: { scope: ['api::case.case.find'] }, policies: [], middlewares: [] },
    },
  ],
};
