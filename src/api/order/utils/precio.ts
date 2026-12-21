/**
 * Precio de la tienda en línea: el mismo para todos, sin membresía (Dr. Parra, 21-dic-2026).
 * Es `priceMember`, el que ya paga cualquier cliente en las farmacias; si falta, o en los pocos
 * productos donde `price` es menor, `price`. Sin IVA desglosado, igual que antes.
 * El frontend repite esta regla en `lib/precio-tienda.ts`: se cambian juntos.
 */
export function precioTienda(p: { price?: unknown; priceMember?: unknown }): number | null {
  const validos = [Number(p.priceMember), Number(p.price)].filter((n) => Number.isFinite(n) && n > 0);
  return validos.length ? Math.min(...validos) : null;
}
