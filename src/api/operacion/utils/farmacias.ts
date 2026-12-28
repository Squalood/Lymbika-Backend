/**
 * Revisión diaria de cada farmacia con los datos del POS (dic-2026, pedido
 * del Dr. Parra: R+C Delicias ya opera y «debe tener todo y checarlo»). Sin
 * IA y solo lectura: no toca stock, cajas ni facturas.
 *
 * Por farmacia activa: ventas de la semana, días hábiles sin ventas, cajas
 * abiertas de días anteriores, diferencias de corte, facturas por cobrar y
 * vencidas, productos bajo mínimo y lotes sin caducidad. Lo que pide acción se
 * vuelve UNA tarea con la acción concreta (no otra mientras siga abierta):
 * caja sin corte y lotes sin caducidad → farmacia; facturas vencidas →
 * facturación; sin ventas registradas → farmacia («¿se cobra fuera del POS?»).
 *
 * Ventas con pérdida (27-dic-2026, «R+C vende más barato que el proveedor y
 * perdemos»): cada renglón de producto de los últimos 7 días cuyo subtotal (sin
 * IVA) quedó por debajo del costo grabado en la venta (`unitCost`, snapshot de
 * `priceMember`). La causa sale del propio renglón: precio tecleado a mano,
 * venta de membresía o precio de lista bajo el costo. Además, una vez al día
 * para todo el catálogo: productos con mostrador (`price`) menor al costo.
 */

import { CAMPOS_VERSION, leerCajasPOS, leerVentasPOS, unaPorDocumento } from "./metricas-pos";
import { diaLocal, hoyLocal, sumarDias } from "../../case/utils/fechas";
import { contextoDeAsignacion, crearTareaServidor, hayTareaAbierta, type NuevaTarea } from "./tareas";

export type CajaF = { documentId: string; fecha: string; estado: string; diffMXN: number | null };
export type FacturaF = { estado: string; estadoPago: string | null; total: number; montoPagado: number; fecha: string | null; vence: string | null; cliente: string | null };
export type DatosFarmacia = {
  documentId: string;
  nombre: string;
  ventas: Array<{ fecha: string; total: number }>;
  cajas: CajaF[];
  facturas: FacturaF[];
  bajoMinimo: number;
  conExistencia: number;
  lotesSinCaducidad: number;
  /** Renglones de producto de los últimos días (para ventas con pérdida). */
  renglones?: Renglon[];
};

export type Renglon = {
  fecha: string;
  producto: string;
  cantidad: number;
  totalLine: number;
  tax: string | null;
  unitCost: number | null;
  precioManual: boolean;
  precioLista: number | null;
  esMembresia: boolean;
  operador: string | null;
};
export type Perdida = Renglon & { subtotal: number; costo: number; perdida: number; causa: "manual" | "membresia" | "lista" };

export type Accion = { clave: string; titulo: string; tipo: NuevaTarea["tipo"]; motivo: string; prioridad: "normal" | "alta" };
export type Revision = { farmacia: string; documentId: string; lineas: string[]; acciones: Accion[] };

const DIFERENCIA_MXN = 50;
/** Menos de 50 centavos por renglón es redondeo, no pérdida. */
const TOLERANCIA_MXN = 0.5;
const IVA_RENGLON: Record<string, number> = { iva8: 0.08, iva16: 0.16 };

/** Renglones vendidos por debajo del costo. Subtotal y costo, los dos sin IVA (igual que el CSV del POS). */
export function ventasConPerdida(renglones: Renglon[], desde: string, hasta: string): Perdida[] {
  const out: Perdida[] = [];
  for (const r of renglones) {
    const dia = diaLocal(r.fecha);
    if (dia < desde || dia >= hasta || r.unitCost == null || !(r.cantidad > 0)) continue;
    const subtotal = r.totalLine / (1 + (IVA_RENGLON[r.tax ?? ""] ?? 0));
    const costo = r.unitCost * r.cantidad;
    const perdida = costo - subtotal;
    if (perdida < TOLERANCIA_MXN) continue;
    const causa = r.precioManual ? "manual" : r.esMembresia ? "membresia" : "lista";
    out.push({ ...r, subtotal, costo, perdida, causa });
  }
  return out.sort((a, b) => b.perdida - a.perdida);
}

const CAUSA: Record<Perdida["causa"], string> = {
  manual: "precio tecleado a mano",
  membresia: "venta de membresía",
  lista: "precio de lista menor al costo",
};

export type ProductoCatalogo = { productName: string; price: number | null; priceMember: number | null; ultimoCosto: number | null };
export type BajoCosto = ProductoCatalogo & { mostradorBajo: boolean; miembroBajo: boolean };

/**
 * Productos cuyo precio de mostrador o de miembro (sin IVA) quedó por debajo del
 * costo real de la última compra (`ultimoCosto`; `priceMember` es precio de venta,
 * no costo). Sin compra registrada no hay con qué comparar y no se señala.
 */
export function catalogoBajoCosto(ps: ProductoCatalogo[]): BajoCosto[] {
  const out: BajoCosto[] = [];
  for (const p of ps) {
    const c = p.ultimoCosto;
    if (c == null || !(c > 0)) continue;
    const mostradorBajo = p.price != null && p.price > 0 && p.price < c;
    const miembroBajo = p.priceMember != null && p.priceMember > 0 && p.priceMember < c;
    if (mostradorBajo || miembroBajo) out.push({ ...p, mostradorBajo, miembroBajo });
  }
  const peor = (x: BajoCosto) => Math.min(x.price ?? Infinity, x.priceMember ?? Infinity) - x.ultimoCosto!;
  return out.sort((a, b) => peor(a) - peor(b));
}

export function accionCatalogo(ps: ProductoCatalogo[]): Accion | null {
  const bajo = catalogoBajoCosto(ps);
  if (!bajo.length) return null;
  const nM = bajo.filter((x) => x.mostradorBajo).length;
  const nMi = bajo.filter((x) => x.miembroBajo).length;
  return {
    clave: "bajocosto",
    titulo: `Catálogo: ${bajo.length} producto${bajo.length === 1 ? "" : "s"} con precio menor al costo de compra`,
    tipo: "farmacia",
    prioridad: "alta",
    motivo:
      `Mostrador bajo el costo: ${nM}; miembro bajo el costo: ${nMi}. ` +
      bajo
        .slice(0, 12)
        .map((p) => `${p.productName}: costo ${pesos2(p.ultimoCosto!)}, mostrador ${p.price != null ? pesos2(p.price) : "sin precio"}, miembro ${p.priceMember != null ? pesos2(p.priceMember) : "sin precio"}`)
        .join("; ") +
      ". Subir el precio en el POS (o corregir la compra si el costo se capturó mal); mientras tanto cada venta de estos productos pierde.",
  };
}
const pesos2 = (n: number) => `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-MX")}`;

/** Días hábiles (lun–sáb) entre desde y hasta, ambos incluidos. */
function habiles(desde: string, hasta: string) {
  const out: string[] = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) if (new Date(`${d}T12:00:00Z`).getUTCDay() !== 0) out.push(d);
  return out;
}

export function revisarFarmacia(f: DatosFarmacia, hoy: string): Revision {
  const lineas: string[] = [];
  const acciones: Accion[] = [];
  const desde = sumarDias(hoy, -7);
  const semana = f.ventas.filter((v) => diaLocal(v.fecha) >= desde && diaLocal(v.fecha) < hoy);
  const total = semana.reduce((a, v) => a + v.total, 0);
  const conVenta = new Set(f.ventas.map((v) => diaLocal(v.fecha)));
  const ultimos3 = habiles(sumarDias(hoy, -4), sumarDias(hoy, -1)).slice(-3);
  const sinVenta = ultimos3.filter((d) => !conVenta.has(d));
  lineas.push(`Ventas 7 días: ${semana.length} por ${pesos(total)}${sinVenta.length ? `; sin ventas: ${sinVenta.join(", ")}` : ""}`);
  if (ultimos3.length && sinVenta.length === ultimos3.length) {
    acciones.push({
      clave: "sinventas",
      titulo: `${f.nombre}: 3 días sin ventas en el POS`,
      tipo: "farmacia",
      prioridad: "alta",
      motivo: "Confirma si la farmacia abrió y si se está cobrando fuera del POS. Toda venta se registra en el POS (inventario, caja y facturas dependen de eso).",
    });
  }

  const sinCorte = f.cajas.filter((c) => c.estado === "Abierta" && diaLocal(c.fecha) < hoy);
  for (const c of sinCorte) {
    acciones.push({ clave: `caja:${c.documentId}`, titulo: `${f.nombre}: caja del ${diaLocal(c.fecha)} sin corte`, tipo: "farmacia", prioridad: "alta", motivo: "Hacer el corte de caja en el POS (Cajas → cerrar) y anotar el efectivo contado." });
  }
  const descuadre = f.cajas.filter((c) => c.estado === "Cerrada" && diaLocal(c.fecha) >= desde && Math.abs(c.diffMXN ?? 0) >= DIFERENCIA_MXN);
  lineas.push(`Cajas: ${sinCorte.length ? `${sinCorte.length} sin corte` : "todas con corte"}${descuadre.length ? `; ${descuadre.length} cortes con diferencia de ${pesos(DIFERENCIA_MXN)} o más` : ""}`);
  if (descuadre.length) {
    acciones.push({
      clave: "descuadre",
      titulo: `${f.nombre}: ${descuadre.length} corte${descuadre.length === 1 ? "" : "s"} de caja con diferencia`,
      tipo: "control",
      prioridad: "normal",
      motivo: descuadre.map((c) => `${diaLocal(c.fecha)}: diferencia ${pesos(c.diffMXN ?? 0)}`).join("; ") + ". Revisar con quien hizo el corte.",
    });
  }

  const emitidas = f.facturas.filter((x) => x.estado === "emitida");
  const mes = hoy.slice(0, 7);
  const delMes = emitidas.filter((x) => x.fecha && diaLocal(x.fecha).slice(0, 7) === mes);
  const porCobrar = emitidas.filter((x) => x.estadoPago !== "pagada");
  const saldo = (x: FacturaF) => Math.max(0, x.total - (x.montoPagado || 0));
  const vencidas = porCobrar.filter((x) => x.vence && x.vence < hoy);
  lineas.push(
    `Facturas: ${delMes.length} emitidas este mes por ${pesos(delMes.reduce((a, x) => a + x.total, 0))}; por cobrar ${pesos(porCobrar.reduce((a, x) => a + saldo(x), 0))}${vencidas.length ? ` (${vencidas.length} vencidas por ${pesos(vencidas.reduce((a, x) => a + saldo(x), 0))})` : ""}`,
  );
  if (vencidas.length) {
    acciones.push({
      clave: "facturas",
      titulo: `${f.nombre}: cobrar ${vencidas.length} factura${vencidas.length === 1 ? "" : "s"} vencida${vencidas.length === 1 ? "" : "s"} (${pesos(vencidas.reduce((a, x) => a + saldo(x), 0))})`,
      tipo: "facturacion",
      prioridad: "alta",
      motivo: vencidas.slice(0, 10).map((x) => `${x.cliente ?? "Cliente"}: ${pesos(saldo(x))}, venció ${x.vence}`).join("; ") + ". Llamar para cobrar y registrar el pago en la factura.",
    });
  }

  const perdidas = ventasConPerdida(f.renglones ?? [], desde, hoy);
  if (perdidas.length) {
    const total = perdidas.reduce((a, x) => a + x.perdida, 0);
    lineas.push(`Ventas con pérdida 7 días: ${perdidas.length} renglones, ${pesos(total)} por debajo del costo`);
    const porCausa = (Object.keys(CAUSA) as Perdida["causa"][])
      .map((c) => ({ c, n: perdidas.filter((x) => x.causa === c) }))
      .filter((x) => x.n.length)
      .map((x) => `${CAUSA[x.c]}: ${x.n.length} (${pesos(x.n.reduce((a, y) => a + y.perdida, 0))})`)
      .join("; ");
    acciones.push({
      clave: "perdida",
      titulo: `${f.nombre}: ${perdidas.length} venta${perdidas.length === 1 ? "" : "s"} por debajo del costo (${pesos(total)})`,
      tipo: "farmacia",
      prioridad: "alta",
      motivo:
        `${porCausa}. ` +
        perdidas
          .slice(0, 8)
          .map((x) => `${diaLocal(x.fecha)} ${x.producto} ×${x.cantidad}: cobrado ${pesos2(x.subtotal)} sin IVA, costo ${pesos2(x.costo)}${x.causa === "manual" ? ` (a mano${x.operador ? ` por ${x.operador}` : ""}${x.precioLista != null ? `, lista ${pesos2(x.precioLista)}` : ""})` : x.causa === "membresia" ? " (membresía)" : ""}`)
          .join("; ") +
        ". Corregir el precio en el POS o hablar con quien cobró.",
    });
  }

  lineas.push(`Inventario: ${f.conExistencia} productos con existencia; ${f.bajoMinimo} bajo mínimo; ${f.lotesSinCaducidad} lotes sin caducidad`);
  if (f.lotesSinCaducidad) {
    acciones.push({ clave: "lotes", titulo: `${f.nombre}: capturar caducidad de ${f.lotesSinCaducidad} lotes`, tipo: "farmacia", prioridad: "normal", motivo: "Sin fecha de caducidad el sistema no puede avisar lo que vence. Capturarla en el POS (Inventario → lotes)." });
  }
  if (f.bajoMinimo) {
    acciones.push({ clave: "minimo", titulo: `${f.nombre}: ${f.bajoMinimo} productos bajo mínimo, preparar pedido`, tipo: "farmacia", prioridad: "normal", motivo: "Revisar en el POS los productos bajo mínimo y armar el pedido al proveedor." });
  }
  return { farmacia: f.nombre, documentId: f.documentId, lineas, acciones };
}

const numOnull = (x: unknown) => (x == null || x === "" ? null : Number(x));

/** Renglones de producto de las ventas no canceladas de una farmacia (una venta por documento). */
async function leerRenglonesPOS(strapi: any, desdeIso: string, farmaciaId: string): Promise<Renglon[]> {
  const filas = await strapi.db
    .query("api::venta-pos.venta-pos")
    .findMany({
      where: { fecha: { $gte: desdeIso }, pharmacies: { documentId: farmaciaId } },
      select: ["id", ...CAMPOS_VERSION, "fecha", "estado", "operador", "esMembresia"],
      populate: { venta: true },
      limit: 20000,
    })
    .catch(() => []);
  const out: Renglon[] = [];
  for (const v of unaPorDocumento<any>(filas).filas) {
    if (v.estado === "cancelada") continue;
    for (const l of Array.isArray(v.venta) ? v.venta : []) {
      if ((l.type ?? "product") !== "product") continue;
      const cantidad = Number(l.quantity) || 0;
      out.push({
        fecha: new Date(v.fecha).toISOString(),
        producto: String(l.productName ?? "").trim() || "Producto",
        cantidad,
        totalLine: l.totalLine == null ? Number(l.unitPrice ?? 0) * cantidad : Number(l.totalLine),
        tax: l.tax ?? null,
        unitCost: numOnull(l.unitCost),
        precioManual: l.precioManual === true,
        precioLista: numOnull(l.precioLista),
        esMembresia: v.esMembresia === true,
        operador: v.operador ?? null,
      });
    }
  }
  return out;
}

/** Catálogo publicado con su costo de compra (privado: solo lectura del servidor). */
export async function cargarCatalogo(strapi: any): Promise<ProductoCatalogo[]> {
  const ps = await strapi.db
    .query("api::product.product")
    .findMany({ where: { publishedAt: { $notNull: true } }, select: ["productName", "price", "priceMember", "ultimoCosto"], limit: 100000 })
    .catch(() => []);
  return ps.map((p: any) => ({ productName: String(p.productName ?? "Producto"), price: numOnull(p.price), priceMember: numOnull(p.priceMember), ultimoCosto: numOnull(p.ultimoCosto) }));
}

export async function cargarFarmacias(strapi: any, hoy: string): Promise<DatosFarmacia[]> {
  const farmacias = await strapi.db.query("api::pharmacy.pharmacy").findMany({ where: { estado: "activo" }, select: ["documentId", "nombre"], limit: 200 });
  const desde = `${sumarDias(hoy, -10)}T00:00:00.000Z`;
  const out: DatosFarmacia[] = [];
  for (const f of farmacias) {
    const porFarmacia = { pharmacy: { documentId: f.documentId } };
    const [ventas, cajas, facturas, stocks, lotes, renglones] = await Promise.all([
      // Una fila por documento (metricas-pos.ts); sin canceladas.
      leerVentasPOS(strapi, desde, { pharmacies: { documentId: f.documentId } }).then((r) => r.ventas.filter((v) => v.estado !== "cancelada")),
      leerCajasPOS(strapi, `${sumarDias(hoy, -30)}T00:00:00.000Z`, porFarmacia).then((r) => r.cajas),
      strapi.db.query("api::factura.factura").findMany({ where: { ...porFarmacia, estado: "emitida" }, select: ["estado", "estadoPago", "total", "montoPagado", "fecha", "fechaVencimiento", "cliente"], limit: 5000 }),
      strapi.db.query("api::pharmacy-stock.pharmacy-stock").findMany({ where: porFarmacia, select: ["stock", "min_stock"], limit: 20000 }),
      strapi.db.query("api::inventory-lot.inventory-lot").count({ where: { ...porFarmacia, state: "activo", currentAmount: { $gt: 0 }, expirationDate: { $null: true } } }),
      leerRenglonesPOS(strapi, desde, f.documentId),
    ]);
    out.push({
      documentId: f.documentId,
      nombre: f.nombre ?? "Farmacia",
      ventas: ventas.map((v) => ({ fecha: v.fecha, total: v.total })),
      cajas: cajas.map((c: any) => ({ documentId: c.documentId, fecha: new Date(c.fecha).toISOString(), estado: c.estado, diffMXN: c.diffMXN == null ? null : Number(c.diffMXN) })),
      facturas: facturas.map((x: any) => ({ estado: x.estado, estadoPago: x.estadoPago ?? null, total: Number(x.total ?? 0), montoPagado: Number(x.montoPagado ?? 0), fecha: x.fecha ? new Date(x.fecha).toISOString() : null, vence: x.fechaVencimiento ?? null, cliente: x.cliente ?? null })),
      bajoMinimo: stocks.filter((s: any) => s.min_stock != null && Number(s.stock ?? 0) < Number(s.min_stock)).length,
      conExistencia: stocks.filter((s: any) => Number(s.stock ?? 0) > 0).length,
      lotesSinCaducidad: Number(lotes ?? 0),
      renglones,
    });
  }
  return out;
}

/** Días hábiles 09:15: revisa cada farmacia y deja las tareas que piden acción. */
export async function ejecutarFarmacias(strapi: any, opciones: { ahora?: Date } = {}) {
  const hoy = hoyLocal(opciones.ahora ?? new Date());
  const revisiones = (await cargarFarmacias(strapi, hoy)).map((f) => revisarFarmacia(f, hoy));
  const ctx = await contextoDeAsignacion(strapi, hoy);
  let tareas = 0;
  for (const r of revisiones) {
    for (const a of r.acciones) {
      const prefijo = `farm:${r.documentId}:${a.clave}:`;
      if (await hayTareaAbierta(strapi, prefijo)) continue;
      const x = await crearTareaServidor(
        strapi,
        { titulo: a.titulo.slice(0, 200), tipo: a.tipo, origen: "deteccion", prioridad: a.prioridad, vencimiento: a.prioridad === "alta" ? hoy : sumarDias(hoy, 2), motivo: a.motivo.slice(0, 1000), opKey: `${prefijo}${hoy}` },
        ctx,
      );
      if (x.creada) tareas++;
    }
  }
  // Catálogo (una vez, no por farmacia): precios bajo el costo de compra.
  const catalogo = accionCatalogo(await cargarCatalogo(strapi));
  if (catalogo) {
    const prefijo = `farm:catalogo:${catalogo.clave}:`;
    if (!(await hayTareaAbierta(strapi, prefijo))) {
      const x = await crearTareaServidor(
        strapi,
        { titulo: catalogo.titulo.slice(0, 200), tipo: catalogo.tipo, origen: "deteccion", prioridad: catalogo.prioridad, vencimiento: hoy, motivo: catalogo.motivo.slice(0, 1000), opKey: `${prefijo}${hoy}` },
        ctx,
      );
      if (x.creada) tareas++;
    }
  }
  return { farmacias: revisiones.length, tareas, catalogo: catalogo?.titulo ?? null, revisiones: revisiones.map((r) => ({ farmacia: r.farmacia, lineas: r.lineas })) };
}
