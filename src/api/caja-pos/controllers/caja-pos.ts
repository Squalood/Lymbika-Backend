/**
 * caja-pos controller
 */

import { factories } from '@strapi/strapi';

export default factories.createCoreController('api::caja-pos.caja-pos', () => ({
  /**
   * Solo existe para que "cambiarSucursal" salga como casilla de Caja-pos en Users &
   * Permissions: con ella marcada el POS muestra el botón "Cambiar sucursal" (pasar a otra
   * farmacia con la caja abierta). Al abrir caja siempre se puede elegir farmacia.
   * Si alguien la llama, Strapi ya revisó el permiso, así que responder "permitido" es cierto.
   */
  async cambiarSucursal(ctx: any) {
    ctx.body = { permitido: true };
  },
}));
