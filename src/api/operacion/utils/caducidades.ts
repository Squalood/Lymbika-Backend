/**
 * Medicamentos por caducar (dic-2026, pedido del Dr. Parra para farmacia):
 * lotes activos con existencia que ya caducaron o caducan en 90 días, por
 * farmacia. Lunes y jueves a las 09:00 deja UNA tarea de tipo `farmacia` por
 * farmacia (va a quien lleva farmacia por su área) con la lista ordenada por
 * fecha y qué hacer: retirar lo vencido, mover o promover lo que está cerca.
 * Mientras esa tarea siga abierta no se crea otra. Sin IA; solo lectura de
 * `inventory-lot` (no toca stock: retirar se hace en el POS).
 */

import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { contextoDeAsignacion, crearTareaServidor, hayTareaAbierta } from "./tareas";

export type LoteCaduca = { farmacia: string; farmaciaId: string; producto: string; lote: string | null; caduca: string; cantidad: number };
export type Tramo = "vencido" | "30" | "60" | "90";

export const tramoDe = (caduca: string, hoy: string): Tramo | null =>
  caduca < hoy ? "vencido" : caduca <= sumarDias(hoy, 30) ? "30" : caduca <= sumarDias(hoy, 60) ? "60" : caduca <= sumarDias(hoy, 90) ? "90" : null;

const QUE_HACER: Record<Tramo, string> = {
  vencido: "retirar del anaquel y registrar la merma en el POS",
  "30": "promover o mover a otra farmacia que lo venda",
  "60": "revisar si se vende a tiempo; si no, mover",
  "90": "vigilar",
};

/** Por farmacia: conteo por tramo y las líneas de la tarea (vencidos y lo más cercano primero). */
export function porFarmacia(lotes: LoteCaduca[], hoy: string) {
  const grupos = new Map<string, { farmacia: string; farmaciaId: string; lotes: Array<LoteCaduca & { tramo: Tramo }> }>();
  for (const l of lotes) {
    const tramo = tramoDe(l.caduca, hoy);
    if (!tramo || l.cantidad <= 0) continue;
    const g = grupos.get(l.farmaciaId) ?? { farmacia: l.farmacia, farmaciaId: l.farmaciaId, lotes: [] };
    g.lotes.push({ ...l, tramo });
    grupos.set(l.farmaciaId, g);
  }
  return [...grupos.values()].map((g) => {
    g.lotes.sort((a, b) => a.caduca.localeCompare(b.caduca));
    const cuenta = (t: Tramo) => g.lotes.filter((l) => l.tramo === t).length;
    return {
      ...g,
      vencidos: cuenta("vencido"),
      en30: cuenta("30"),
      en60: cuenta("60"),
      en90: cuenta("90"),
      lineas: g.lotes.map((l) => `${l.caduca} · ${l.producto}${l.lote ? ` (lote ${l.lote})` : ""} · ${l.cantidad} pzas · ${QUE_HACER[l.tramo]}`),
    };
  });
}

/** Una línea para el tablero. */
export function lineaTablero(grupos: ReturnType<typeof porFarmacia>) {
  if (!grupos.length) return "Caducidades: nada vence en 90 días";
  const s = (k: "vencidos" | "en30" | "en90") => grupos.reduce((a, g) => a + g[k], 0);
  return `Caducidades: ${s("vencidos")} lotes vencidos con existencia, ${s("en30")} caducan en 30 días, ${grupos.reduce((a, g) => a + g.en60 + g.en90, 0)} en 31–90 días`;
}

export async function cargarLotesPorCaducar(strapi: any, hoy: string): Promise<LoteCaduca[]> {
  const filas = await strapi.db.query("api::inventory-lot.inventory-lot").findMany({
    where: { state: "activo", currentAmount: { $gt: 0 }, expirationDate: { $notNull: true, $lte: sumarDias(hoy, 90) } },
    select: ["lotNumber", "expirationDate", "currentAmount"],
    populate: { product: { select: ["name"] }, pharmacy: { select: ["documentId", "nombre"] } },
    limit: 5000,
  });
  return filas
    .filter((l: any) => l.pharmacy?.documentId)
    .map((l: any) => ({
      farmacia: l.pharmacy.nombre ?? "Farmacia",
      farmaciaId: l.pharmacy.documentId,
      producto: l.product?.name ?? "Producto",
      lote: l.lotNumber ?? null,
      caduca: String(l.expirationDate).slice(0, 10),
      cantidad: Number(l.currentAmount ?? 0),
    }));
}

export async function ejecutarCaducidades(strapi: any, opciones: { ahora?: Date } = {}) {
  const hoy = hoyLocal(opciones.ahora ?? new Date());
  const grupos = porFarmacia(await cargarLotesPorCaducar(strapi, hoy), hoy);
  const ctx = await contextoDeAsignacion(strapi, hoy);
  let creadas = 0;
  for (const g of grupos) {
    if (!g.vencidos && !g.en30) continue; // 60–90 días solo se ven en el tablero
    const prefijo = `caduca:${g.farmaciaId}:`;
    if (await hayTareaAbierta(strapi, prefijo)) continue;
    const partes = [g.vencidos ? `${g.vencidos} vencidos` : "", g.en30 ? `${g.en30} caducan en 30 días` : ""].filter(Boolean).join(" y ");
    const r = await crearTareaServidor(
      strapi,
      {
        titulo: `${g.farmacia}: medicamentos por caducar (${partes})`.slice(0, 200),
        tipo: "farmacia",
        origen: "deteccion",
        prioridad: g.vencidos ? "alta" : "normal",
        vencimiento: sumarDias(hoy, g.vencidos ? 1 : 3),
        motivo: g.lineas.slice(0, 25).join("\n").slice(0, 1000),
        opKey: `${prefijo}${hoy}`,
      },
      ctx,
    );
    if (r.creada) creadas++;
  }
  return { farmacias: grupos.length, tareas: creadas, linea: lineaTablero(grupos) };
}
