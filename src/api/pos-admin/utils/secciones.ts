/**
 * Secciones del admin del POS. Cada una es una casilla de "Pos-admin" en Users & Permissions
 * (verDashboard, verVentas, …): el rol que la tiene marcada ve esa sección en el POS.
 *
 * Son casillas aparte de los permisos de datos a propósito: el cajero necesita leer ventas,
 * cajas y devoluciones para vender y cerrar caja, así que con los permisos de datos nunca se le
 * podría ocultar "Historial de Ventas". El POS pide las dos cosas (casilla y datos), para que una
 * sección marcada no abra a medias si al rol le falta leer algo.
 *
 * Sección nueva = agregarla aquí y en `point-of-sale/src/lib/admin-secciones.ts`.
 */
export const SECCIONES_ADMIN = [
  'Dashboard',
  'Ventas',
  'Cajas',
  'Devoluciones',
  'Facturas',
  'Compras',
  'Productos',
  'Traspasos',
  'Stock',
  'Caducidades',
  'Lotes',
] as const;

/** Casilla de una sección: Dashboard → verDashboard. */
export const casillaSeccion = (seccion: string) => `ver${seccion}`;

/**
 * Casillas que no son una sección:
 * - verTodasSucursales: ve los historiales (ventas, cajas, devoluciones, facturas, compras) de
 *   todas las farmacias. Sin ella, solo los de la farmacia de su computadora.
 * - exportarCSV: ve los botones de descargar CSV (historiales, dashboard, caducidades, rastreo
 *   de lotes). El CSV del catálogo de Productos va aparte, con export.exportProducts.
 * - editarPrecio: puede teclear el precio de una línea en el carrito del POS (en la práctica,
 *   hacer descuentos). La venta registra esas líneas con precioManual y su precioLista.
 * - autorizarBajoCosto: el ENCARGADO que la tiene puede autorizar, con su usuario y clave,
 *   que el cajero venda un producto por debajo del costo (POST /pos-stock/autorizar-bajo-costo
 *   revisa esta casilla en el rol del encargado, no en el de quien cobra).
 */
export const OTRAS_CASILLAS = ['verTodasSucursales', 'exportarCSV', 'editarPrecio', 'autorizarBajoCosto'] as const;

/** Todas las casillas de Pos-admin (nombre de la acción en Users & Permissions). */
export const CASILLAS: string[] = [...SECCIONES_ADMIN.map(casillaSeccion), ...OTRAS_CASILLAS];

/** Ruta de una casilla: verTodasSucursales → /pos-admin/ver-todas-sucursales. */
export const ruta = (casilla: string) =>
  `/pos-admin/${casilla.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`;
