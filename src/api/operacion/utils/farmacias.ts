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
 */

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
};

export type Accion = { clave: string; titulo: string; tipo: NuevaTarea["tipo"]; motivo: string; prioridad: "normal" | "alta" };
export type Revision = { farmacia: string; documentId: string; lineas: string[]; acciones: Accion[] };

const DIFERENCIA_MXN = 50;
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

  lineas.push(`Inventario: ${f.conExistencia} productos con existencia; ${f.bajoMinimo} bajo mínimo; ${f.lotesSinCaducidad} lotes sin caducidad`);
  if (f.lotesSinCaducidad) {
    acciones.push({ clave: "lotes", titulo: `${f.nombre}: capturar caducidad de ${f.lotesSinCaducidad} lotes`, tipo: "farmacia", prioridad: "normal", motivo: "Sin fecha de caducidad el sistema no puede avisar lo que vence. Capturarla en el POS (Inventario → lotes)." });
  }
  if (f.bajoMinimo) {
    acciones.push({ clave: "minimo", titulo: `${f.nombre}: ${f.bajoMinimo} productos bajo mínimo, preparar pedido`, tipo: "farmacia", prioridad: "normal", motivo: "Revisar en el POS los productos bajo mínimo y armar el pedido al proveedor." });
  }
  return { farmacia: f.nombre, documentId: f.documentId, lineas, acciones };
}

export async function cargarFarmacias(strapi: any, hoy: string): Promise<DatosFarmacia[]> {
  const farmacias = await strapi.db.query("api::pharmacy.pharmacy").findMany({ where: { estado: "activo" }, select: ["documentId", "nombre"], limit: 200 });
  const desde = `${sumarDias(hoy, -10)}T00:00:00.000Z`;
  const out: DatosFarmacia[] = [];
  for (const f of farmacias) {
    const porFarmacia = { pharmacy: { documentId: f.documentId } };
    const [ventas, cajas, facturas, stocks, lotes] = await Promise.all([
      strapi.db.query("api::venta-pos.venta-pos").findMany({ where: { pharmacies: { documentId: f.documentId }, fecha: { $gte: desde } }, select: ["fecha", "total"], limit: 20000 }),
      strapi.db.query("api::caja-pos.caja-pos").findMany({ where: { ...porFarmacia, fecha: { $gte: `${sumarDias(hoy, -30)}T00:00:00.000Z` } }, select: ["documentId", "fecha", "estado", "diffMXN"], limit: 500 }),
      strapi.db.query("api::factura.factura").findMany({ where: { ...porFarmacia, estado: "emitida" }, select: ["estado", "estadoPago", "total", "montoPagado", "fecha", "fechaVencimiento", "cliente"], limit: 5000 }),
      strapi.db.query("api::pharmacy-stock.pharmacy-stock").findMany({ where: porFarmacia, select: ["stock", "min_stock"], limit: 20000 }),
      strapi.db.query("api::inventory-lot.inventory-lot").count({ where: { ...porFarmacia, state: "activo", currentAmount: { $gt: 0 }, expirationDate: { $null: true } } }),
    ]);
    out.push({
      documentId: f.documentId,
      nombre: f.nombre ?? "Farmacia",
      ventas: ventas.map((v: any) => ({ fecha: new Date(v.fecha).toISOString(), total: Number(v.total ?? 0) })),
      cajas: cajas.map((c: any) => ({ documentId: c.documentId, fecha: new Date(c.fecha).toISOString(), estado: c.estado, diffMXN: c.diffMXN == null ? null : Number(c.diffMXN) })),
      facturas: facturas.map((x: any) => ({ estado: x.estado, estadoPago: x.estadoPago ?? null, total: Number(x.total ?? 0), montoPagado: Number(x.montoPagado ?? 0), fecha: x.fecha ? new Date(x.fecha).toISOString() : null, vence: x.fechaVencimiento ?? null, cliente: x.cliente ?? null })),
      bajoMinimo: stocks.filter((s: any) => s.min_stock != null && Number(s.stock ?? 0) < Number(s.min_stock)).length,
      conExistencia: stocks.filter((s: any) => Number(s.stock ?? 0) > 0).length,
      lotesSinCaducidad: Number(lotes ?? 0),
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
  return { farmacias: revisiones.length, tareas, revisiones: revisiones.map((r) => ({ farmacia: r.farmacia, lineas: r.lineas })) };
}
