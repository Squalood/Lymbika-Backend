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
    {
      // Foto de receta o caja desde las páginas de farmacia (20-dic-2026): solo lee los
      // nombres de los medicamentos; la página los cotiza con el catálogo. Pública como las
      // citas (auth: false), con su propio límite por IP y tope diario.
      method: 'POST',
      path: '/recomendador/receta-foto',
      handler: 'recomendador.recetaFoto',
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
