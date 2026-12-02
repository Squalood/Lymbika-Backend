/**
 * catalogo-cirugia controller
 *
 * La API pública solo debe ver registros publicados. En Strapi 5 cualquier rol con `find`
 * puede pedir `?status=draft` y recibir los borradores (aquí: procedimientos con sede sin
 * validar). Por eso, salvo para un API token (el importador lo necesita para no duplicar),
 * se fuerza `status=published`. Los campos internos (`fuente`, `sedesPorConfirmar`,
 * `notaValidacion`) son `private` en el schema y no salen en ninguna respuesta.
 */

import { factories } from '@strapi/strapi';

const soloPublicados = (ctx: { state?: { auth?: { strategy?: { name?: string } } }; query: Record<string, unknown> }) => {
  if (ctx.state?.auth?.strategy?.name !== 'api-token') {
    ctx.query = { ...ctx.query, status: 'published' };
  }
};

export default factories.createCoreController('api::catalogo-cirugia.catalogo-cirugia', () => ({
  async find(ctx) {
    soloPublicados(ctx);
    return super.find(ctx);
  },
  async findOne(ctx) {
    soloPublicados(ctx);
    return super.findOne(ctx);
  },
}));
