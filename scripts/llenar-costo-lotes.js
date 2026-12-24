/**
 * Llena `inventory-lot.unitCost` y `product.ultimoCosto` desde las compras ya registradas.
 * Los dos campos nacieron el 24-dic-2026; las compras posteriores los llenan solas.
 *
 *   node --env-file=.env scripts/llenar-costo-lotes.js             # simulación
 *   node --env-file=.env scripts/llenar-costo-lotes.js --aplicar   # escribe
 *
 * Imprime el host antes de nada: revisar que sea la base que se quiere (.env = dev-local).
 *
 * Reglas:
 * - Solo escribe donde está vacío: repetirlo no pisa nada.
 * - Un lote toma el costo del renglón de SU compra con el mismo producto y número. Si ese número
 *   entró a dos costos distintos es ambiguo y se deja vacío.
 * - Un lote sin compra se queda sin costo: no se inventa. La venta usa `ultimoCosto`.
 * - Va por SQL y no por la API: un PUT al producto publicaría borradores a medias.
 */
const { Client } = require('pg');

const APLICAR = process.argv.includes('--aplicar');

const RENGLONES = `
  it as (
    select co.document_id compra, p.document_id producto, lower(coalesce(trim(i.numero_lote), '')) numero,
           i.costo_unitario::numeric costo, i.quantity cantidad, co.fecha, co.estado, co.id compra_id
    from compras_pos co
    join compras_pos_cmps m on m.entity_id = co.id and m.field = 'items'
    join components_compra_item_compra_items i on i.id = m.cmp_id
    join components_compra_item_compra_items_product_lnk pl on pl.compra_item_id = i.id
    join products p on p.id = pl.product_id
    where i.costo_unitario > 0 and i.quantity > 0
  )`;

const LOTES = `
  with ${RENGLONES},
  lote as (
    select distinct l.id, l.unit_cost, l.state, l.current_amount, lower(coalesce(trim(l.lot_number), '')) numero,
           co.document_id compra, p.document_id producto
    from inventory_lots l
    left join inventory_lots_compra_lnk k on k.inventory_lot_id = l.id
    left join compras_pos co on co.id = k.compra_pos_id
    left join inventory_lots_product_lnk lp on lp.inventory_lot_id = l.id
    left join products p on p.id = lp.product_id
  ),
  casado as (
    select lote.id, lote.unit_cost, lote.state, lote.current_amount, lote.compra,
           count(distinct it.costo) costos, min(it.costo) costo
    from lote left join it on it.compra = lote.compra and it.producto = lote.producto and it.numero = lote.numero
    group by 1, 2, 3, 4, 5
  )`;

const PRODUCTOS = `
  with ${RENGLONES},
  por_compra as (
    select producto, compra_id, max(fecha) fecha, round(sum(costo * cantidad) / sum(cantidad), 2) costo
    from it where estado = 'registrada' group by 1, 2
  ),
  ultimo as (select distinct on (producto) producto, costo from por_compra order by producto, fecha desc, compra_id desc)`;

(async () => {
  // Igual que config/database.ts: con DATABASE_URL o con los campos sueltos.
  const { DATABASE_URL: url, DATABASE_HOST, DATABASE_PORT, DATABASE_NAME, DATABASE_USERNAME, DATABASE_PASSWORD } = process.env;
  if (!url && !DATABASE_HOST) throw new Error('Falta DATABASE_URL o DATABASE_HOST.');
  const conexion = url
    ? { connectionString: url }
    : { host: DATABASE_HOST, port: Number(DATABASE_PORT || 5432), database: DATABASE_NAME, user: DATABASE_USERNAME, password: DATABASE_PASSWORD };
  console.log(`Base: ${url ? new URL(url).hostname : DATABASE_HOST} · ${APLICAR ? 'APLICAR' : 'simulación'}`);

  const db = new Client({ ...conexion, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    // La simulación va en solo lectura: ni siquiera bloquea filas en producción.
    await db.query(APLICAR ? 'begin' : 'begin read only');
    console.table(
      (
        await db.query(`${LOTES}
          select case when unit_cost is not null then 'ya tenía costo'
                      when compra is null then 'sin compra (se queda vacío)'
                      when costos = 1 then 'se llena'
                      when costos > 1 then 'ambiguo (se queda vacío)'
                      else 'compra sin costo (se queda vacío)' end resultado,
                 count(*)::int lotes,
                 coalesce(sum(current_amount) filter (where state = 'activo'), 0)::int piezas_activas
          from casado group by 1 order by 2 desc`)
      ).rows
    );
    const deLotes = 'from casado c where c.id = l.id and l.unit_cost is null and c.costos = 1';
    const deProductos = 'from ultimo u where u.producto = p.document_id and p.ultimo_costo is null';
    let lotes, productos;
    if (APLICAR) {
      lotes = (await db.query(`${LOTES} update inventory_lots l set unit_cost = c.costo ${deLotes}`)).rowCount;
      productos = (await db.query(`${PRODUCTOS} update products p set ultimo_costo = u.costo ${deProductos}`)).rowCount;
    } else {
      const contar = async (cte, tabla, resto) =>
        (await db.query(`${cte} select count(*)::int n from ${tabla} where exists (select 1 ${resto})`)).rows[0].n;
      lotes = await contar(LOTES, 'inventory_lots l', deLotes);
      productos = await contar(PRODUCTOS, 'products p', deProductos);
    }
    console.log(`Lotes: ${lotes} · filas de producto (borrador y publicada): ${productos}`);
    await db.query(APLICAR ? 'commit' : 'rollback');
    console.log(APLICAR ? 'Aplicado.' : 'Simulación: no se guardó nada. Con --aplicar se escribe.');
  } catch (e) {
    await db.query('rollback');
    throw e;
  } finally {
    await db.end();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
