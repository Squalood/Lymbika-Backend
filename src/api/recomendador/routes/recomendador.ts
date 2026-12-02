export default {
  routes: [
    {
      // Chat del recomendador de productos de lymbika.com. Público: se habilita al rol
      // Public en Users & Permissions (recomendador.chat), en cada entorno. Además se
      // enciende con RECOMENDADOR_ACTIVO=true (docs/recomendador.md).
      method: 'POST',
      path: '/recomendador/chat',
      handler: 'recomendador.chat',
      config: {
        policies: [],
        middlewares: [],
      },
    },
  ],
};
