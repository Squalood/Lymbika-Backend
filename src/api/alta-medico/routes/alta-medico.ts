/**
 * Alta de médicos desde la liga pública lymbika.com/medicos/alta. Sin sesión: el médico aún no
 * tiene cuenta. Protegida por honeypot, límite por IP y tamaño de archivos; nunca publica nada.
 */
export default {
  routes: [
    {
      method: "POST",
      path: "/alta-medico",
      handler: "alta-medico.enviar",
      config: { auth: false, policies: [], middlewares: [] },
    },
  ],
};
