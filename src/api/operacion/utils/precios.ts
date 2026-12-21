/**
 * Precios por sucursal (dic-2026, pedido de dirección: «no supo los precios de
 * las sucursales»). Solo lectura: lo que cobraría el POS de cada farmacia hoy.
 *
 * El cálculo repite el del POS (`point-of-sale/src/lib/tarifas.ts` y
 * `pricing.ts`), que es la autoridad:
 * - mostrador = `price` + IVA del producto;
 * - miembro/proveedor = `priceMember` + IVA;
 * - tarifa extra de la farmacia = `precioBase` × (1 + % de la regla) + IVA. La
 *   regla de categoría gana a patente/genérico; sin regla o sin el precio base,
 *   el producto va a precio de mostrador.
 * - consultas (service-rate) = precio + IVA 8 %. Si la farmacia tiene consultas
 *   asignadas, el POS solo muestra esas; sin ninguna, todas.
 * - farmacia con `posConfig.ivaFronterizo` en false (fuera de la región fronteriza): lo
 *   que iría al 8 % (productos con `iva8` y consultas) va al 16 %; el resto igual.
 * Si el POS cambia su fórmula, esto debe cambiar con él.
 */

const IVA: Record<string, number> = { iva0: 0, iva8: 0.08, iva16: 0.16 };
const IVA_SERVICIO = "iva8";

/**
 * Tasa que se cobra en la farmacia: fuera de la región fronteriza el 8 % es 16 % (el 8 % es
 * el 16 % con el estímulo fiscal de la frontera). `fronterizo` vale true salvo que la
 * farmacia lo apague, igual que en el POS (`impuestoEnSucursal`).
 */
const tasa = (impuesto: string | null | undefined, fronterizo = true) =>
  !fronterizo && impuesto === "iva8" ? IVA.iva16 : IVA[impuesto ?? ""] ?? 0;
/** posConfig.ivaFronterizo de la farmacia: sin capturar = fronteriza, como hoy. */
const esFronteriza = (f: any) => f?.posConfig?.ivaFronterizo !== false;
const MAX_PRODUCTOS = 8;

export type Regla = { grupo: "patente" | "generico" | "categoria"; categoria: string | null; porcentaje: number };
export type Tarifa = { nombre: string; precioBase: "price" | "priceMember"; reglas: Regla[] };

const redondear = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
export const sinAcentos = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Tarifas válidas de la farmacia, como `resolveTarifas` del POS: descarta lo que no se puede aplicar. */
export function leerTarifas(raw: any[] | null | undefined): Tarifa[] {
  const tarifas: Tarifa[] = [];
  for (const t of raw ?? []) {
    const nombre = String(t?.nombre ?? "").trim();
    if (!nombre || tarifas.some((x) => x.nombre === nombre)) continue;
    const reglas: Regla[] = [];
    for (const r of t.reglas ?? []) {
      const pct = num(r?.porcentaje);
      if (pct === null || pct < 0) continue;
      if (r.grupo === "patente" || r.grupo === "generico") reglas.push({ grupo: r.grupo, categoria: null, porcentaje: pct });
      else if (r.grupo === "categoria" && r.categoria?.slug) reglas.push({ grupo: "categoria", categoria: r.categoria.slug, porcentaje: pct });
    }
    if (reglas.length) tarifas.push({ nombre, precioBase: t.precioBase === "price" ? "price" : "priceMember", reglas });
  }
  return tarifas;
}

type ProductoPrecio = { price: unknown; priceMember: unknown; impuesto?: string | null; drug_type?: string | null; categoria?: string | null };

/** Precio con IVA de un producto en una tarifa, o null si la tarifa no le aplica (va a mostrador). */
export function precioEnTarifa(p: ProductoPrecio, t: Tarifa, fronterizo = true): { precio: number; porcentaje: number } | null {
  const base = num(p[t.precioBase]);
  if (base === null) return null;
  const regla =
    (p.categoria ? t.reglas.find((r) => r.grupo === "categoria" && r.categoria === p.categoria) : undefined) ??
    (p.drug_type === "branded" ? t.reglas.find((r) => r.grupo === "patente") : p.drug_type === "generic" ? t.reglas.find((r) => r.grupo === "generico") : undefined);
  if (!regla) return null;
  return { precio: redondear(base * (1 + regla.porcentaje / 100) * (1 + tasa(p.impuesto, fronterizo))), porcentaje: regla.porcentaje };
}

export function conIva(valor: unknown, impuesto: string | null | undefined, fronterizo = true): number | null {
  const n = num(valor);
  return n === null ? null : redondear(n * (1 + tasa(impuesto, fronterizo)));
}

export const servicioConIva = (valor: unknown, fronterizo = true) => {
  const n = num(valor);
  return n === null ? null : redondear(n * (1 + tasa(IVA_SERVICIO, fronterizo)));
};

async function buscarFilas(strapi: any, q: string) {
  return strapi.db.query("api::product.product").findMany({
    where: {
      publishedAt: { $notNull: true },
      active: true,
      $or: [{ productName: { $containsi: q } }, { sal: { $containsi: q } }, { barCode: q }, { sku: q }],
    },
    select: ["documentId", "productName", "sal", "price", "priceMember", "impuesto", "drug_type", "conReceta", "stock_central"],
    populate: { category: { select: ["slug", "categoryName"] }, pharmacy_stocks: { select: ["stock"], populate: { pharmacy: { select: ["documentId"] } } } },
    limit: 40,
  });
}

/**
 * Productos que coinciden con `buscar` (nombre, sal, código) y su precio en cada
 * farmacia activa, con existencia. `farmacia` (nombre) acota a una sucursal.
 * Las consultas de cada farmacia salen si se busca «consulta» o su nombre.
 */
export async function preciosPorSucursal(strapi: any, buscar: string, farmacia?: string | null) {
  const q = buscar.trim().slice(0, 60);
  let filas = await buscarFilas(strapi, q);
  if (!filas.length && sinAcentos(q) !== q.toLowerCase()) filas = await buscarFilas(strapi, sinAcentos(q));
  if (!filas.length && q.includes(" ")) filas = await buscarFilas(strapi, q.split(/\s+/)[0]);

  const todas = await strapi.db.query("api::pharmacy.pharmacy").findMany({
    where: { estado: "activo" },
    select: ["documentId", "nombre"],
    populate: {
      posConfig: { select: ["ivaFronterizo"] },
      tarifas: { populate: { reglas: { populate: { categoria: { select: ["slug"] } } } } },
      consultas: { select: ["price"], populate: { medical_service: { select: ["name"] }, doctor: { select: ["doctorName"] } } },
    },
    orderBy: { nombre: "asc" },
  });
  const filtro = farmacia ? sinAcentos(farmacia) : null;
  const farmacias = filtro ? todas.filter((f: any) => sinAcentos(f.nombre).includes(filtro)) : todas;

  const vistos = new Set<string>();
  const productos = filas
    .filter((p: any) => !vistos.has(p.documentId) && vistos.add(p.documentId))
    .slice(0, MAX_PRODUCTOS)
    .map((p: any) => {
      const base = { price: p.price, priceMember: p.priceMember, impuesto: p.impuesto, drug_type: p.drug_type, categoria: p.category?.slug ?? null };
      const mostrador = conIva(p.price, p.impuesto);
      return {
        producto: p.productName,
        sal: p.sal ?? null,
        conReceta: Boolean(p.conReceta),
        tipo: p.drug_type === "branded" ? "patente" : p.drug_type === "generic" ? "genérico" : null,
        categoria: p.category?.categoryName ?? null,
        mostrador,
        miembroProveedor: conIva(p.priceMember, p.impuesto),
        bodega: Math.max(0, (Number(p.stock_central) || 0) - (p.pharmacy_stocks ?? []).reduce((s: number, x: any) => s + (Number(x.stock) || 0), 0)),
        sucursales: farmacias.map((f: any) => {
          const existencia = (p.pharmacy_stocks ?? []).filter((x: any) => x.pharmacy?.documentId === f.documentId).reduce((s: number, x: any) => s + (Number(x.stock) || 0), 0);
          // Fuera de la frontera el 8 % se cobra al 16 %: el mostrador de la sucursal puede no
          // ser el general de arriba (que va con la tasa del catálogo).
          const fronterizo = esFronteriza(f);
          const mostradorSucursal = conIva(p.price, p.impuesto, fronterizo);
          const tarifas = leerTarifas(f.tarifas).map((t) => {
            const r = precioEnTarifa(base, t, fronterizo);
            return r ? { tarifa: t.nombre, precio: r.precio, aumento: `+${r.porcentaje}% sobre ${t.precioBase === "price" ? "mostrador" : "precio miembro"}` } : { tarifa: t.nombre, precio: mostradorSucursal, aumento: "no le aplica: precio de mostrador" };
          });
          return {
            sucursal: f.nombre,
            existencia,
            mostrador: mostradorSucursal,
            ...(fronterizo ? {} : { iva: "fuera de la frontera: lo de 8 % va al 16 %" }),
            ...(tarifas.length ? { tarifas } : {}),
          };
        }),
      };
    });

  const palabras = sinAcentos(q).split(/\s+/).filter((w) => w.length > 2);
  const pideConsulta = palabras.some((w) => w.startsWith("consult"));
  const consultas = farmacias
    .map((f: any) => ({
      sucursal: f.nombre,
      consultas: (f.consultas ?? [])
        .filter((c: any) => pideConsulta || palabras.some((w) => sinAcentos(`${c.medical_service?.name ?? ""} ${c.doctor?.doctorName ?? ""}`).includes(w)))
        .map((c: any) => ({ consulta: c.medical_service?.name ?? "Consulta", doctor: c.doctor?.doctorName ?? null, precio: servicioConIva(c.price, esFronteriza(f)) })),
    }))
    .filter((f: any) => f.consultas.length);

  return {
    buscar: q,
    productos,
    ...(consultas.length ? { consultas } : {}),
    sucursales: farmacias.map((f: any) => f.nombre),
    ...(farmacia && !farmacias.length ? { aviso: `No hay farmacia activa que se llame «${farmacia}». Activas: ${todas.map((f: any) => f.nombre).join(", ")}.` } : {}),
    ...(productos.length || consultas.length ? {} : { sugerencia: "Sin coincidencias: prueba con la sustancia activa, otra parte del nombre o el código de barras." }),
    fuente: "Catálogo del POS (Strapi) con las tarifas de cada farmacia, IVA incluido, como lo cobra el POS hoy. Precio de lista: no autoriza descuentos.",
  };
}
