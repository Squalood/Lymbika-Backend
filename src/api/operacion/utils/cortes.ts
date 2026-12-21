/**
 * Cortes de caja del POS para dirección (21-dic-2026, Dr. Parra: «que me dé
 * cortes a la Dra. Calleros y al Dr. Parra de los POS»). Solo lectura de
 * `caja-pos`: cada caja con quién la abrió y la cerró, qué esperaba el
 * sistema, qué se contó y la diferencia por forma de pago. Lo ven dirección y
 * dirección médica (es dinero); nunca se escribe nada en el POS.
 */
import { diaLocal, sumarDias } from "../../case/utils/fechas";

/** Diferencia que ya se señala (la misma de la revisión de farmacias). */
export const DIFERENCIA_AVISO = 50;

export type CajaFila = {
  farmacia: string;
  fecha: string;
  estado: string;
  operador: string | null;
  cerro: string | null;
  cerradaEn: string | null;
  fondo: number | null;
  efectivo: { esperado: number | null; contado: number | null; diferencia: number | null };
  usd: { esperado: number | null; contado: number | null; diferencia: number | null };
  tarjeta: { esperado: number | null; contado: number | null; diferencia: number | null };
  transferencia: { esperado: number | null; contado: number | null; diferencia: number | null };
};

const n = (v: unknown) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const suma = (xs: Array<number | null>) => Math.round(xs.reduce<number>((a, x) => a + (x ?? 0), 0) * 100) / 100;

export function aFila(c: any): CajaFila {
  return {
    farmacia: c.pharmacy?.nombre ?? "Sin farmacia",
    fecha: new Date(c.fecha).toISOString(),
    estado: String(c.estado ?? ""),
    operador: c.operador ?? null,
    cerro: c.closedBy ?? null,
    cerradaEn: c.closedAt ? new Date(c.closedAt).toISOString() : null,
    fondo: n(c.fondoInicial),
    efectivo: { esperado: n(c.expectedMXN), contado: n(c.finalCashMXN), diferencia: n(c.diffMXN) },
    usd: { esperado: n(c.expectedUSD), contado: n(c.finalCashUSD), diferencia: n(c.diffUSD) },
    tarjeta: { esperado: n(c.expectedCard), contado: n(c.finalCard), diferencia: n(c.diffCard) },
    transferencia: { esperado: n(c.expectedTransfe), contado: n(c.finalTransfe), diferencia: n(c.diffTransfe) },
  };
}

/** Por farmacia: cajas del periodo, totales de lo cerrado y lo que pide atención. */
export function resumenCortes(cajas: CajaFila[], hoy: string, desde: string) {
  const del = (iso: string) => diaLocal(new Date(iso));
  const enRango = cajas.filter((c) => del(c.fecha) >= desde && del(c.fecha) <= hoy);
  const farmacias = [...new Set(enRango.map((c) => c.farmacia))].sort();
  const porFarmacia = farmacias.map((farmacia) => {
    const suyas = enRango.filter((c) => c.farmacia === farmacia).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const cerradas = suyas.filter((c) => c.estado === "Cerrada");
    const sinCorte = suyas.filter((c) => c.estado !== "Cerrada" && del(c.fecha) < hoy);
    const conDiferencia = cerradas.filter((c) => Math.abs(c.efectivo.diferencia ?? 0) >= DIFERENCIA_AVISO || Math.abs(c.tarjeta.diferencia ?? 0) >= DIFERENCIA_AVISO || Math.abs(c.transferencia.diferencia ?? 0) >= DIFERENCIA_AVISO);
    return {
      farmacia,
      cajas: suyas.map((c) => ({ ...c, dia: del(c.fecha), abiertaAun: c.estado !== "Cerrada" })),
      totales: {
        cortes: cerradas.length,
        efectivoContado: suma(cerradas.map((c) => c.efectivo.contado)),
        tarjeta: suma(cerradas.map((c) => c.tarjeta.contado ?? c.tarjeta.esperado)),
        transferencia: suma(cerradas.map((c) => c.transferencia.contado ?? c.transferencia.esperado)),
        usdContado: suma(cerradas.map((c) => c.usd.contado)),
        diferenciaEfectivo: suma(cerradas.map((c) => c.efectivo.diferencia)),
      },
      atencion: [
        ...sinCorte.map((c) => `Caja del ${del(c.fecha)} sin corte${c.operador ? ` (abrió ${c.operador})` : ""}`),
        ...conDiferencia.map((c) => `Corte del ${del(c.fecha)} con diferencia${c.efectivo.diferencia ? ` de $${c.efectivo.diferencia} en efectivo` : ""}${c.cerro ? ` (cerró ${c.cerro})` : ""}`),
      ],
    };
  });
  return { desde, hasta: hoy, farmacias: porFarmacia, nota: "Del POS, solo lectura. Diferencia = contado − esperado (negativo = faltó)." };
}

/** Lee las cajas de `dias` días (1 = hoy) y, si se pide, de una farmacia por nombre. */
export async function cargarCortes(strapi: any, hoy: string, dias: number, farmacia?: string | null, soloFarmacias?: string[] | null) {
  const desde = sumarDias(hoy, -(Math.max(1, Math.min(31, dias)) - 1));
  const filas = await strapi.db.query("api::caja-pos.caja-pos").findMany({
    // Encargados de un punto: solo las farmacias de su punto (documentId).
    where: { fecha: { $gte: `${sumarDias(desde, -1)}T00:00:00.000Z` }, ...(soloFarmacias ? { pharmacy: { documentId: { $in: soloFarmacias.length ? soloFarmacias : ["-"] } } } : {}) },
    populate: { pharmacy: { select: ["nombre"] } },
    orderBy: [{ fecha: "desc" }],
    limit: 2000,
  });
  const quiero = farmacia ? farmacia.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() : null;
  const cajas = filas.map(aFila).filter((c: CajaFila) => !quiero || c.farmacia.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().includes(quiero));
  return resumenCortes(cajas, hoy, desde);
}
