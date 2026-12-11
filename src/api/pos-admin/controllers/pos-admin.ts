import { CASILLAS } from '../utils/secciones';

/**
 * Permisos del POS, sin content type.
 *
 * - `misPermisos` (GET /pos-admin/mis-permisos): rol y acciones que el usuario tiene en Users &
 *   Permissions; el POS las usa para ocultar lo que ese rol no puede usar. No protege nada: eso
 *   lo sigue haciendo Strapi en cada ruta. Va con `auth: false` y valida el JWT aquí (como
 *   case.ts) para que ningún rol necesite una casilla solo para saber qué puede hacer; por eso
 *   su casilla en el panel no hace nada.
 * - `verDashboard`, `verVentas`, …, `verTodasSucursales`, `exportarCSV`: solo existen para ser
 *   casillas (ver ../utils/secciones.ts).
 */
export default ({ strapi }: { strapi: any }) => {
  // Si alguien llama una de estas rutas, Strapi ya revisó la casilla: "permitido" es cierto.
  const casillas = Object.fromEntries(
    CASILLAS.map((casilla) => [
      casilla,
      async (ctx: any) => {
        ctx.body = { permitido: true };
      },
    ])
  );

  return {
    ...casillas,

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
  };
};
