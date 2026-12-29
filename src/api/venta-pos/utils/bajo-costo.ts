/** Regla pura de "vendido abajo del costo". Precio y costo se comparan por pieza y sin IVA. */

export interface LineaBajoCosto {
  producto: string;
  cantidad: number;
  /** Precio cobrado por pieza, sin IVA. */
  precio: number;
  costo: number;
}

const TASAS: Record<string, number> = { iva8: 0.08, iva16: 0.16 };
const centavos = (n: number) => Math.round(n * 100) / 100;

/**
 * `costos` va por posición; `null` = costo desconocido, y esa línea no se revisa. Un centavo de
 * tolerancia: quitarle el IVA a un precio redondeado puede dar medio centavo menos que el costo.
 */
export function lineasAbajoDelCosto(venta: any[], costos: (number | null)[]): LineaBajoCosto[] {
  return venta.flatMap((l, i) => {
    const costo = costos[i];
    if (costo == null || l?.type === 'service') return [];
    const precio = Number(l.unitPrice ?? 0) / (1 + (TASAS[l.tax] ?? 0));
    if (precio >= costo - 0.011) return [];
    return [{ producto: String(l.productName ?? ''), cantidad: Number(l.quantity ?? 0), precio: centavos(precio), costo }];
  });
}
