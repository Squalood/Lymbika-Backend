/**
 * venta-pos controller
 *
 * `create` no deja registrar una venta con líneas abajo del costo sin la autorización de un
 * encargado. La comparación la hace el servidor, no el POS: una caja sin recargar tampoco se la
 * salta. Lo autorizado queda en `autorizacionCosto`, que solo se escribe aquí.
 *
 * `revisarCosto` hace la misma revisión sin guardar nada: el POS la pide al abrir el cobro, para
 * avisar antes de recibir el dinero. No sustituye a la de `create`.
 */

import { factories } from '@strapi/strapi';
import { validarAutorizacion } from '../utils/autorizar-costo';
import { lineasAbajoDelCosto, type LineaBajoCosto } from '../utils/bajo-costo';

const UID = 'api::venta-pos.venta-pos';

/** Sin `autorizacionCosto`: si el cliente pudiera mandarla, se autorizaría solo. */
function sinAutorizacion(data: any) {
  if (!data || typeof data !== 'object') return data;
  const { autorizacionCosto: _descartada, ...resto } = data;
  return resto;
}

function rechazo(ctx: any, code: string, message: string, lineas: LineaBajoCosto[]) {
  // 409 y no 401/403: el POS lee esos como "tu sesión no puede vender".
  ctx.status = 409;
  return { data: null, error: { status: 409, name: 'ConflictError', message, details: { code, lineas } } };
}

/** Lo que el encargado vio al autorizar ya no es lo que se va a cobrar (cambió costo, lote o precio). */
function cambioLoAutorizado(vistas: unknown, lineas: LineaBajoCosto[]) {
  // Un POS sin recargar no manda las líneas.
  if (!Array.isArray(vistas)) return false;
  const clave = (ls: any[]) => JSON.stringify(ls.map((l) => [l?.producto, l?.cantidad, l?.precio, l?.costo]));
  return clave(vistas) !== clave(lineas);
}

export default factories.createCoreController(UID, ({ strapi }) => {
  async function abajoDelCosto(data: any): Promise<LineaBajoCosto[]> {
    if (data?.estado === 'cancelada' || !Array.isArray(data?.venta)) return [];
    try {
      const farmacia = typeof data.pharmacies === 'string' ? data.pharmacies : null;
      const costos = await strapi.service('api::pos-stock.stock-core').costosPrevistos({ pharmacy: farmacia, lines: data.venta });
      return lineasAbajoDelCosto(data.venta, costos);
    } catch (e) {
      // No saber el costo no puede dejar a la farmacia sin cobrar.
      strapi.log.error(`[venta-pos] no se pudo revisar el costo de la venta: ${(e as Error).message}`);
      return [];
    }
  }

  return {
    async revisarCosto(ctx: any) {
      const { data, autorizacion } = ctx.request.body ?? {};
      const lineas = await abajoDelCosto(data);
      if (!lineas.length) return { data: { lineas: [] } };
      if (!autorizacion || cambioLoAutorizado(autorizacion.lineas, lineas)) return { data: { lineas } };
      const res = await validarAutorizacion(strapi, autorizacion, ctx.state.user?.id);
      if (res.ok === false) return rechazo(ctx, 'AUTORIZACION_INVALIDA', res.motivo, lineas);
      return { data: { lineas: [] } };
    },

    async create(ctx: any) {
      const { autorizacion, ...body } = ctx.request.body ?? {};
      const data = sinAutorizacion(body.data);
      ctx.request.body = { ...body, data };

      const lineas = await abajoDelCosto(data);
      if (!lineas.length) return super.create(ctx);

      if (!autorizacion || cambioLoAutorizado(autorizacion.lineas, lineas)) {
        const nombres = lineas.map((l) => l.producto).join(', ');
        return rechazo(
          ctx,
          'BAJO_COSTO',
          `Precio abajo del costo: ${nombres}. Necesita autorización de un encargado; si no aparece la ventana para autorizar, recarga la página`,
          lineas
        );
      }
      const res = await validarAutorizacion(strapi, autorizacion, ctx.state.user?.id);
      if (res.ok === false) return rechazo(ctx, 'AUTORIZACION_INVALIDA', res.motivo, lineas);

      data.autorizacionCosto = { ...res.autorizacion, lineas };
      return super.create(ctx);
    },

    async update(ctx: any) {
      if (ctx.request.body?.data) ctx.request.body = { ...ctx.request.body, data: sinAutorizacion(ctx.request.body.data) };
      return super.update(ctx);
    },
  };
});
