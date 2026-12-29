/**
 * Stock por ubicación para el POS.
 *
 * Una **ubicación** es el documentId de una farmacia, o `null` para la **bodega central**.
 *
 * - `product.stock_central` es el **total** del producto en todas las ubicaciones.
 * - Cada farmacia lleva su stock en una fila de `pharmacy-stock` (una por par producto-farmacia,
 *   garantizado por `pairKey` + índice único en bootstrap).
 * - La **bodega no se guarda: se calcula** como `total − Σ farmacias`. Así los tres números
 *   cuadran por construcción.
 * - Los lotes (`inventory-lot`) pertenecen a una ubicación por su relación `pharmacy`
 *   (sin farmacia = bodega).
 *
 * Un movimiento en una ubicación (venta, compra, devolución, merma, ajuste) mueve esa ubicación
 * **y** el total. Un traspaso resta del origen y suma al destino: el total no cambia.
 *
 * Reglas que no se pueden romper:
 *
 * 1. **Todo movimiento corre dentro de `strapi.db.transaction`**, con las filas bloqueadas
 *    (`FOR UPDATE`) antes de leerlas. El cliente nunca manda el valor resultante: manda el
 *    documento (venta, compra…) o el delta, y el servidor calcula sobre el valor bloqueado.
 *    Así dos cajas vendiendo el mismo producto ya no se pisan.
 * 2. **`stock_central` se escribe con SQL sobre `document_id`**, nunca por el Document
 *    Service: el servicio REST publica por defecto (`status: 'published'`), y un PUT de
 *    stock re-publicaba el borrador completo del producto. Por `document_id` se actualizan
 *    a la vez la fila borrador y la publicada, sin tocar `publishedAt`.
 * 3. **Cada operación deja una fila en `stock-operation` con `opKey` único.** Reintentar la
 *    misma venta/compra/devolución devuelve el resultado anterior sin volver a aplicarla.
 * 4. **Orden de bloqueo fijo: primero las filas del producto, luego las de sus farmacias.**
 *    Evita interbloqueos entre dos operaciones sobre el mismo producto.
 */

type Loc = string | null;

import {
  FrenoIntentos,
  VIGENCIA_MS,
  alertaDe,
  cubre,
  evaluarLinea,
  firmarAutorizacion,
  leerAutorizacion,
  limpiarMotivo,
  type AlertaCosto,
  type Autorizacion,
} from '../utils/bajo-costo';

export const UID = {
  product: 'api::product.product',
  lot: 'api::inventory-lot.inventory-lot',
  pharmacyStock: 'api::pharmacy-stock.pharmacy-stock',
  pharmacy: 'api::pharmacy.pharmacy',
  operation: 'api::stock-operation.stock-operation',
  transfer: 'api::stock-transfer.stock-transfer',
  venta: 'api::venta-pos.venta-pos',
  ventaItem: 'venta-item.venta-item',
  devolucion: 'api::devolucion-pos.devolucion-pos',
  compra: 'api::compra-pos.compra-pos',
  caja: 'api::caja-pos.caja-pos',
} as const;

const DISCARD_REASONS = ['expired', 'damaged', 'theft', 'other'];

export class StockError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface Lot {
  id: number;
  documentId: string;
  lotNumber: string | null;
  expirationDate: string | null;
  currentAmount: number;
  state: string;
  compraDocumentId: string | null;
  /** Lo que costó cada pieza, sin IVA. `null` = no se sabe (lote sin compra o anterior al campo). */
  unitCost: number | null;
  changed?: boolean;
}

interface Movement {
  productDocumentId: string;
  location: string;
  delta: number;
  before: number;
  after: number;
  lotDocumentId?: string;
  lotNumber?: string | null;
  /** Solo en devoluciones: lote del que salió la pieza al venderse (puede ser otro registro). */
  fromLotDocumentId?: string;
}

/**
 * Porción de una línea surtida de un lote. `lotDocumentId: null` = sin lote. En una venta es de
 * dónde salió; en una devolución, a dónde regresó, con `fromLotDocumentId` = de dónde salió.
 */
interface DispensedLot {
  lotDocumentId: string | null;
  lotNumber: string | null;
  expirationDate: string | null;
  quantity: number;
  fromLotDocumentId?: string | null;
  /** Solo en ventas: costo del lote por pieza, sin IVA. `null` = el lote no lo tiene. */
  unitCost?: number | null;
}

const unlotted = (quantity: number): DispensedLot => ({
  lotDocumentId: null,
  lotNumber: null,
  expirationDate: null,
  quantity,
});

/** Costo capturado o `null`. Un 0 es "sin capturar", no "costó cero". */
function costo(v: unknown): number | null {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : null;
}

/** Promedio por pieza, a centavos, de las porciones con costo. `null` si ninguna lo tiene. */
export function costoPromedio(parts: { quantity: number; unitCost: number | null }[]): number | null {
  let piezas = 0;
  let suma = 0;
  for (const p of parts) {
    if (p.unitCost == null || p.quantity <= 0) continue;
    piezas += p.quantity;
    suma += p.quantity * p.unitCost;
  }
  return piezas > 0 ? Math.round((suma / piezas) * 100) / 100 : null;
}

interface Warning {
  code: string;
  productDocumentId?: string;
  message: string;
  [k: string]: unknown;
}

interface Tx {
  trx: any;
  movements: Movement[];
  warnings: Warning[];
  touched: Map<string, { productDocumentId: string; location: Loc }>;
}

export const label = (loc: Loc) => loc ?? 'bodega';

/** "bodega", "" y null son la bodega; cualquier otra cosa es el documentId de una farmacia. */
export function parseLocation(raw: unknown): Loc {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s === '' || s === 'bodega' ? null : s;
}

/** Hoy en México. `new Date().toISOString()` es UTC: después de las 18:00 ya sería mañana. */
function todayMx(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const FAR_FUTURE = '9999-12-31';
const fefo = (a: Lot, b: Lot) =>
  (a.expirationDate ?? FAR_FUTURE).localeCompare(b.expirationDate ?? FAR_FUTURE) || a.id - b.id;

function isSellable(lot: Lot, today: string) {
  return lot.state === 'activo' && lot.currentAmount > 0 && (lot.expirationDate ?? FAR_FUTURE) >= today;
}

const isUniqueViolation = (e: any) =>
  e?.code === '23505' || /unique/i.test(String(e?.message ?? '')) || /unique/i.test(String(e?.detail ?? ''));

const snake = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

export default ({ strapi }: { strapi: any }) => {
  // Intentos fallidos de clave de encargado, por cajero (en memoria: una instancia en Render).
  const freno = new FrenoIntentos();
  /** Secreto con el que se firman las autorizaciones (el de users-permissions, con propósito propio). */
  const secretoAutorizacion = (): string =>
    String(strapi.config.get('plugin::users-permissions.jwtSecret') ?? process.env.JWT_SECRET ?? '');
  // ── Metadata: nombres reales de tablas y columnas ────────────────────────────────
  const meta = (uid: string) => strapi.db.metadata.get(uid);
  const table = (uid: string): string => meta(uid).tableName;
  const col = (uid: string, attr: string): string => meta(uid).attributes?.[attr]?.columnName || snake(attr);

  const pairKey = (productDocId: string, pharmacyDocId: string) => `${productDocId}__${pharmacyDocId}`;

  // ── Lecturas de documentos ────────────────────────────────────────────────────────
  async function findDoc(uid: string, documentId: string, populate: any) {
    const docs = strapi.documents(uid);
    return (
      (await docs.findOne({ documentId, status: 'published', populate })) ??
      (await docs.findOne({ documentId, status: 'draft', populate }))
    );
  }

  async function assertPharmacy(documentId: string) {
    const ph = await strapi.db
      .query(UID.pharmacy)
      .findOne({ where: { documentId }, select: ['id', 'documentId', 'nombre', 'estado'] });
    if (!ph) throw new StockError(404, 'PHARMACY_NOT_FOUND', `No existe la farmacia ${documentId}`);
    return ph;
  }

  // ── Stock por ubicación (siempre con la fila bloqueada) ───────────────────────────
  /** Bloquea las filas del producto (borrador y publicada) y devuelve el total. */
  async function lockTotal(tx: Tx, productDocId: string) {
    const t = table(UID.product);
    const sc = col(UID.product, 'stock_central');
    const dc = col(UID.product, 'documentId');
    const pc = col(UID.product, 'publishedAt');
    const rows = await tx
      .trx(t)
      .select('id', `${sc} as stock`, `${pc} as published`)
      .where(dc, productDocId)
      .orderBy('id')
      .forUpdate();
    if (!rows.length) throw new StockError(404, 'PRODUCT_NOT_FOUND', `No existe el producto ${productDocId}`);
    // La publicada manda; un producto que solo existe como borrador usa el borrador.
    const ref = rows.find((r: any) => r.published) ?? rows[0];
    return Number(ref.stock ?? 0);
  }

  async function lockPharmacyStock(tx: Tx, productDocId: string, pharmacyDocId: string) {
    const t = table(UID.pharmacyStock);
    const kc = col(UID.pharmacyStock, 'pairKey');
    const stc = col(UID.pharmacyStock, 'stock');
    const key = pairKey(productDocId, pharmacyDocId);
    const find = () => tx.trx(t).select('id', `${stc} as stock`).where(kc, key).forUpdate().first();

    let row = await find();
    if (!row) {
      await assertPharmacy(pharmacyDocId);
      // Se crea por el Document Service para que queden bien las relaciones; corre en la misma trx.
      await strapi.documents(UID.pharmacyStock).create({
        data: { product: productDocId, pharmacy: pharmacyDocId, pairKey: key, stock: 0 },
      });
      row = await find();
    }
    return { id: row.id as number, stock: Number(row.stock ?? 0) };
  }

  /** Σ stock de las farmacias del producto (filas bloqueadas). Se busca por el prefijo del pairKey. */
  async function sumPharmacies(tx: Tx, productDocId: string, lock = true) {
    const kc = col(UID.pharmacyStock, 'pairKey');
    const stc = col(UID.pharmacyStock, 'stock');
    let q = tx.trx(table(UID.pharmacyStock)).select(`${stc} as stock`).where(kc, 'like', `${productDocId}__%`).orderBy('id');
    if (lock) q = q.forUpdate();
    const rows = await q;
    return rows.reduce((s: number, r: any) => s + Number(r.stock ?? 0), 0);
  }

  /**
   * Lee el stock bloqueado de una ubicación, aplica `fn` y escribe el resultado. La diferencia
   * se aplica también al total, así que la bodega (total − farmacias) solo cambia cuando el
   * movimiento es en la bodega. Devuelve antes/después de la ubicación.
   */
  async function mutateStock(
    tx: Tx,
    productDocId: string,
    loc: Loc,
    fn: (before: number) => number
  ): Promise<{ before: number; after: number }> {
    const total = await lockTotal(tx, productDocId);
    let before: number;
    let after: number;
    if (loc === null) {
      before = total - (await sumPharmacies(tx, productDocId));
      after = fn(before);
    } else {
      const row = await lockPharmacyStock(tx, productDocId, loc);
      before = row.stock;
      after = fn(before);
      await tx
        .trx(table(UID.pharmacyStock))
        .where('id', row.id)
        .update({ [col(UID.pharmacyStock, 'stock')]: after });
    }
    const delta = after - before;
    if (delta !== 0) {
      await tx
        .trx(table(UID.product))
        .where(col(UID.product, 'documentId'), productDocId)
        .update({ [col(UID.product, 'stock_central')]: total + delta });
      tx.movements.push({ productDocumentId: productDocId, location: label(loc), delta, before, after });
    }
    tx.touched.set(`${productDocId}|${label(loc)}`, { productDocumentId: productDocId, location: loc });
    return { before, after };
  }

  // ── Lotes por ubicación ───────────────────────────────────────────────────────────
  async function lotsAt(tx: Tx, productDocId: string, loc: Loc): Promise<Lot[]> {
    const found = await strapi.db.query(UID.lot).findMany({
      where: {
        product: { documentId: productDocId },
        pharmacy: loc ? { documentId: loc } : { id: { $null: true } },
      },
      select: ['id', 'documentId', 'lotNumber', 'expirationDate', 'currentAmount', 'state', 'unitCost'],
      populate: { compra: { select: ['documentId'] } },
    });
    const byId = new Map<number, any>();
    for (const l of found) byId.set(l.id, l);
    if (!byId.size) return [];

    // Bloquear y releer la cantidad: la del findMany pudo cambiar antes del lock.
    const ca = col(UID.lot, 'currentAmount');
    const st = col(UID.lot, 'state');
    const locked = await tx
      .trx(table(UID.lot))
      .select('id', `${ca} as amount`, `${st} as state`)
      .whereIn('id', [...byId.keys()])
      .orderBy('id')
      .forUpdate();

    return locked.map((r: any) => {
      const l = byId.get(r.id);
      return {
        id: r.id,
        documentId: l.documentId,
        lotNumber: l.lotNumber ?? null,
        expirationDate: l.expirationDate ?? null,
        currentAmount: Number(r.amount ?? 0),
        state: r.state ?? 'activo',
        compraDocumentId: l.compra?.documentId ?? null,
        unitCost: costo(l.unitCost),
      };
    });
  }

  /**
   * Toma `qty` unidades de `lots` (en memoria): primero del lote preferido, luego FEFO entre
   * los vendibles. Nunca deja un lote negativo. Devuelve las porciones y lo que no alcanzó.
   */
  function consume(lots: Lot[], qty: number, preferredDocId: string | null, today: string) {
    const portions: { lot: Lot; qty: number }[] = [];
    let remaining = qty;
    const take = (lot: Lot, n: number) => {
      if (n <= 0) return;
      lot.currentAmount -= n;
      lot.changed = true;
      remaining -= n;
      portions.push({ lot, qty: n });
    };

    let preferredMissing = false;
    if (preferredDocId) {
      const lot = lots.find((l) => l.documentId === preferredDocId);
      if (lot && lot.state === 'activo') take(lot, Math.min(remaining, Math.max(0, lot.currentAmount)));
      else preferredMissing = true;
    }
    for (const lot of lots.filter((l) => isSellable(l, today)).sort(fefo)) {
      if (remaining <= 0) break;
      take(lot, Math.min(remaining, lot.currentAmount));
    }
    return { portions, remaining, preferredMissing };
  }

  /** Escribe los lotes marcados como cambiados. Pasa a `agotado` al llegar a 0 y revive si recibe. */
  async function writeLots(tx: Tx, productDocId: string, loc: Loc, lots: Lot[]) {
    const ca = col(UID.lot, 'currentAmount');
    const st = col(UID.lot, 'state');
    const ua = col(UID.lot, 'updatedAt');
    for (const lot of lots) {
      if (!lot.changed) continue;
      let state = lot.state;
      if (lot.currentAmount <= 0 && state === 'activo') state = 'agotado';
      if (lot.currentAmount > 0 && state === 'agotado') state = 'activo';
      await tx
        .trx(table(UID.lot))
        .where('id', lot.id)
        .update({ [ca]: lot.currentAmount, [st]: state, [ua]: new Date() });
      lot.state = state;
      lot.changed = false;
    }
    tx.touched.set(`${productDocId}|${label(loc)}`, { productDocumentId: productDocId, location: loc });
  }

  function recordLot(tx: Tx, productDocId: string, loc: Loc, lot: Lot, delta: number) {
    tx.movements.push({
      productDocumentId: productDocId,
      location: label(loc),
      delta,
      before: lot.currentAmount - delta,
      after: lot.currentAmount,
      lotDocumentId: lot.documentId,
      lotNumber: lot.lotNumber,
    });
  }

  // ── Niveles (lo que el POS aplica en lugar de calcular) ───────────────────────────
  async function readTotal(productDocId: string) {
    const rows = await strapi.db.query(UID.product).findMany({
      where: { documentId: productDocId },
      select: ['stock_central', 'publishedAt'],
    });
    const ref = rows.find((r: any) => r.publishedAt) ?? rows[0];
    return Number(ref?.stock_central ?? 0);
  }

  async function readLevel(productDocId: string, loc: Loc, trx?: any) {
    let stock = 0;
    const total = await readTotal(productDocId);
    if (loc === null) {
      // Dentro de una operación hay que leer con su trx: otra conexión vería lo anterior al commit.
      const knex = trx ?? strapi.db.connection;
      const rows = await knex(table(UID.pharmacyStock))
        .select(`${col(UID.pharmacyStock, 'stock')} as stock`)
        .where(col(UID.pharmacyStock, 'pairKey'), 'like', `${productDocId}__%`);
      stock = total - rows.reduce((s: number, r: any) => s + Number(r.stock ?? 0), 0);
    } else {
      const row = await strapi.db
        .query(UID.pharmacyStock)
        .findOne({ where: { pairKey: pairKey(productDocId, loc) }, select: ['stock'] });
      stock = Number(row?.stock ?? 0);
    }
    const lots = await strapi.db.query(UID.lot).findMany({
      where: {
        product: { documentId: productDocId },
        pharmacy: loc ? { documentId: loc } : { id: { $null: true } },
      },
      select: ['documentId', 'lotNumber', 'expirationDate', 'currentAmount', 'state'],
    });
    return { productDocumentId: productDocId, location: label(loc), stock, total, lots };
  }

  async function readLevels(touched: Iterable<{ productDocumentId: string; location: Loc }>, trx?: any) {
    const out = [];
    for (const t of touched) out.push(await readLevel(t.productDocumentId, t.location, trx));
    return out;
  }

  // ── Ejecutor de operaciones idempotentes ──────────────────────────────────────────
  interface OpInfo {
    opKey: string;
    kind: string;
    refType?: string;
    refDocumentId?: string;
    location?: string;
    user?: any;
    notes?: string;
  }

  async function duplicateResult(opKey: string) {
    const prev = await strapi.db.query(UID.operation).findOne({ where: { opKey } });
    if (!prev) return null;
    const seen = new Map<string, { productDocumentId: string; location: Loc }>();
    for (const m of (prev.movements ?? []) as Movement[]) {
      seen.set(`${m.productDocumentId}|${m.location}`, {
        productDocumentId: m.productDocumentId,
        location: parseLocation(m.location),
      });
    }
    return {
      ok: true,
      duplicate: true,
      operationId: prev.documentId,
      warnings: prev.warnings ?? [],
      levels: await readLevels(seen.values()),
    };
  }

  async function runOperation<T>(info: OpInfo, fn: (tx: Tx) => Promise<T>) {
    const dup = await duplicateResult(info.opKey);
    if (dup) return dup;

    try {
      return await strapi.db.transaction(async ({ trx }: any) => {
        // La fila va primero: una segunda petición con el mismo opKey choca contra el índice
        // único y espera a que esta termine, en vez de aplicar el movimiento dos veces.
        const op = await strapi.db.query(UID.operation).create({
          data: {
            opKey: info.opKey,
            kind: info.kind,
            refType: info.refType ?? null,
            refDocumentId: info.refDocumentId ?? null,
            location: info.location ?? null,
            notes: info.notes ?? null,
            user: info.user?.id ?? null,
            movements: [],
            warnings: [],
          },
        });

        const tx: Tx = { trx, movements: [], warnings: [], touched: new Map() };
        const result = await fn(tx);

        await strapi.db.query(UID.operation).update({
          where: { id: op.id },
          data: { movements: tx.movements, warnings: tx.warnings },
        });

        return {
          ok: true,
          duplicate: false,
          operationId: op.documentId,
          result,
          warnings: tx.warnings,
          levels: await readLevels(tx.touched.values(), trx),
        };
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        const again = await duplicateResult(info.opKey);
        if (again) return again;
      }
      throw e;
    }
  }

  /** Último costo de compra del producto: respaldo de las piezas que salen sin costo de lote. */
  async function lastCost(productDocId: string): Promise<number | null> {
    const rows = await strapi.db.query(UID.product).findMany({
      where: { documentId: productDocId },
      select: ['ultimoCosto', 'publishedAt'],
    });
    return costo((rows.find((r: any) => r.publishedAt) ?? rows[0])?.ultimoCosto);
  }

  // ── Operaciones ───────────────────────────────────────────────────────────────────

  /** Descuenta una venta ya registrada. Lee líneas y farmacia del servidor, no del cliente. */
  async function sale({ ventaDocumentId, user }: { ventaDocumentId: string; user?: any }) {
    if (!ventaDocumentId) throw new StockError(400, 'BAD_REQUEST', 'Falta ventaDocumentId');
    const venta = await findDoc(UID.venta, ventaDocumentId, {
      venta: { populate: { product: { fields: ['documentId', 'productName'] } } },
      pharmacies: { fields: ['documentId'] },
    });
    if (!venta) throw new StockError(404, 'VENTA_NOT_FOUND', `No existe la venta ${ventaDocumentId}`);

    // Sin farmacia (venta vieja o registrada fuera de una caja) se descuenta de la bodega: el
    // total baja igual, que es lo que cuadra la reconciliación.
    const loc: Loc = venta.pharmacies?.[0]?.documentId ?? null;

    const lines: any[] = venta.venta ?? [];
    const byProduct = new Map<string, { name: string; lines: { idx: number; qty: number; lot: string | null }[] }>();
    lines.forEach((line, idx) => {
      const pid = line.product?.documentId;
      const qty = Number(line.quantity ?? 0);
      if (line.type === 'service' || !pid || qty <= 0) return;
      const g = byProduct.get(pid) ?? { name: line.product.productName ?? line.productName, lines: [] };
      g.lines.push({ idx, qty, lot: line.lotDocumentId || null });
      byProduct.set(pid, g);
    });

    // De qué lotes salió de verdad cada línea, por posición. La venta solo guarda el lote que
    // eligió el cajero; si no alcanzaba, `consume` completa por caducidad o vende sin lote.
    const dispensed: (DispensedLot[] | null)[] = lines.map(() => null);

    // Costo real de cada línea: el de los lotes de los que salió; lo que no lo tiene va al último
    // costo de compra. `null` = no se sabe y la línea conserva el que mandó el POS (`priceMember`).
    const costs: (number | null)[] = lines.map(() => null);

    const res = await runOperation(
      { opKey: `sale:${ventaDocumentId}`, kind: 'sale', refType: 'venta-pos', refDocumentId: ventaDocumentId, location: label(loc), user },
      async (tx) => {
        const today = todayMx();
        if (!loc) tx.warnings.push({ code: 'NO_PHARMACY', message: 'La venta no tiene farmacia: se descontó de la bodega' });
        for (const [pid, g] of [...byProduct].sort(([a], [b]) => a.localeCompare(b))) {
          const total = g.lines.reduce((s, l) => s + l.qty, 0);
          const { after } = await mutateStock(tx, pid, loc, (b) => b - total);
          if (after < 0) {
            tx.warnings.push({
              code: 'NEGATIVE_STOCK',
              productDocumentId: pid,
              message: `${g.name}: el stock de ${label(loc)} quedó en ${after}`,
              stock: after,
            });
          }

          const backup = await lastCost(pid);
          const lots = await lotsAt(tx, pid, loc);
          if (!lots.length) {
            // Producto sin lotes: se vende solo por stock, como siempre.
            for (const line of g.lines) {
              dispensed[line.idx] = [unlotted(line.qty)];
              costs[line.idx] = backup;
            }
            continue;
          }
          let uncovered = 0;
          for (const line of g.lines) {
            const { portions, remaining, preferredMissing } = consume(lots, line.qty, line.lot, today);
            portions.forEach((p) => recordLot(tx, pid, loc, p.lot, -p.qty));
            dispensed[line.idx] = [
              ...portions.map((p) => ({
                lotDocumentId: p.lot.documentId,
                lotNumber: p.lot.lotNumber,
                expirationDate: p.lot.expirationDate,
                quantity: p.qty,
                unitCost: p.lot.unitCost,
              })),
              ...(remaining > 0 ? [unlotted(remaining)] : []),
            ];
            // Sin lote con costo ni compra registrada no hay nada mejor que lo que mandó el POS.
            const sent = costo(lines[line.idx].unitCost);
            costs[line.idx] = costoPromedio(
              dispensed[line.idx]!.map((d) => ({ quantity: d.quantity, unitCost: d.unitCost ?? backup ?? sent }))
            );
            uncovered += remaining;
            if (preferredMissing) {
              tx.warnings.push({
                code: 'LOT_NOT_AT_LOCATION',
                productDocumentId: pid,
                message: `${g.name}: el lote elegido no está disponible en ${label(loc)}; se tomó por caducidad`,
                lotDocumentId: line.lot,
              });
            }
          }
          if (uncovered > 0) {
            tx.warnings.push({
              code: 'LOTS_INSUFFICIENT',
              productDocumentId: pid,
              message: `${g.name}: ${uncovered} unidad(es) vendidas sin lote que las cubra`,
              quantity: uncovered,
            });
          }
          await writeLots(tx, pid, loc, lots);
        }
        return { products: byProduct.size, dispensed };
      }
    );

    // Un reintento (duplicate) no recalcula nada: el reparto ya se guardó la primera vez.
    if (!res.duplicate) {
      // Venta bajo costo: se revisa con el costo real que acaba de salir. No bloquea (el POS
      // anterior no pide autorización y vender no se detiene): marca la línea y avisa.
      const { alertas, registro } = alertasDeVenta(venta, lines, costs, user);
      for (const [i, a] of alertas.entries()) {
        if (!a) continue;
        const nombre = lines[i].product?.productName ?? lines[i].productName;
        const mensajes: Record<AlertaCosto, string> = {
          'bajo-costo-autorizado': `${nombre}: vendido bajo costo con autorización`,
          'bajo-costo-sin-autorizar': `${nombre}: vendido bajo costo sin autorización de un encargado`,
          'sin-costo': `${nombre}: sin costo registrado, queda para revisar`,
          'costo-dudoso': `${nombre}: posible costo mal capturado, queda para revisar`,
        };
        res.warnings.push({ code: CODIGO_ALERTA[a], productDocumentId: lines[i].product?.documentId, message: mensajes[a] });
      }
      if (registro) {
        try {
          await strapi.db.query(UID.venta).updateMany({ where: { documentId: ventaDocumentId }, data: { autorizacionBajoCosto: registro } });
        } catch (e) {
          strapi.log.warn(`[pos-stock] No se guardó la autorización bajo costo de la venta ${ventaDocumentId}: ${e}`);
        }
      }
      try {
        await writeDispensed(UID.venta, 'venta', ventaDocumentId, lines, dispensed, costs, alertas);
      } catch (e) {
        // Fuera de la transacción a propósito: el stock ya quedó descontado y no debe revertirse
        // por esto. La venta se queda sin reparto (el POS cae al lote elegido) y la bitácora
        // `stock-operation` conserva los movimientos por lote.
        strapi.log.warn(`[pos-stock] No se guardó el reparto por lote de la venta ${ventaDocumentId}: ${e}`);
        res.warnings.push({
          code: 'DISPENSED_NOT_SAVED',
          message: 'El stock se descontó, pero no se guardó en la venta de qué lotes salió',
        });
      }
    }
    return res;
  }

  /**
   * Guarda el reparto en `dispensedLots` de cada línea (`venta-item`) de una venta o devolución.
   * Las dos tienen borrador y publicada, cada una con su copia del componente, y se escriben las
   * dos. Se empata por posición y se confirma con producto y cantidad: si una versión no coincide
   * se lanza error en vez de escribir el reparto en la línea equivocada.
   *
   * `costs` (solo ventas) reemplaza el `unitCost` que mandó el POS, que es el `priceMember` del
   * catálogo —un precio de venta—, por lo que costaron las piezas. Lo leen el CSV de ventas por
   * producto y la utilidad del panorama.
   */
  async function writeDispensed(
    uid: string,
    field: string,
    documentId: string,
    lines: any[],
    dispensed: (DispensedLot[] | null)[],
    costs?: (number | null)[],
    alertas?: (AlertaCosto | null)[]
  ) {
    if (!dispensed.some(Boolean)) return;
    const versions = await strapi.db.query(uid).findMany({
      where: { documentId },
      select: ['id'],
      populate: { [field]: { populate: { product: { select: ['documentId'] } } } },
    });
    for (const v of versions) {
      const rows: any[] = v[field] ?? [];
      const aligned =
        rows.length === lines.length &&
        rows.every(
          (r, i) =>
            Number(r.quantity) === Number(lines[i].quantity) &&
            (r.product?.documentId ?? null) === (lines[i].product?.documentId ?? null)
        );
      if (!aligned) throw new Error(`las líneas de la versión ${v.id} no coinciden con el documento`);
      for (let i = 0; i < rows.length; i++) {
        if (!dispensed[i]) continue;
        const unitCost = costs?.[i] ?? null;
        await strapi.db.query(UID.ventaItem).update({
          where: { id: rows[i].id },
          data: {
            dispensedLots: dispensed[i],
            ...(unitCost != null ? { unitCost } : {}),
            ...(alertas?.[i] ? { alertaCosto: alertas[i] } : {}),
          },
        });
      }
    }
  }

  /**
   * Lotes de los que salió cada producto de una venta y cuánto falta por regresar a cada uno.
   * `pid → (lote vendido → piezas)`, en el orden en que se vendieron.
   *
   * La fuente es la bitácora de la venta (`sale:<venta>`), exacta desde el 28-sep-2026; una
   * venta anterior no tiene y devuelve un mapa vacío. A lo vendido se le resta lo que ya
   * regresaron otras devoluciones de la misma venta, por el `fromLotDocumentId` de sus
   * movimientos. Las devoluciones de antes de este cambio no lo tienen: entraron sin lote y no
   * descuentan de ningún lote, pero el tope de piezas por devolver lo pone el POS.
   */
  async function returnableLots(ventaDocumentId: string, exceptDevolucion: string) {
    const available = new Map<string, Map<string, number>>();
    const saleOp = await strapi.db
      .query(UID.operation)
      .findOne({ where: { opKey: `sale:${ventaDocumentId}` }, select: ['movements'] });
    for (const m of (saleOp?.movements ?? []) as Movement[]) {
      if (!m.lotDocumentId || Number(m.delta) >= 0) continue;
      const byLot = available.get(m.productDocumentId) ?? new Map<string, number>();
      byLot.set(m.lotDocumentId, (byLot.get(m.lotDocumentId) ?? 0) - Number(m.delta));
      available.set(m.productDocumentId, byLot);
    }
    if (!available.size) return available;

    const prev = await strapi.db
      .query(UID.devolucion)
      .findMany({ where: { venta: { documentId: ventaDocumentId } }, select: ['documentId'] });
    const prevIds = [...new Set<string>(prev.map((d: any) => d.documentId))].filter((d) => d !== exceptDevolucion);
    if (!prevIds.length) return available;
    const prevOps = await strapi.db
      .query(UID.operation)
      .findMany({ where: { opKey: { $in: prevIds.map((d) => `return:${d}`) } }, select: ['movements'] });
    for (const op of prevOps) {
      for (const m of (op.movements ?? []) as Movement[]) {
        const byLot = m.fromLotDocumentId ? available.get(m.productDocumentId) : undefined;
        if (!byLot || !byLot.has(m.fromLotDocumentId!)) continue;
        byLot.set(m.fromLotDocumentId!, Math.max(0, (byLot.get(m.fromLotDocumentId!) ?? 0) - Number(m.delta)));
      }
    }
    return available;
  }

  /**
   * Regresa lo devuelto al stock de la farmacia de la devolución y, cuando se sabe de qué lote
   * salió, a ese lote. Antes no tocaba lotes: el stock subía y el lote no, y quedaba descuadre.
   *
   * - Si la venta salió de varios lotes, el renglón puede pedir uno (`lotDocumentId`, lo elige el
   *   cajero); lo demás va en el orden en que se vendió. Lo que no cubren los lotes entra sin lote.
   * - El lote está en otra ubicación → se suma al registro con el mismo número y caducidad en la
   *   que recibe, o se crea uno (igual que un traspaso parcial, con `source_lot`).
   * - El lote ya se mermó (`vencido`) → esas piezas entran sin lote, con aviso `LOT_DISCARDED`.
   * - El lote ya caducó → regresan a él igual: no se pueden vender y el aviso `LOT_EXPIRED` pide
   *   desecharlas en Caducidades.
   */
  async function saleReturn({ devolucionDocumentId, user }: { devolucionDocumentId: string; user?: any }) {
    if (!devolucionDocumentId) throw new StockError(400, 'BAD_REQUEST', 'Falta devolucionDocumentId');
    const dev = await findDoc(UID.devolucion, devolucionDocumentId, {
      items: { populate: { product: { fields: ['documentId', 'productName'] } } },
      pharmacies: { fields: ['documentId'] },
      venta: { fields: ['documentId'] },
    });
    if (!dev) throw new StockError(404, 'DEVOLUCION_NOT_FOUND', `No existe la devolución ${devolucionDocumentId}`);

    // Sin farmacia, lo devuelto entra a la bodega.
    const loc: Loc = dev.pharmacies?.[0]?.documentId ?? null;
    const ventaDocId: string | null = dev.venta?.documentId ?? null;

    const items: any[] = dev.items ?? [];
    const byProduct = new Map<string, { name: string; qty: number; lines: { idx: number; qty: number; lot: string | null }[] }>();
    items.forEach((item, idx) => {
      const pid = item.product?.documentId;
      const qty = Number(item.quantity ?? 0);
      if (!pid || qty <= 0) return;
      const g = byProduct.get(pid) ?? { name: item.product.productName ?? item.productName, qty: 0, lines: [] };
      g.qty += qty;
      g.lines.push({ idx, qty, lot: item.lotDocumentId || null });
      byProduct.set(pid, g);
    });

    const available = ventaDocId ? await returnableLots(ventaDocId, devolucionDocumentId) : new Map<string, Map<string, number>>();
    const soldIds = [...available.values()].flatMap((m) => [...m.keys()]);
    const soldLots = new Map<string, any>(
      soldIds.length
        ? (
            await strapi.db.query(UID.lot).findMany({
              where: { documentId: { $in: soldIds } },
              select: ['documentId', 'lotNumber', 'expirationDate', 'state', 'unitCost'],
              populate: { pharmacy: { select: ['documentId'] }, compra: { select: ['documentId'] } },
            })
          ).map((l: any) => [l.documentId, l])
        : []
    );

    // A qué lote regresó cada renglón, por posición (`null` en servicios).
    const dispensed: (DispensedLot[] | null)[] = items.map(() => null);

    const res = await runOperation(
      { opKey: `return:${devolucionDocumentId}`, kind: 'return', refType: 'devolucion-pos', refDocumentId: devolucionDocumentId, location: label(loc), user },
      async (tx) => {
        const today = todayMx();
        for (const [pid, g] of [...byProduct].sort(([a], [b]) => a.localeCompare(b))) {
          await mutateStock(tx, pid, loc, (b) => b + g.qty);

          const byLot = available.get(pid);
          if (!byLot?.size) {
            for (const line of g.lines) dispensed[line.idx] = [unlotted(line.qty)];
            continue;
          }
          const destLots = await lotsAt(tx, pid, loc);

          for (const line of g.lines) {
            const portions: DispensedLot[] = [];
            let remaining = line.qty;
            // El lote que pidió el cajero va primero; los demás, en el orden en que se vendieron.
            const order = [...byLot.keys()].sort((a, b) => Number(b === line.lot) - Number(a === line.lot));
            for (const soldId of order) {
              if (remaining <= 0) break;
              const n = Math.min(remaining, byLot.get(soldId) ?? 0);
              if (n <= 0) continue;
              byLot.set(soldId, (byLot.get(soldId) ?? 0) - n);
              remaining -= n;

              const sold = soldLots.get(soldId);
              if (!sold || sold.state === 'vencido') {
                tx.warnings.push({
                  code: 'LOT_DISCARDED',
                  productDocumentId: pid,
                  message: `${g.name}: el lote ${sold?.lotNumber ?? ''} ya se mermó; ${n} pieza(s) entran sin lote`,
                  lotDocumentId: soldId,
                });
                portions.push({ ...unlotted(n), fromLotDocumentId: soldId });
                continue;
              }

              const soldLoc: Loc = sold.pharmacy?.documentId ?? null;
              const soldCost = costo(sold.unitCost);
              // Mismo registro si el lote está donde se recibe; si no, el de mismo número,
              // caducidad y costo en esa ubicación (= mismo lote físico), o uno nuevo.
              let target =
                soldLoc === loc
                  ? destLots.find((d) => d.documentId === soldId)
                  : destLots.find(
                      (d) =>
                        d.state !== 'vencido' &&
                        d.lotNumber === sold.lotNumber &&
                        d.expirationDate === sold.expirationDate &&
                        d.unitCost === soldCost
                    );
              if (target) {
                target.currentAmount += n;
                target.changed = true;
              } else {
                const created = await strapi.documents(UID.lot).create({
                  data: {
                    product: pid,
                    ...(loc ? { pharmacy: loc } : {}),
                    ...(sold.compra?.documentId ? { compra: sold.compra.documentId } : {}),
                    source_lot: soldId,
                    lotNumber: sold.lotNumber,
                    ...(sold.expirationDate ? { expirationDate: sold.expirationDate } : {}),
                    ...(soldCost != null ? { unitCost: soldCost } : {}),
                    initialQuantity: n,
                    currentAmount: n,
                    state: 'activo',
                  },
                });
                target = {
                  id: created.id,
                  documentId: created.documentId,
                  lotNumber: sold.lotNumber ?? null,
                  expirationDate: sold.expirationDate ?? null,
                  currentAmount: n,
                  state: 'activo',
                  compraDocumentId: sold.compra?.documentId ?? null,
                  unitCost: soldCost,
                };
                destLots.push(target);
              }
              tx.movements.push({
                productDocumentId: pid,
                location: label(loc),
                delta: n,
                before: target.currentAmount - n,
                after: target.currentAmount,
                lotDocumentId: target.documentId,
                lotNumber: target.lotNumber,
                fromLotDocumentId: soldId,
              });
              if ((target.expirationDate ?? FAR_FUTURE) < today) {
                tx.warnings.push({
                  code: 'LOT_EXPIRED',
                  productDocumentId: pid,
                  message: `${g.name}: el lote ${target.lotNumber ?? ''} ya caducó; ${n} pieza(s) regresaron a él sin poder venderse, deséchalas en Caducidades`,
                  lotDocumentId: target.documentId,
                });
              }
              portions.push({
                lotDocumentId: target.documentId,
                lotNumber: target.lotNumber,
                expirationDate: target.expirationDate,
                quantity: n,
                fromLotDocumentId: soldId,
              });
            }
            if (remaining > 0) portions.push(unlotted(remaining));
            dispensed[line.idx] = portions;
          }
          await writeLots(tx, pid, loc, destLots);
        }
        return { products: byProduct.size, dispensed };
      }
    );

    if (!res.duplicate) {
      try {
        await writeDispensed(UID.devolucion, 'items', devolucionDocumentId, items, dispensed);
      } catch (e) {
        // Igual que en la venta: el stock y los lotes ya quedaron; solo falta el registro en la
        // devolución, y la bitácora tiene los movimientos.
        strapi.log.warn(`[pos-stock] No se guardó a qué lote regresó la devolución ${devolucionDocumentId}: ${e}`);
        res.warnings.push({
          code: 'DISPENSED_NOT_SAVED',
          message: 'El stock regresó, pero no se guardó en la devolución a qué lotes',
        });
      }
    }
    return res;
  }

  /** Ingresa una compra al destino elegido y crea sus lotes ahí. */
  async function purchase({ compraDocumentId, user }: { compraDocumentId: string; user?: any }) {
    if (!compraDocumentId) throw new StockError(400, 'BAD_REQUEST', 'Falta compraDocumentId');
    const compra = await findDoc(UID.compra, compraDocumentId, {
      items: { populate: { product: { fields: ['documentId'] } } },
      destination_pharmacy: { fields: ['documentId'] },
    });
    if (!compra) throw new StockError(404, 'COMPRA_NOT_FOUND', `No existe la compra ${compraDocumentId}`);

    const loc: Loc = compra.destination_pharmacy?.documentId ?? null;

    const byProduct = new Map<
      string,
      {
        qty: number;
        lots: { number: string; qty: number; exp: string | null; unitCost: number | null }[];
        costs: { quantity: number; unitCost: number | null }[];
      }
    >();
    for (const item of compra.items ?? []) {
      const pid = item.product?.documentId;
      const qty = Number(item.quantity ?? 0);
      if (!pid || qty <= 0) continue;
      const g = byProduct.get(pid) ?? { qty: 0, lots: [], costs: [] };
      const unitCost = costo(item.costoUnitario);
      g.qty += qty;
      g.costs.push({ quantity: qty, unitCost });
      const number = String(item.numeroLote ?? '').trim();
      if (number) g.lots.push({ number, qty, exp: item.fechaCaducidad || null, unitCost });
      byProduct.set(pid, g);
    }

    const resCompra = await runOperation(
      { opKey: `purchase:${compraDocumentId}`, kind: 'purchase', refType: 'compra-pos', refDocumentId: compraDocumentId, location: label(loc), user },
      async (tx) => {
        let lotsCreated = 0;
        for (const [pid, g] of [...byProduct].sort(([a], [b]) => a.localeCompare(b))) {
          await mutateStock(tx, pid, loc, (b) => b + g.qty);
          // Respaldo para lo que se venda sin lote. Directo a la tabla, en borrador y publicada,
          // igual que `stock_central`: por el Document Service se publicarían borradores a medias.
          const ultimoCosto = costoPromedio(g.costs);
          if (ultimoCosto != null) {
            await tx
              .trx(table(UID.product))
              .where(col(UID.product, 'documentId'), pid)
              .update({ [col(UID.product, 'ultimoCosto')]: ultimoCosto });
          }
          for (const lot of g.lots) {
            const created = await strapi.documents(UID.lot).create({
              data: {
                product: pid,
                ...(loc ? { pharmacy: loc } : {}),
                compra: compraDocumentId,
                lotNumber: lot.number,
                ...(lot.exp ? { expirationDate: lot.exp } : {}),
                ...(lot.unitCost != null ? { unitCost: lot.unitCost } : {}),
                initialQuantity: lot.qty,
                currentAmount: lot.qty,
                state: 'activo',
              },
            });
            lotsCreated++;
            tx.movements.push({
              productDocumentId: pid,
              location: label(loc),
              delta: lot.qty,
              before: 0,
              after: lot.qty,
              lotDocumentId: created.documentId,
              lotNumber: lot.number,
            });
          }
        }
        return { products: byProduct.size, lotsCreated };
      }
    );
    try {
      resCompra.warnings.push(...(await avisosDeCompra(compra)));
    } catch (e) {
      strapi.log.warn(`[pos-stock] No se revisaron los precios de la compra ${compraDocumentId}: ${e}`);
    }
    return resCompra;
  }

  /**
   * Compra que deja el precio de mostrador o de miembro abajo del costo nuevo sin motivo: no
   * bloquea (el stock ya entró), avisa. El POS nuevo no deja confirmar sin corregir o explicar.
   */
  async function avisosDeCompra(compra: any): Promise<Warning[]> {
    const avisos: Warning[] = [];
    const porProducto = new Map<string, { costos: { quantity: number; unitCost: number | null }[]; motivo: boolean }>();
    for (const item of compra.items ?? []) {
      const pid = item.product?.documentId;
      if (!pid) continue;
      const g = porProducto.get(pid) ?? { costos: [], motivo: false };
      g.costos.push({ quantity: Number(item.quantity ?? 0), unitCost: costo(item.costoUnitario) });
      if (limpiarMotivo(item.motivoPrecioBajoCosto)) g.motivo = true;
      porProducto.set(pid, g);
    }
    for (const [pid, g] of porProducto) {
      const nuevo = costoPromedio(g.costos);
      if (nuevo == null || g.motivo) continue;
      const p = await strapi.db.query(UID.product).findOne({
        where: { documentId: pid, publishedAt: { $notNull: true } },
        select: ['productName', 'price', 'priceMember'],
      });
      if (!p) continue;
      const abajo = (['price', 'priceMember'] as const).filter((k) => p[k] != null && Number(p[k]) < nuevo - 0.005);
      if (abajo.length) {
        avisos.push({
          code: 'PRICE_BELOW_COST',
          productDocumentId: pid,
          message: `${p.productName}: ${abajo.map((k) => (k === 'price' ? 'mostrador' : 'miembro')).join(' y ')} abajo del costo nuevo (${nuevo.toFixed(2)} sin IVA) y sin motivo`,
          costo: nuevo,
        });
      }
    }
    return avisos;
  }

  // ── Venta bajo costo ──────────────────────────────────────────────────────────────
  const CODIGO_ALERTA: Record<AlertaCosto, string> = {
    'bajo-costo-autorizado': 'BELOW_COST_AUTHORIZED',
    'bajo-costo-sin-autorizar': 'BELOW_COST_UNAUTHORIZED',
    'sin-costo': 'NO_COST',
    'costo-dudoso': 'SUSPECT_COST',
  };

  /**
   * Alerta de cada línea de una venta ya descontada y el registro verificado de la
   * autorización. El POS manda en `venta.autorizacionBajoCosto` solo `{ token }`; aquí se
   * reemplaza por lo que dice la firma (o por `verificada: false` y el motivo), así que escribir
   * a mano un registro "autorizado" en la venta no sirve.
   */
  function alertasDeVenta(venta: any, lines: any[], costs: (number | null)[], user?: any) {
    const crudo = venta.autorizacionBajoCosto;
    let auth: Autorizacion | null = null;
    let rechazo: string | null = null;
    if (crudo != null) {
      auth = leerAutorizacion(crudo?.token, secretoAutorizacion());
      if (!auth) rechazo = 'firma inválida';
      else {
        const desfase = new Date(venta.fecha ?? venta.createdAt ?? Date.now()).getTime() - new Date(auth.fecha).getTime();
        if (!(desfase > -5 * 60 * 1000 && desfase < VIGENCIA_MS)) rechazo = 'autorización vencida';
        else if (user?.id != null && Number(auth.cajeroId) !== Number(user.id)) rechazo = 'la pidió otro usuario';
        else if (auth.farmacia && auth.farmacia !== (venta.pharmacies?.[0]?.documentId ?? null)) rechazo = 'otra farmacia';
        if (rechazo) auth = null;
      }
    }
    const alertas: (AlertaCosto | null)[] = lines.map((line, i) => {
      if (line.type === 'service' || !line.product?.documentId) return null;
      const ev = evaluarLinea(line.unitPrice, line.tax, costs[i]);
      return alertaDe(ev.estado, !!auth && cubre(auth, line.product.documentId, Number(line.unitPrice)));
    });
    const registro =
      crudo == null
        ? null
        : auth
          ? {
              verificada: true,
              autorizoId: auth.autorizoId,
              autorizoNombre: auth.autorizoNombre,
              cajeroId: auth.cajeroId,
              motivo: auth.motivo,
              fecha: auth.fecha,
              lineas: auth.lineas,
            }
          : { verificada: false, motivoRechazo: rechazo };
    return { alertas, registro };
  }

  /** Lotes de una ubicación sin bloquear (solo para revisar costos antes de cobrar). */
  async function lotesSinBloqueo(productDocId: string, loc: Loc): Promise<Lot[]> {
    const found = await strapi.db.query(UID.lot).findMany({
      where: { product: { documentId: productDocId }, pharmacy: loc ? { documentId: loc } : { id: { $null: true } } },
      select: ['id', 'documentId', 'lotNumber', 'expirationDate', 'currentAmount', 'state', 'unitCost'],
    });
    return found.map((l: any) => ({
      id: l.id,
      documentId: l.documentId,
      lotNumber: l.lotNumber ?? null,
      expirationDate: l.expirationDate ?? null,
      currentAmount: Number(l.currentAmount ?? 0),
      state: l.state ?? 'activo',
      compraDocumentId: null,
      unitCost: costo(l.unitCost),
    }));
  }

  interface LineaRevisar {
    productDocumentId: string;
    quantity: number;
    unitPrice: number;
    tax?: string | null;
    lotDocumentId?: string | null;
  }

  function validarLineas(raw: unknown): LineaRevisar[] {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) {
      throw new StockError(400, 'BAD_REQUEST', 'lines debe traer de 1 a 200 productos');
    }
    return raw.map((l: any, i) => {
      const quantity = Number(l?.quantity);
      const unitPrice = Number(l?.unitPrice);
      if (typeof l?.productDocumentId !== 'string' || !l.productDocumentId || !Number.isInteger(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new StockError(400, 'BAD_REQUEST', `La línea ${i + 1} no es válida`);
      }
      return {
        productDocumentId: l.productDocumentId,
        quantity,
        unitPrice,
        tax: typeof l.tax === 'string' ? l.tax : null,
        lotDocumentId: typeof l.lotDocumentId === 'string' && l.lotDocumentId ? l.lotDocumentId : null,
      };
    });
  }

  /**
   * Revisión previa al cobro, de solo lectura: el costo de lo que va a salir de cada línea (la
   * misma regla que `sale()`: lote elegido, luego FEFO, y el último costo para lo que no cubra
   * un lote con costo) contra su precio sin IVA. Sirve con cualquier tarifa y precio manual
   * porque compara el precio final de la línea.
   */
  async function revisarCostos(input: { pharmacy?: unknown; lines: unknown }) {
    const lines = validarLineas(input.lines);
    const loc = parseLocation(input.pharmacy);
    if (loc) await assertPharmacy(loc);
    const today = todayMx();
    const porProducto = new Map<string, number[]>();
    lines.forEach((l, i) => porProducto.set(l.productDocumentId, [...(porProducto.get(l.productDocumentId) ?? []), i]));
    const costos: { costo: number | null; origen: 'lote' | 'ultima-compra' | 'lote-y-ultima-compra' | null }[] = lines.map(() => ({ costo: null, origen: null }));
    const nombres = new Map<string, string>();
    for (const [pid, idxs] of porProducto) {
      const prod = await strapi.db.query(UID.product).findOne({ where: { documentId: pid }, select: ['productName'] });
      if (prod) nombres.set(pid, prod.productName);
      const respaldo = await lastCost(pid);
      const lots = await lotesSinBloqueo(pid, loc);
      for (const i of idxs) {
        if (!lots.length) {
          costos[i] = { costo: respaldo, origen: respaldo != null ? 'ultima-compra' : null };
          continue;
        }
        const { portions, remaining } = consume(lots, lines[i].quantity, lines[i].lotDocumentId ?? null, today);
        const partes = [
          ...portions.map((p) => ({ quantity: p.qty, unitCost: p.lot.unitCost ?? respaldo, deLote: p.lot.unitCost != null })),
          ...(remaining > 0 ? [{ quantity: remaining, unitCost: respaldo, deLote: false }] : []),
        ];
        const c = costoPromedio(partes);
        const conLote = partes.some((p) => p.deLote);
        const conRespaldo = partes.some((p) => !p.deLote && p.unitCost != null);
        costos[i] = { costo: c, origen: c == null ? null : conLote && conRespaldo ? 'lote-y-ultima-compra' : conLote ? 'lote' : 'ultima-compra' };
      }
    }
    const lineas = lines.map((l, i) => ({
      idx: i,
      productDocumentId: l.productDocumentId,
      productName: nombres.get(l.productDocumentId) ?? null,
      ...evaluarLinea(l.unitPrice, l.tax, costos[i].costo),
      origenCosto: costos[i].origen,
    }));
    return { lineas, requiereAutorizacion: lineas.some((l) => l.estado === 'bajo-costo') };
  }

  /**
   * Un encargado autoriza vender bajo costo. La clave se valida aquí y no se guarda ni se
   * registra; el encargado necesita la casilla Pos-admin → autorizarBajoCosto y no puede ser
   * quien tiene la sesión. Devuelve una autorización firmada atada a las líneas bajo costo, que
   * el POS manda en la venta y `sale()` verifica.
   */
  async function autorizarBajoCosto(input: { identifier?: unknown; password?: unknown; motivo?: unknown; pharmacy?: unknown; lines: unknown; user?: any }) {
    const cajero = input.user;
    if (!cajero?.id) throw new StockError(401, 'UNAUTHORIZED', 'Falta la sesión');
    const clave = `cajero:${cajero.id}`;
    if (freno.bloqueado(clave)) throw new StockError(429, 'TOO_MANY_ATTEMPTS', 'Demasiados intentos. Espera 10 minutos.');
    const motivo = limpiarMotivo(input.motivo);
    if (!motivo) throw new StockError(400, 'MOTIVO_REQUERIDO', 'Escribe el motivo (al menos 5 letras)');
    const identifier = String(input.identifier ?? '').trim();
    const password = String(input.password ?? '');
    if (!identifier || !password) throw new StockError(400, 'BAD_REQUEST', 'Falta usuario o clave del encargado');

    const encargado = await strapi.db.query('plugin::users-permissions.user').findOne({
      where: { $or: [{ username: identifier }, { email: identifier.toLowerCase() }] },
      select: ['id', 'username', 'email', 'password', 'blocked'],
      populate: { role: { select: ['id'] } },
    });
    const valida =
      !!encargado?.password &&
      !encargado.blocked &&
      (await strapi.plugin('users-permissions').service('user').validatePassword(password, encargado.password));
    if (!valida) {
      freno.fallo(clave);
      // Mismo mensaje para usuario inexistente o clave incorrecta: no revela cuentas.
      throw new StockError(401, 'AUTORIZACION_INVALIDA', 'Usuario o clave del encargado incorrectos');
    }
    if (Number(encargado.id) === Number(cajero.id)) {
      throw new StockError(403, 'MISMO_USUARIO', 'Debe autorizar otra persona, no quien está cobrando');
    }
    const permiso = encargado.role?.id
      ? await strapi.db.query('plugin::users-permissions.permission').findOne({
          where: { role: encargado.role.id, action: 'api::pos-admin.pos-admin.autorizarBajoCosto' },
          select: ['id'],
        })
      : null;
    if (!permiso) throw new StockError(403, 'SIN_PERMISO', 'Ese usuario no puede autorizar ventas bajo costo');
    freno.limpiar(clave);

    const revision = await revisarCostos({ pharmacy: input.pharmacy, lines: input.lines });
    const bajo = revision.lineas.filter((l) => l.estado === 'bajo-costo');
    if (!bajo.length) return { token: null, lineas: revision.lineas };
    const precios = validarLineas(input.lines);
    const auth: Autorizacion = {
      v: 1,
      autorizoId: encargado.id,
      autorizoNombre: encargado.username,
      cajeroId: cajero.id,
      farmacia: parseLocation(input.pharmacy),
      motivo,
      fecha: new Date().toISOString(),
      lineas: bajo.map((l) => ({ productDocumentId: l.productDocumentId, unitPrice: precios[l.idx].unitPrice })),
    };
    strapi.log.info(`[pos-stock] Venta bajo costo autorizada por ${encargado.username} para el usuario ${cajero.id} (${bajo.length} línea(s))`);
    return { token: firmarAutorizacion(auth, secretoAutorizacion()), autorizoNombre: encargado.username, lineas: revision.lineas };
  }

  /** Traspaso inmediato entre ubicaciones, respetando lotes (los parte si es parcial). */
  async function transfer(input: {
    from: Loc;
    to: Loc;
    lines: { productDocumentId: string; quantity: number; lotDocumentId?: string | null }[];
    notes?: string;
    idemKey: string;
    user?: any;
  }) {
    const { from, to, notes, idemKey, user } = input;
    if (!idemKey) throw new StockError(400, 'BAD_REQUEST', 'Falta idemKey');
    if (from === to) throw new StockError(400, 'SAME_LOCATION', 'Origen y destino son la misma ubicación');
    const lines = (input.lines ?? []).map((l) => ({
      productDocumentId: String(l.productDocumentId ?? ''),
      quantity: Number(l.quantity),
      lotDocumentId: l.lotDocumentId || null,
    }));
    if (!lines.length) throw new StockError(400, 'BAD_REQUEST', 'El traspaso no tiene líneas');
    for (const l of lines) {
      if (!l.productDocumentId || !Number.isInteger(l.quantity) || l.quantity <= 0) {
        throw new StockError(400, 'BAD_REQUEST', 'Cada línea necesita producto y cantidad entera positiva');
      }
    }
    for (const loc of [from, to]) {
      if (loc) {
        const ph = await assertPharmacy(loc);
        if (ph.estado === 'inactivo') throw new StockError(409, 'PHARMACY_INACTIVE', `${ph.nombre} está inactiva`);
      }
    }

    const byProduct = new Map<string, typeof lines>();
    for (const l of lines) byProduct.set(l.productDocumentId, [...(byProduct.get(l.productDocumentId) ?? []), l]);

    return runOperation(
      { opKey: `transfer:${idemKey}`, kind: 'transfer', refType: 'stock-transfer', refDocumentId: idemKey, location: `${label(from)}→${label(to)}`, user, notes },
      async (tx) => {
        const today = todayMx();
        const now = new Date();
        let records = 0;

        for (const [pid, group] of [...byProduct].sort(([a], [b]) => a.localeCompare(b))) {
          const need = group.reduce((s, l) => s + l.quantity, 0);
          // Los traspasos no dejan negativos; solo la venta puede.
          await mutateStock(tx, pid, from, (b) => {
            if (b < need) {
              throw new StockError(409, 'INSUFFICIENT_STOCK', `Stock insuficiente en ${label(from)}: hay ${b}, se piden ${need}`, {
                productDocumentId: pid,
                available: b,
                requested: need,
              });
            }
            return b - need;
          });
          await mutateStock(tx, pid, to, (b) => b + need);

          const originLots = await lotsAt(tx, pid, from);
          const destLots = await lotsAt(tx, pid, to);

          for (const line of group) {
            const { portions, remaining } = consume(originLots, line.quantity, line.lotDocumentId, today);
            for (const p of portions) {
              recordLot(tx, pid, from, p.lot, -p.qty);

              // Mismo número, caducidad y costo en destino = mismo lote físico: se suma ahí. Con
              // otro costo va aparte, para no perder cuánto costó cada pieza.
              let dest = destLots.find(
                (d) =>
                  d.state !== 'vencido' &&
                  d.lotNumber === p.lot.lotNumber &&
                  d.expirationDate === p.lot.expirationDate &&
                  d.unitCost === p.lot.unitCost
              );
              if (dest) {
                dest.currentAmount += p.qty;
                dest.changed = true;
                recordLot(tx, pid, to, dest, p.qty);
              } else {
                const created = await strapi.documents(UID.lot).create({
                  data: {
                    product: pid,
                    ...(to ? { pharmacy: to } : {}),
                    ...(p.lot.compraDocumentId ? { compra: p.lot.compraDocumentId } : {}),
                    source_lot: p.lot.documentId,
                    lotNumber: p.lot.lotNumber,
                    ...(p.lot.expirationDate ? { expirationDate: p.lot.expirationDate } : {}),
                    ...(p.lot.unitCost != null ? { unitCost: p.lot.unitCost } : {}),
                    initialQuantity: p.qty,
                    currentAmount: p.qty,
                    state: 'activo',
                  },
                });
                dest = {
                  id: created.id,
                  documentId: created.documentId,
                  lotNumber: p.lot.lotNumber,
                  expirationDate: p.lot.expirationDate,
                  currentAmount: p.qty,
                  state: 'activo',
                  compraDocumentId: p.lot.compraDocumentId,
                  unitCost: p.lot.unitCost,
                };
                destLots.push(dest);
                recordLot(tx, pid, to, dest, p.qty);
              }

              await strapi.documents(UID.transfer).create({
                data: {
                  product: pid,
                  ...(from ? { from_pharmacy: from } : {}),
                  ...(to ? { to_pharmacy: to } : {}),
                  quantity: p.qty,
                  from_lot: p.lot.documentId,
                  to_lot: dest.documentId,
                  batchId: idemKey,
                  transferred_at: now,
                  ...(user?.documentId ? { transferred_by: user.documentId } : {}),
                  ...(notes ? { notes } : {}),
                },
              });
              records++;
            }

            // Lo que los lotes no cubren viaja sin lote (el stock ya se movió arriba).
            if (remaining > 0) {
              await strapi.documents(UID.transfer).create({
                data: {
                  product: pid,
                  ...(from ? { from_pharmacy: from } : {}),
                  ...(to ? { to_pharmacy: to } : {}),
                  quantity: remaining,
                  batchId: idemKey,
                  transferred_at: now,
                  ...(user?.documentId ? { transferred_by: user.documentId } : {}),
                  ...(notes ? { notes } : {}),
                },
              });
              records++;
            }
          }

          await writeLots(tx, pid, from, originLots);
          await writeLots(tx, pid, to, destLots);
        }
        return { batchId: idemKey, records };
      }
    );
  }

  /** Ajuste manual: fija o suma el stock de una ubicación, o la cantidad de un lote. */
  async function adjust(input: {
    productDocumentId: string;
    location: Loc;
    mode: 'set' | 'delta';
    value: number;
    reason?: string;
    lotDocumentId?: string | null;
    /**
     * Solo con lote. `true` (por defecto): el lote y el stock de la ubicación se mueven juntos
     * (rotura, pérdida de ese lote). `false`: solo el lote, para cuadrar lotes contra el stock
     * sin tocar el total (lo que marca la reconciliación).
     */
    affectStock?: boolean;
    idemKey: string;
    user?: any;
  }) {
    const { productDocumentId: pid, mode, reason, lotDocumentId, idemKey, user } = input;
    const affectStock = input.affectStock !== false;
    const value = Number(input.value);
    if (!pid) throw new StockError(400, 'BAD_REQUEST', 'Falta productDocumentId');
    if (!idemKey) throw new StockError(400, 'BAD_REQUEST', 'Falta idemKey');
    if (mode !== 'set' && mode !== 'delta') throw new StockError(400, 'BAD_REQUEST', 'mode debe ser set o delta');
    if (!Number.isInteger(value)) throw new StockError(400, 'BAD_REQUEST', 'value debe ser entero');
    const loc = input.location;
    if (loc) await assertPharmacy(loc);

    return runOperation(
      { opKey: `adjust:${idemKey}`, kind: 'adjust', refType: lotDocumentId ? 'inventory-lot' : 'product', refDocumentId: lotDocumentId || pid, location: label(loc), user, notes: reason },
      async (tx) => {
        if (lotDocumentId) {
          // Mismo orden de bloqueo que la venta (producto → farmacias → lotes): sin esto, una
          // corrección y una venta simultáneas del mismo producto podrían interbloquearse.
          if (affectStock) {
            await lockTotal(tx, pid);
            if (loc) await lockPharmacyStock(tx, pid, loc);
            else await sumPharmacies(tx, pid);
          }
          const lots = await lotsAt(tx, pid, loc);
          const lot = lots.find((l) => l.documentId === lotDocumentId);
          if (!lot) throw new StockError(404, 'LOT_NOT_AT_LOCATION', `El lote no está en ${label(loc)}`);
          const next = mode === 'set' ? value : lot.currentAmount + value;
          if (next < 0) throw new StockError(400, 'NEGATIVE_LOT', 'Un lote no puede quedar negativo');
          const delta = next - lot.currentAmount;
          lot.currentAmount = next;
          lot.changed = true;
          recordLot(tx, pid, loc, lot, delta);
          await writeLots(tx, pid, loc, lots);
          let stock: number | undefined;
          if (affectStock && delta !== 0) ({ after: stock } = await mutateStock(tx, pid, loc, (b) => b + delta));
          return { lotDocumentId, currentAmount: next, stock };
        }
        const { after } = await mutateStock(tx, pid, loc, (b) => (mode === 'set' ? value : b + value));
        return { stock: after };
      }
    );
  }

  /**
   * Conteo físico de un producto en una ubicación ("Cuadrar"). Cada lote queda con lo contado
   * y el stock de la ubicación queda en la suma de sus lotes más lo contado sin lote. Así stock
   * y lotes coinciden siempre después de cuadrar; la diferencia contra lo que había se aplica
   * al total (es una corrección real). Todo en una transacción.
   */
  async function count(input: {
    productDocumentId: string;
    location: Loc;
    lots: { lotDocumentId: string; amount: number }[];
    unlotted: number;
    reason?: string;
    idemKey: string;
    user?: any;
  }) {
    const { productDocumentId: pid, idemKey, user } = input;
    const loc = input.location;
    const unlotted = Number(input.unlotted ?? 0);
    const counted = (input.lots ?? []).map((l) => ({ id: String(l.lotDocumentId ?? ''), amount: Number(l.amount) }));
    if (!pid) throw new StockError(400, 'BAD_REQUEST', 'Falta productDocumentId');
    if (!idemKey) throw new StockError(400, 'BAD_REQUEST', 'Falta idemKey');
    if (!Number.isInteger(unlotted) || unlotted < 0) throw new StockError(400, 'BAD_REQUEST', 'Las unidades sin lote deben ser un entero ≥ 0');
    for (const c of counted) {
      if (!c.id || !Number.isInteger(c.amount) || c.amount < 0) {
        throw new StockError(400, 'BAD_REQUEST', 'Cada lote contado necesita una cantidad entera ≥ 0');
      }
    }
    if (loc) await assertPharmacy(loc);

    return runOperation(
      { opKey: `count:${idemKey}`, kind: 'adjust', refType: 'count', refDocumentId: pid, location: label(loc), user, notes: input.reason || 'Conteo físico' },
      async (tx) => {
        // Orden de bloqueo de siempre: producto → farmacias → lotes.
        await lockTotal(tx, pid);
        if (loc) await lockPharmacyStock(tx, pid, loc);
        else await sumPharmacies(tx, pid);
        const lots = await lotsAt(tx, pid, loc);

        for (const c of counted) {
          const lot = lots.find((l) => l.documentId === c.id);
          if (!lot) throw new StockError(404, 'LOT_NOT_AT_LOCATION', `Un lote contado no está en ${label(loc)}`);
          const delta = c.amount - lot.currentAmount;
          if (delta === 0) continue;
          lot.currentAmount = c.amount;
          lot.changed = true;
          recordLot(tx, pid, loc, lot, delta);
        }
        await writeLots(tx, pid, loc, lots);

        // Lo que hay = lo que tienen los lotes vigentes (los no contados conservan su cantidad)
        // más lo contado sin lote. Los vencidos ya se dieron de baja y no cuentan.
        const inLots = lots.filter((l) => l.state !== 'vencido').reduce((s, l) => s + l.currentAmount, 0);
        const target = inLots + unlotted;
        const { before, after } = await mutateStock(tx, pid, loc, () => target);
        return { stock: after, previous: before, inLots, unlotted };
      }
    );
  }

  /** Merma: marca lotes completos como vencidos y descuenta su cantidad del stock de su ubicación. */
  async function discard(input: { lotDocumentIds: string[]; reason: string; idemKey?: string; user?: any }) {
    const ids = [...new Set((input.lotDocumentIds ?? []).map(String).filter(Boolean))].sort();
    if (!ids.length) throw new StockError(400, 'BAD_REQUEST', 'No hay lotes que desechar');
    if (!DISCARD_REASONS.includes(input.reason)) throw new StockError(400, 'BAD_REQUEST', 'Motivo de merma inválido');

    const found = await strapi.db.query(UID.lot).findMany({
      where: { documentId: { $in: ids } },
      select: ['documentId'],
      populate: { product: { select: ['documentId', 'productName'] }, pharmacy: { select: ['documentId'] } },
    });
    const groups = new Map<string, { pid: string; loc: Loc; lots: string[] }>();
    const failed: string[] = [];
    for (const l of found) {
      if (!l.product?.documentId) {
        failed.push(l.documentId);
        continue;
      }
      const loc: Loc = l.pharmacy?.documentId ?? null;
      const key = `${l.product.documentId}|${label(loc)}`;
      const g = groups.get(key) ?? { pid: l.product.documentId, loc, lots: [] };
      g.lots.push(l.documentId);
      groups.set(key, g);
    }
    for (const id of ids) if (!found.some((l: any) => l.documentId === id)) failed.push(id);

    const discardedBy = input.user?.username ?? 'desconocido';
    return runOperation(
      { opKey: `discard:${input.idemKey || ids.join(',')}`, kind: 'discard', refType: 'inventory-lot', location: 'varios', user: input.user, notes: input.reason },
      async (tx) => {
        const now = new Date();
        let discardedLots = 0;
        for (const g of [...groups.values()].sort((a, b) => a.pid.localeCompare(b.pid))) {
          const lots = await lotsAt(tx, g.pid, g.loc);
          let discarded = 0;
          for (const lot of lots.filter((l) => g.lots.includes(l.documentId))) {
            if (lot.state !== 'activo' || lot.currentAmount <= 0) {
              tx.warnings.push({ code: 'LOT_NOT_DISCARDABLE', productDocumentId: g.pid, message: `El lote ${lot.lotNumber ?? ''} ya no está activo`, lotDocumentId: lot.documentId });
              continue;
            }
            const qty = lot.currentAmount;
            await tx
              .trx(table(UID.lot))
              .where('id', lot.id)
              .update({
                [col(UID.lot, 'currentAmount')]: 0,
                [col(UID.lot, 'state')]: 'vencido',
                [col(UID.lot, 'discardedAt')]: now,
                [col(UID.lot, 'discardedBy')]: discardedBy,
                [col(UID.lot, 'discardedQuantity')]: qty,
                [col(UID.lot, 'discardReason')]: input.reason,
                [col(UID.lot, 'updatedAt')]: now,
              });
            lot.currentAmount = 0;
            recordLot(tx, g.pid, g.loc, lot, -qty);
            discarded += qty;
            discardedLots++;
          }
          // Resta exacta: son unidades que existían en los lotes y se dieron de baja. Así el
          // total baja lo mismo que la suma de lotes y la reconciliación no se descuadra.
          if (discarded > 0) await mutateStock(tx, g.pid, g.loc, (b) => b - discarded);
        }
        return { discardedLots, failed };
      }
    );
  }

  /**
   * Foto de la bodega por producto para "Pasar toda la bodega": bodega (total − farmacias),
   * stock actual en la farmacia destino y lotes sin farmacia. Sin bloqueos: solo decide qué
   * productos procesar; cada uno se vuelve a leer bloqueado dentro de la transacción.
   */
  async function bodegaSnapshot(to: string) {
    const rows = new Map<
      string,
      { productDocumentId: string; productName: string; bodega: number; toStock: number; lots: number; lotUnits: number }
    >();
    const products = await strapi.db.query(UID.product).findMany({
      select: ['documentId', 'productName', 'stock_central', 'publishedAt'],
    });
    for (const p of products) {
      const cur = rows.get(p.documentId);
      if (cur && !p.publishedAt) continue; // la publicada manda sobre el borrador
      rows.set(p.documentId, { productDocumentId: p.documentId, productName: p.productName, bodega: Number(p.stock_central ?? 0), toStock: 0, lots: 0, lotUnits: 0 });
    }
    const phRows = await strapi.db
      .connection(table(UID.pharmacyStock))
      .select(`${col(UID.pharmacyStock, 'pairKey')} as pk`, `${col(UID.pharmacyStock, 'stock')} as stock`);
    for (const r of phRows) {
      const [pid, ph] = String(r.pk ?? '').split('__');
      const row = rows.get(pid);
      if (!row) continue;
      row.bodega -= Number(r.stock ?? 0);
      if (ph === to) row.toStock = Number(r.stock ?? 0);
    }
    const lots = await strapi.db.query(UID.lot).findMany({
      where: { pharmacy: { id: { $null: true } } },
      select: ['currentAmount', 'state'],
      populate: { product: { select: ['documentId'] } },
    });
    for (const l of lots) {
      const row = rows.get(l.product?.documentId);
      if (!row) continue;
      row.lots++;
      if (l.state === 'activo') row.lotUnits += Number(l.currentAmount ?? 0);
    }
    return [...rows.values()];
  }

  /**
   * Pasa a una farmacia todo lo que hay en la bodega: el stock y **todos** sus lotes (cualquier
   * estado, porque físicamente estaban ahí). El total no cambia.
   *
   * Si la farmacia estaba en negativo, esas unidades se vendieron sin lote antes de que los lotes
   * llegaran: se descuentan de los lotes recién movidos (por caducidad), sin pasar de lo que los
   * lotes exceden al stock. Así no aparece un descuadre por cada producto ya vendido.
   *
   * Va por tandas (`limit` productos por transacción) para no pasar el tiempo límite de la
   * petición con miles de productos. No hace falta llave por producto: una segunda corrida
   * encuentra la bodega en 0 y no mueve nada. Con `dryRun` solo devuelve el resumen.
   */
  async function moveAll(input: { to: Loc; dryRun?: boolean; limit?: number; idemKey?: string; user?: any }) {
    const to = input.to;
    if (!to) throw new StockError(400, 'BAD_REQUEST', 'Elige la farmacia destino');
    const ph = await assertPharmacy(to);
    if (ph.estado === 'inactivo') throw new StockError(409, 'PHARMACY_INACTIVE', `${ph.nombre} está inactiva`);

    const snapshot = await bodegaSnapshot(to);
    const pending = snapshot
      .filter((r) => r.bodega > 0 || r.lots > 0)
      .sort((a, b) => a.productDocumentId.localeCompare(b.productDocumentId));
    const negatives = snapshot.filter((r) => r.bodega < 0);
    const summary = {
      pharmacy: { documentId: ph.documentId, nombre: ph.nombre },
      products: pending.length,
      units: pending.reduce((s, r) => s + Math.max(0, r.bodega), 0),
      lots: pending.reduce((s, r) => s + r.lots, 0),
      soldUnlotted: pending.reduce((s, r) => s + Math.max(0, -r.toStock), 0),
      negativeBodega: negatives.length,
      negativeSamples: negatives.slice(0, 20).map((r) => ({ productDocumentId: r.productDocumentId, productName: r.productName, bodega: r.bodega })),
    };
    if (input.dryRun) return { ok: true, dryRun: true, ...summary };

    if (!input.idemKey) throw new StockError(400, 'BAD_REQUEST', 'Falta idemKey');
    const limit = Math.min(Math.max(Number(input.limit) || 100, 1), 300);
    const batch = pending.slice(0, limit);

    const res: any = await runOperation(
      { opKey: `move-all:${input.idemKey}`, kind: 'migration', refType: 'pharmacy', refDocumentId: to, location: `bodega→${label(to)}`, user: input.user, notes: 'Pasar toda la bodega a farmacia' },
      async (tx) => {
        const today = todayMx();
        let units = 0;
        let lotsMoved = 0;
        let soldApplied = 0;
        for (const item of batch) {
          const pid = item.productDocumentId;
          // Bodega bloqueada → sale todo lo positivo; un negativo no se mueve (se reporta).
          let amount = 0;
          await mutateStock(tx, pid, null, (b) => {
            amount = Math.max(0, b);
            return b - amount;
          });
          const { before: toBefore, after: toAfter } = await mutateStock(tx, pid, to, (b) => b + amount);
          units += amount;

          const moved = await lotsAt(tx, pid, null);
          const there = await lotsAt(tx, pid, to);
          for (const lot of moved) {
            await strapi.db.query(UID.lot).update({ where: { id: lot.id }, data: { pharmacy: ph.id } });
            if (lot.currentAmount > 0) {
              recordLot(tx, pid, null, { ...lot, currentAmount: 0 }, -lot.currentAmount);
              recordLot(tx, pid, to, lot, lot.currentAmount);
            }
            lotsMoved++;
          }

          const all = [...there, ...moved];
          const inLots = all.filter((l) => l.state === 'activo').reduce((s, l) => s + l.currentAmount, 0);
          const sold = Math.min(Math.max(0, -toBefore), Math.max(0, inLots - toAfter));
          if (sold > 0) {
            const { portions } = consume(all, sold, null, today);
            portions.forEach((p) => recordLot(tx, pid, to, p.lot, -p.qty));
            await writeLots(tx, pid, to, all);
            soldApplied += portions.reduce((s, p) => s + p.qty, 0);
          }
          if (item.bodega < 0) {
            tx.warnings.push({ code: 'NEGATIVE_BODEGA', productDocumentId: pid, message: `${item.productName}: la bodega estaba en ${item.bodega}; no se movió stock`, stock: item.bodega });
          }
        }
        // Con cientos de productos, releer cada nivel para la respuesta es caro y nadie lo usa.
        tx.touched.clear();
        return { products: batch.length, units, lotsMoved, soldApplied };
      }
    );
    return { ...res, remaining: res.duplicate ? pending.length : pending.length - batch.length };
  }

  /** Niveles de una ubicación para las pantallas de administración y reconciliación. */
  async function levels({ pharmacy }: { pharmacy: Loc }) {
    const loc = pharmacy;
    let minDefault = 5;
    const rows = new Map<string, { productDocumentId: string; productName: string; stock: number; minStock: number | null; lotsSum: number; lotsCount: number }>();

    if (loc === null) {
      const products = await strapi.db.query(UID.product).findMany({
        select: ['documentId', 'productName', 'stock_central', 'publishedAt'],
      });
      for (const p of products) {
        const cur = rows.get(p.documentId);
        // La fila publicada manda sobre el borrador.
        if (cur && !p.publishedAt) continue;
        rows.set(p.documentId, { productDocumentId: p.documentId, productName: p.productName, stock: Number(p.stock_central ?? 0), minStock: null, lotsSum: 0, lotsCount: 0 });
      }
      // La bodega es lo que queda del total después de las farmacias.
      const phRows = await strapi.db
        .connection(table(UID.pharmacyStock))
        .select(`${col(UID.pharmacyStock, 'pairKey')} as pk`, `${col(UID.pharmacyStock, 'stock')} as stock`);
      for (const r of phRows) {
        const pid = String(r.pk ?? '').split('__')[0];
        const row = rows.get(pid);
        if (row) row.stock -= Number(r.stock ?? 0);
      }
    } else {
      const ph = await assertPharmacy(loc);
      const full = await strapi.db.query(UID.pharmacy).findOne({ where: { id: ph.id }, select: ['min_stock_default'] });
      minDefault = Number(full?.min_stock_default ?? 5);
      const stocks = await strapi.db.query(UID.pharmacyStock).findMany({
        where: { pharmacy: { documentId: loc } },
        select: ['stock', 'min_stock'],
        populate: { product: { select: ['documentId', 'productName'] } },
      });
      for (const s of stocks) {
        if (!s.product?.documentId) continue;
        rows.set(s.product.documentId, {
          productDocumentId: s.product.documentId,
          productName: s.product.productName,
          stock: Number(s.stock ?? 0),
          minStock: s.min_stock ?? null,
          lotsSum: 0,
          lotsCount: 0,
        });
      }
    }

    const lots = await strapi.db.query(UID.lot).findMany({
      where: { state: 'activo', pharmacy: loc ? { documentId: loc } : { id: { $null: true } } },
      select: ['currentAmount'],
      populate: { product: { select: ['documentId', 'productName'] } },
    });
    for (const l of lots) {
      const pid = l.product?.documentId;
      if (!pid) continue;
      const r = rows.get(pid) ?? { productDocumentId: pid, productName: l.product.productName, stock: 0, minStock: null, lotsSum: 0, lotsCount: 0 };
      r.lotsSum += Number(l.currentAmount ?? 0);
      r.lotsCount++;
      rows.set(pid, r);
    }

    return { location: label(loc), minStockDefault: minDefault, items: [...rows.values()] };
  }

  // ── Rastreo de un lote ────────────────────────────────────────────────────────────

  /** De varias versiones (borrador/publicada) de un documento, la publicada: su id es el folio. */
  function byDocumentPreferPublished(rows: any[]) {
    const map = new Map<string, any>();
    for (const r of rows) {
      const cur = map.get(r.documentId);
      if (!cur || (!cur.publishedAt && r.publishedAt)) map.set(r.documentId, r);
    }
    return map;
  }

  /**
   * Historia de un lote físico: dónde queda existencia, qué operaciones lo movieron y en qué
   * ventas salió. Es la consulta de un retiro de lote.
   *
   * "Lote físico" = mismo producto y mismo número: un traspaso parcial parte el lote en dos
   * registros (uno por ubicación) y los dos son la misma mercancía.
   *
   * La fuente es la bitácora `stock-operation` (existe desde el stock por farmacia,
   * 28-sep-2026): sus movimientos traen el lote exacto que movió cada operación. Las ventas
   * sin operación (anteriores) se completan con el lote que eligió el cajero, marcadas
   * `exact: false`.
   */
  async function lotTrace({ lotDocumentId }: { lotDocumentId: string }) {
    if (!lotDocumentId) throw new StockError(400, 'BAD_REQUEST', 'Falta el lote');
    const lot = await strapi.db.query(UID.lot).findOne({
      where: { documentId: lotDocumentId },
      select: ['documentId', 'lotNumber', 'expirationDate'],
      populate: { product: { select: ['documentId', 'productName'] } },
    });
    if (!lot) throw new StockError(404, 'LOT_NOT_FOUND', `No existe el lote ${lotDocumentId}`);

    const productDocId: string | null = lot.product?.documentId ?? null;
    const siblings: any[] = await strapi.db.query(UID.lot).findMany({
      where:
        lot.lotNumber && productDocId
          ? { lotNumber: lot.lotNumber, product: { documentId: productDocId } }
          : { documentId: lotDocumentId },
      select: ['documentId', 'lotNumber', 'expirationDate', 'initialQuantity', 'currentAmount', 'state', 'discardedQuantity', 'unitCost'],
      populate: {
        pharmacy: { select: ['documentId', 'nombre'] },
        compra: { select: ['documentId'], populate: { proveedor: { select: ['name'] } } },
      },
      orderBy: { id: 'asc' },
    });
    const ids: string[] = siblings.map((l) => l.documentId);
    const idSet = new Set(ids);

    const pharmacies = await strapi.db.query(UID.pharmacy).findMany({ select: ['documentId', 'nombre'] });
    const pharmacyName = new Map<string, string>(pharmacies.map((p: any) => [p.documentId, p.nombre]));
    const placeName = (location: string) =>
      location === 'bodega' ? 'Bodega central' : pharmacyName.get(location) ?? location;

    // Operaciones que tocaron alguno de esos lotes. `movements` es jsonb: `@>` encuentra el lote
    // dentro del arreglo en la base, sin traer la bitácora entera. Solo Postgres (local y prod).
    const opCol = (attr: string) => col(UID.operation, attr);
    const mc = opCol('movements');
    const ops: any[] = await strapi.db
      .connection(table(UID.operation))
      .select(
        `${opCol('opKey')} as opKey`,
        `${opCol('kind')} as kind`,
        `${opCol('refType')} as refType`,
        `${opCol('refDocumentId')} as refDocumentId`,
        `${opCol('notes')} as notes`,
        `${mc} as movements`,
        `${opCol('createdAt')} as createdAt`
      )
      .where((q: any) => {
        for (const id of ids) q.orWhereRaw('??::jsonb @> ?::jsonb', [mc, JSON.stringify([{ lotDocumentId: id }])]);
      })
      .orderBy(opCol('createdAt'), 'asc');

    const movements = ops
      .map((op) => {
        const raw: Movement[] = (typeof op.movements === 'string' ? JSON.parse(op.movements) : op.movements) ?? [];
        const moves = raw
          .filter((m) => m.lotDocumentId && idSet.has(m.lotDocumentId))
          .map((m) => ({
            lotDocumentId: m.lotDocumentId as string,
            location: m.location,
            locationName: placeName(m.location),
            delta: Number(m.delta ?? 0),
          }));
        return {
          opKey: op.opKey as string,
          kind: op.kind as string,
          refType: (op.refType ?? null) as string | null,
          refDocumentId: (op.refDocumentId ?? null) as string | null,
          notes: (op.notes ?? null) as string | null,
          fecha: new Date(op.createdAt).toISOString(),
          moves,
          delta: moves.reduce((s, m) => s + m.delta, 0),
          folio: null as number | null,
          refLabel: null as string | null,
        };
      })
      .filter((m) => m.moves.length > 0);

    // Ventas anteriores a la bitácora: solo se sabe el lote que eligió el cajero. Las que sí
    // tienen operación se excluyen aunque el lote elegido coincida: la operación manda.
    const chosen: any[] = await strapi.documents(UID.venta).findMany({
      filters: { venta: { lotDocumentId: { $in: ids } } },
      fields: ['documentId'],
      populate: { venta: { fields: ['lotDocumentId', 'quantity'] } },
      limit: 5000,
    });
    const chosenIds = [...new Set(chosen.map((v) => v.documentId as string))];
    const withOp = new Set(
      chosenIds.length
        ? (
            await strapi.db.query(UID.operation).findMany({
              where: { opKey: { $in: chosenIds.map((d) => `sale:${d}`) } },
              select: ['refDocumentId'],
            })
          ).map((o: any) => o.refDocumentId)
        : []
    );
    const fallbackQty = new Map<string, number>();
    for (const v of chosen) {
      if (withOp.has(v.documentId)) continue;
      const qty = (v.venta ?? [])
        .filter((l: any) => l.lotDocumentId && idSet.has(l.lotDocumentId))
        .reduce((s: number, l: any) => s + Number(l.quantity ?? 0), 0);
      // Draft y publicada traen las mismas líneas: se toma una vez por documento.
      if (qty > 0 && !fallbackQty.has(v.documentId)) fallbackQty.set(v.documentId, qty);
    }

    // Devoluciones que regresaron piezas a este lote, con la venta de la que vienen.
    const returnIds = [...new Set(movements.filter((m) => m.kind === 'return' && m.refDocumentId).map((m) => m.refDocumentId as string))];
    const devoluciones = returnIds.length
      ? byDocumentPreferPublished(
          await strapi.db.query(UID.devolucion).findMany({
            where: { documentId: { $in: returnIds } },
            select: ['id', 'documentId', 'publishedAt'],
            populate: { venta: { select: ['documentId'] } },
          })
        )
      : new Map();
    const returnedByVenta = new Map<string, number>();
    for (const m of movements) {
      const ventaDoc = m.kind === 'return' ? devoluciones.get(m.refDocumentId)?.venta?.documentId : null;
      if (ventaDoc) returnedByVenta.set(ventaDoc, (returnedByVenta.get(ventaDoc) ?? 0) + m.delta);
    }

    const saleOps = movements.filter((m) => m.kind === 'sale' && m.refDocumentId);
    const ventaIds = [
      ...new Set([...saleOps.map((m) => m.refDocumentId as string), ...fallbackQty.keys(), ...returnedByVenta.keys()]),
    ];
    const ventas = ventaIds.length
      ? byDocumentPreferPublished(
          await strapi.db.query(UID.venta).findMany({
            where: { documentId: { $in: ventaIds } },
            select: ['id', 'documentId', 'fecha', 'estado', 'operador', 'publishedAt'],
            populate: { pharmacies: { select: ['nombre'] } },
          })
        )
      : new Map();

    const compraIds = [...new Set(movements.filter((m) => m.kind === 'purchase' && m.refDocumentId).map((m) => m.refDocumentId as string))];
    const compras = compraIds.length
      ? byDocumentPreferPublished(
          await strapi.db.query(UID.compra).findMany({
            where: { documentId: { $in: compraIds } },
            select: ['id', 'documentId', 'publishedAt'],
            populate: { proveedor: { select: ['name'] } },
          })
        )
      : new Map();

    for (const m of movements) {
      if (m.kind === 'sale') m.folio = ventas.get(m.refDocumentId)?.id ?? null;
      if (m.kind === 'purchase') {
        const c = compras.get(m.refDocumentId);
        m.folio = c?.id ?? null;
        m.refLabel = c?.proveedor?.name ?? null;
      }
      if (m.kind === 'return') {
        const d = devoluciones.get(m.refDocumentId);
        m.folio = d?.id ?? null;
        const vid = d?.venta?.documentId ? ventas.get(d.venta.documentId)?.id : null;
        m.refLabel = vid ? `de la venta #${String(vid).padStart(5, '0')}` : null;
      }
    }

    const saleRow = (documentId: string, quantity: number, exact: boolean, fallbackFecha: string | null) => {
      const v = ventas.get(documentId);
      return {
        ventaDocumentId: documentId,
        folio: (v?.id ?? null) as number | null,
        fecha: (v?.fecha ?? fallbackFecha) as string | null,
        estado: (v?.estado ?? null) as string | null,
        operador: (v?.operador ?? null) as string | null,
        pharmacyName: (v?.pharmacies?.[0]?.nombre ?? null) as string | null,
        quantity,
        /** Piezas de esa venta que regresaron a este lote por devolución. */
        returned: returnedByVenta.get(documentId) ?? 0,
        exact,
      };
    };
    const sales = [
      // Hay una sola operación por venta (`sale:<id>`) aunque el producto vaya en varias
      // líneas, así que cada venta aparece una vez con el total que salió del lote.
      ...saleOps.map((m) => saleRow(m.refDocumentId as string, -m.delta, true, m.fecha)),
      ...[...fallbackQty].map(([docId, qty]) => saleRow(docId, qty, false, null)),
    ].sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')));

    return {
      lot: {
        documentId: lot.documentId,
        lotNumber: lot.lotNumber ?? null,
        expirationDate: lot.expirationDate ?? null,
        product: lot.product ? { documentId: lot.product.documentId, productName: lot.product.productName } : null,
      },
      locations: siblings.map((l) => {
        const location = l.pharmacy?.documentId ?? 'bodega';
        return {
          documentId: l.documentId,
          location,
          locationName: placeName(location),
          currentAmount: Number(l.currentAmount ?? 0),
          initialQuantity: l.initialQuantity ?? null,
          discardedQuantity: l.discardedQuantity ?? null,
          state: l.state,
          unitCost: costo(l.unitCost),
          supplierName: (l.compra?.proveedor?.name ?? null) as string | null,
        };
      }),
      sales,
      movements: movements.reverse(),
    };
  }

  return {
    sale,
    saleReturn,
    purchase,
    transfer,
    adjust,
    count,
    discard,
    moveAll,
    levels,
    lotTrace,
    revisarCostos,
    autorizarBajoCosto,
  };
};
