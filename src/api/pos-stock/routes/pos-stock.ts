/**
 * Rutas de stock del POS (/api/pos-stock/...). Requieren JWT: hay que habilitar cada acción
 * para el rol del POS en Settings → Users & Permissions → Roles → Pos-stock (Operador = todas,
 * Cajero = solo `sale`). Nunca al rol Authenticated: son los clientes de la tienda.
 */
const route = (method: 'GET' | 'POST', path: string, handler: string) => ({
  method,
  path,
  handler: `pos-stock.${handler}`,
  config: { policies: [], middlewares: [] },
});

export default {
  routes: [
    route('POST', '/pos-stock/sale', 'sale'),
    route('POST', '/pos-stock/return', 'saleReturn'),
    route('POST', '/pos-stock/purchase', 'purchase'),
    // Venta bajo costo (dic-2026): habilitar las dos al rol que cobra (Cajero y Operador).
    route('POST', '/pos-stock/revisar-costos', 'revisarCostos'),
    route('POST', '/pos-stock/autorizar-bajo-costo', 'autorizarBajoCosto'),
    route('POST', '/pos-stock/transfer', 'transfer'),
    route('POST', '/pos-stock/adjust', 'adjust'),
    route('POST', '/pos-stock/count', 'count'),
    route('POST', '/pos-stock/discard-lot', 'discardLot'),
    route('POST', '/pos-stock/move-all', 'moveAll'),
    route('GET', '/pos-stock/levels', 'levels'),
    route('GET', '/pos-stock/lot-trace', 'lotTrace'),
  ],
};
