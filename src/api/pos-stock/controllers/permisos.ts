/**
 * GET /api/pos-stock/mis-permisos — acciones que el rol del usuario tiene habilitadas en
 * Users & Permissions (p. ej. "api::venta-pos.venta-pos.find").
 *
 * El POS las usa para ocultar las secciones y botones que ese rol no puede usar (un cajero no
 * ve Compras ni Facturas). No protege nada: eso lo sigue haciendo Strapi en cada ruta.
 *
 * La ruta va con `auth: false` y el JWT se valida aquí, como en case.ts: así ningún rol
 * necesita una casilla extra solo para saber qué puede hacer. Sin JWT válido → 401.
 */
export default ({ strapi }: { strapi: any }) => ({
  async misPermisos(ctx: any) {
    const header = ctx.request.header.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      return ctx.unauthorized('Falta la sesión.');
    }

    let id: number;
    try {
      const payload = await strapi
        .plugin('users-permissions')
        .service('jwt')
        .verify(header.slice('Bearer '.length));
      id = Number(payload?.id);
    } catch {
      return ctx.unauthorized('La sesión no es válida o ya venció.');
    }
    if (!Number.isInteger(id) || id <= 0) return ctx.unauthorized('La sesión no es válida.');

    const user = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: { id },
      select: ['id', 'blocked'],
      populate: { role: { select: ['id', 'name', 'type'] } },
    });
    // Mismo criterio que la autenticación del plugin: usuario bloqueado o sin rol = sin sesión.
    if (!user || user.blocked || !user.role) return ctx.unauthorized('La sesión no es válida.');

    const permisos = await strapi.db.query('plugin::users-permissions.permission').findMany({
      where: { role: user.role.id },
      select: ['action'],
    });

    ctx.body = {
      rol: { name: user.role.name, type: user.role.type },
      permisos: permisos.map((p: { action: string }) => p.action).sort(),
    };
  },

  /**
   * Solo existe para que "cambiarSucursal" salga como casilla del rol en Users & Permissions:
   * con ella marcada el POS deja elegir otra farmacia (botón del navbar y selector de la
   * apertura); sin ella la computadora se queda en su farmacia. Si alguien la llama, Strapi
   * ya revisó el permiso, así que responder "permitido" es cierto.
   */
  async cambiarSucursal(ctx: any) {
    ctx.body = { permitido: true };
  },
});
