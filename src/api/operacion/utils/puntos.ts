/**
 * Puntos físicos (dic-2026, pedido del Dr. Parra): cada punto (p. ej. los
 * doctores en Wiebe, que surten a su farmacia, o un consultorio en Star
 * Médica) tiene encargados (doctora, enfermera, coordinación, farmacia) que ven su dinero, sus pacientes, sus
 * consultas y de qué fueron, sus casos y prospectos, sus estudios y lo
 * administrativo. La meta de cada punto: más consumo de farmacia, más
 * cirugías y más consultas; por eso todo viene contra la semana anterior.
 *
 * Un punto se define en Configuración (`ajuste-operacion.puntos`, JSON que
 * solo dirección cambia): sus farmacias del POS, sus doctores, sus
 * responsables (usuarios) y las palabras con que se marca el origen de un
 * caso que llegó por ahí (`originType: node` + `originDetail`). Sin IA y
 * solo lectura: no toca dinero ni stock.
 *
 * Qué es de un punto:
 * - dinero: ventas del POS de sus farmacias (sin canceladas); si todas son de
 *   solo proveeduría (Wiebe: el mostrador es del dueño del punto), `esConsumo`
 *   avisa que no es ingreso de Lymbika sino lo que se mueve y hay que surtir;
 * - resurtido: envíos de inventario del POS (Transferir) hacia sus farmacias
 *   (cada `batchId` es un pedido) más los pedidos dictados al asistente
 *   (registro `pedido_resurtido` con el nombre del punto), para los puntos que
 *   no usan el POS, como Wiebe. En un punto de solo proveeduría
 *   (Wiebe) es lo que le importa a Lymbika, junto con consultas y prospectos
 *   quirúrgicos (dic-2026, Dr. Parra);
 * - consultas: las del consultorio con su farmacia o de sus doctores;
 * - casos: los ligados a esas consultas o con origen en el punto;
 * - estudios: los de esos casos.
 */

import { cargarConsultas } from "./consultas-agendadas";
import { diaLocal, sumarDias } from "../../case/utils/fechas";
import type { CasoOp, EstudioOp } from "./snapshot";

export type Punto = {
  clave: string;
  nombre: string;
  /** documentId de `pharmacy`. */
  farmacias: string[];
  /** documentId de `doctor`. */
  doctores: string[];
  /** id de usuario de quien lo lleva: ve su dinero. */
  responsables: number[];
  /** Palabras del origen del caso (`originDetail`) que lo marcan como de este punto. */
  origen: string[];
};

const CLAVE = /^[a-z0-9-]{2,40}$/;
const texto = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const lista = (x: unknown, max: number) => (Array.isArray(x) ? [...new Set(x.map((v) => texto(v, 80)).filter(Boolean))].slice(0, max) : []);
export const claveDe = (nombre: string) =>
  nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Lo guardado en el JSON, limpio. Lo que no tenga nombre o clave válida se descarta. */
export function leerPuntos(guardados: unknown): Punto[] {
  const out: Punto[] = [];
  for (const g of Array.isArray(guardados) ? guardados : []) {
    const nombre = texto(g?.nombre, 80);
    const clave = typeof g?.clave === "string" && CLAVE.test(g.clave) ? g.clave : claveDe(nombre);
    if (!nombre || !CLAVE.test(clave) || out.some((p) => p.clave === clave)) continue;
    out.push({
      clave,
      nombre,
      farmacias: lista(g.farmacias, 10),
      doctores: lista(g.doctores, 30),
      responsables: (Array.isArray(g.responsables) ? g.responsables : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 10),
      origen: lista(g.origen, 10).map((x) => x.toLowerCase()),
    });
  }
  return out;
}

export const puntosDe = (puntos: Punto[], userId: number) => puntos.filter((p) => p.responsables.includes(userId));

// ── Resumen de un punto ─────────────────────────────────────────────────

export type VentaPunto = { fecha: string; total: number; farmacia: string };
export type CajaPunto = { fecha: string; estado: string; farmacia: string };
/** Una línea de un envío de inventario hacia una farmacia; `pedido` = batchId del envío. */
export type EnvioPunto = { fecha: string; farmacia: string; pedido: string; piezas: number };
/** Pedido dictado al asistente (registro `pedido_resurtido`): `punto` es el texto que dijo quien lo registró. */
export type PedidoDictado = { fecha: string; punto: string; piezas: number; monto: number };

const GENERICAS = new Set(["farmacia", "consultorio", "clinica", "punto", "healthcare", "lymbika", "medico", "medica"]);
const normalPunto = (s: string) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
/** ¿El texto dictado («Wiebe», «farmacia de Wiebe») nombra a este punto? Por su nombre o su palabra distintiva. */
export function esDelPunto(dicho: string, p: Pick<Punto, "nombre" | "clave">) {
  const a = normalPunto(dicho);
  const b = normalPunto(p.nombre);
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  return b.split(" ").some((w) => w.length >= 4 && !GENERICAS.has(w) && a.split(" ").includes(w));
}
export type ConsultaPunto = {
  fecha: string;
  farmacia: string | null;
  doctor: string | null;
  doctorNombre: string | null;
  tipo: string | null;
  conReceta: boolean;
  pedidoEstado: string | null;
  caso: string | null;
};
export type CasoOrigen = { documentId: string; originDetail: string | null };
export type DatosPuntos = {
  ventas: VentaPunto[];
  /** documentId de las farmacias con `soloProveeduria`. */
  proveeduria?: string[];
  envios?: EnvioPunto[];
  dictados?: PedidoDictado[];
  cajas: CajaPunto[];
  consultas: ConsultaPunto[];
  origenes: CasoOrigen[];
  casos: CasoOp[];
  estudios: EstudioOp[];
};

type Par = { semana: number; anterior: number };
const ABIERTOS_DECISION = ["in_assessment", "in_decision"];
const PROGRAMADA = ["scheduled", "in_surgery"];
const habil = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0;

export function resumenPunto(p: Punto, d: DatosPuntos, hoy: string) {
  const desde = sumarDias(hoy, -6);
  const desdeAnt = sumarDias(hoy, -13);
  const enSemana = (f: string) => diaLocal(f) >= desde;
  const enAnterior = (f: string) => diaLocal(f) >= desdeAnt && diaLocal(f) < desde;
  const par = <T,>(xs: T[], fecha: (x: T) => string): Par => ({ semana: xs.filter((x) => enSemana(fecha(x))).length, anterior: xs.filter((x) => enAnterior(fecha(x))).length });

  // Dinero (POS de sus farmacias).
  const ventas = d.ventas.filter((v) => p.farmacias.includes(v.farmacia));
  const monto = (xs: VentaPunto[]) => Math.round(xs.reduce((a, v) => a + v.total, 0));
  const vSem = ventas.filter((v) => enSemana(v.fecha));
  const vAnt = ventas.filter((v) => enAnterior(v.fecha));
  const conVenta = new Set(ventas.map((v) => diaLocal(v.fecha)));
  const diasSinVenta: string[] = [];
  if (p.farmacias.length) for (let x = desde; x < hoy; x = sumarDias(x, 1)) if (habil(x) && !conVenta.has(x)) diasSinVenta.push(x);

  // Resurtido (envíos del POS hacia sus farmacias; un envío = un pedido).
  const envios = (d.envios ?? []).filter((x) => p.farmacias.includes(x.farmacia));
  const pedidos = (xs: EnvioPunto[]) => new Set(xs.map((x) => x.pedido)).size;
  const piezas = (xs: EnvioPunto[]) => xs.reduce((a, x) => a + x.piezas, 0);
  const eSem = envios.filter((x) => enSemana(x.fecha));
  const eAnt = envios.filter((x) => enAnterior(x.fecha));
  const dictados = (d.dictados ?? []).filter((x) => esDelPunto(x.punto, p));
  const dSem = dictados.filter((x) => enSemana(x.fecha));
  const dAnt = dictados.filter((x) => enAnterior(x.fecha));
  const sumaD = (xs: PedidoDictado[], k: "piezas" | "monto") => xs.reduce((a, x) => a + x[k], 0);

  // Consultas (por farmacia del punto o por sus doctores).
  const consultas = d.consultas.filter((c) => (c.farmacia && p.farmacias.includes(c.farmacia)) || (c.doctor && p.doctores.includes(c.doctor)));
  const cSem = consultas.filter((c) => enSemana(c.fecha));
  const contar = (xs: string[]) => Object.fromEntries([...xs.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]));
  const conReceta = cSem.filter((c) => c.conReceta);
  const surtidas = conReceta.filter((c) => c.pedidoEstado === "surtido");

  // Casos y prospectos: ligados a sus consultas o con origen en el punto.
  const ligados = new Set(consultas.map((c) => c.caso).filter(Boolean) as string[]);
  const porOrigen = new Set(d.origenes.filter((o) => o.originDetail && p.origen.some((w) => o.originDetail!.toLowerCase().includes(w))).map((o) => o.documentId));
  const casos = d.casos.filter((c) => ligados.has(c.documentId) || porOrigen.has(c.documentId));
  const abiertos = casos.filter((c) => c.abierto);
  const hechas = casos.filter((c) => c.surgeryDate && c.surgeryDate < hoy && c.surgeryDate >= desde && c.estado !== "closed_lost");
  const hechasAnt = casos.filter((c) => c.surgeryDate && c.surgeryDate >= desdeAnt && c.surgeryDate < desde && c.estado !== "closed_lost");
  const ids = new Set(casos.map((c) => c.documentId));
  const estudios = d.estudios.filter((e) => e.casoDocumentId && ids.has(e.casoDocumentId));

  // Administrativo.
  const cajas = d.cajas.filter((c) => p.farmacias.includes(c.farmacia));

  return {
    clave: p.clave,
    punto: p.nombre,
    dinero: p.farmacias.length
      ? { semana: monto(vSem), anterior: monto(vAnt), ventas: { semana: vSem.length, anterior: vAnt.length }, ticketPromedio: vSem.length ? Math.round(monto(vSem) / vSem.length) : 0, esConsumo: p.farmacias.every((f) => (d.proveeduria ?? []).includes(f)) }
      : null,
    resurtido:
      p.farmacias.length || dictados.length
        ? {
            pedidos: { semana: pedidos(eSem) + dSem.length, anterior: pedidos(eAnt) + dAnt.length },
            piezas: { semana: piezas(eSem) + sumaD(dSem, "piezas"), anterior: piezas(eAnt) + sumaD(dAnt, "piezas") },
            // Solo de los dictados: el POS no da el valor de un envío.
            montoDictado: { semana: Math.round(sumaD(dSem, "monto")), anterior: Math.round(sumaD(dAnt, "monto")) },
            ultimoPedido: [...envios, ...dictados].map((x) => x.fecha).sort().at(-1) ?? null,
          }
        : null,
    consultas: { ...par(consultas, (c) => c.fecha), porTipo: contar(cSem.map((c) => c.tipo ?? "Sin tipo de consulta")), porDoctor: contar(cSem.map((c) => c.doctorNombre ?? "Sin doctor")) },
    consumoFarmacia: { consultasConReceta: conReceta.length, surtidasEnFarmacia: surtidas.length, porcentajeSurtido: conReceta.length ? Math.round((surtidas.length / conReceta.length) * 100) : null },
    casos: {
      nuevos: par(casos, (c) => c.createdAt),
      abiertos: abiertos.length,
      enValoracionODecision: abiertos.filter((c) => ABIERTOS_DECISION.includes(c.estado)).length,
      sinSiguienteAccion: abiertos.filter((c) => !c.nextAction).length,
      cirugiasProgramadas: abiertos.filter((c) => PROGRAMADA.includes(c.estado) || (c.surgeryDate && c.surgeryDate >= hoy)).length,
      cirugiasHechas: { semana: hechas.length, anterior: hechasAnt.length },
    },
    estudios: {
      pedidos: par(estudios.filter((e) => e.createdAt), (e) => e.createdAt!),
      pendientes: estudios.filter((e) => e.estado === "solicitado" || e.estado === "agendado").length,
      conResultado: estudios.filter((e) => e.estado === "resultado_recibido").length,
    },
    administrativo: { diasSinVenta, cajasSinCorte: cajas.filter((c) => c.estado === "Abierta" && diaLocal(c.fecha) < hoy).length, consultasSinCobro: cSem.filter((c) => !c.tipo).length },
  };
}

export type ResumenPunto = ReturnType<typeof resumenPunto>;

/** Lee lo de todos los puntos pedidos de una vez (14 días, para comparar con la semana anterior). */
export async function cargarDatosPuntos(strapi: any, hoy: string, base: { casos: CasoOp[]; estudios: EstudioOp[] }): Promise<DatosPuntos> {
  const desde = `${sumarDias(hoy, -14)}T00:00:00.000Z`;
  const iso = (v: any) => new Date(v).toISOString();
  const [ventas, cajas, consultas, origenes, proveeduria, envios, dictados] = await Promise.all([
    strapi.db.query("api::venta-pos.venta-pos").findMany({ where: { fecha: { $gte: desde }, estado: { $ne: "cancelada" } }, select: ["fecha", "total"], populate: { pharmacies: { select: ["documentId"] } }, limit: 50000 }),
    strapi.db.query("api::caja-pos.caja-pos").findMany({ where: { fecha: { $gte: `${sumarDias(hoy, -30)}T00:00:00.000Z` } }, select: ["fecha", "estado"], populate: { pharmacy: { select: ["documentId"] } }, limit: 2000 }),
    // Hojas del Consultorio + citas agendadas sin hoja (consultas-agendadas.ts).
    cargarConsultas(strapi, desde, `${sumarDias(hoy, 1)}T06:00:00.000Z`, { farmacia: true, detalle: true }),
    strapi.db.query("api::case.case").findMany({ where: { originType: "node" }, select: ["documentId", "originDetail"], limit: 10000 }).catch(() => []),
    strapi.db.query("api::pharmacy.pharmacy").findMany({ where: { soloProveeduria: true }, select: ["documentId"], limit: 200 }).catch(() => []),
    strapi.db.query("api::stock-transfer.stock-transfer").findMany({ where: { transferred_at: { $gte: desde } }, select: ["transferred_at", "quantity", "batchId", "id"], populate: { to_pharmacy: { select: ["documentId"] } }, limit: 20000 }).catch(() => []),
    strapi.db.query("api::actividad.actividad").findMany({ where: { tipoRegistro: "pedido_resurtido", fecha: { $gte: desde } }, select: ["fecha", "datos", "cantidad"], limit: 2000 }).catch(() => []),
  ]);
  return {
    ventas: ventas.map((v: any) => ({ fecha: iso(v.fecha), total: Number(v.total ?? 0), farmacia: v.pharmacies?.[0]?.documentId ?? "" })),
    cajas: cajas.map((c: any) => ({ fecha: iso(c.fecha), estado: c.estado, farmacia: c.pharmacy?.documentId ?? "" })),
    // Las primeras de `unidas` son las hojas, en el mismo orden; las demás, citas agendadas.
    consultas: consultas.unidas.map((u, i) => {
      const c: any = consultas.hojas[i];
      return c
        ? {
            fecha: u.fecha,
            farmacia: c.farmacia?.documentId ?? null,
            doctor: u.doctor,
            doctorNombre: u.doctorNombre,
            tipo: c.cobroConsulta?.medical_service?.name ?? c.cobroConsulta?.package_label ?? null,
            conReceta: Array.isArray(c.receta) && c.receta.length > 0,
            pedidoEstado: c.pedidoEstado ?? null,
            caso: u.caso,
          }
        : { fecha: u.fecha, farmacia: null, doctor: u.doctor, doctorNombre: u.doctorNombre, tipo: "Cita agendada", conReceta: false, pedidoEstado: null, caso: u.caso };
    }),
    origenes: origenes.map((o: any) => ({ documentId: o.documentId, originDetail: o.originDetail ?? null })),
    proveeduria: proveeduria.map((f: any) => f.documentId),
    // Transferencias viejas sin batchId: cada línea cuenta como su propio envío.
    dictados: dictados.map((a: any) => ({
      fecha: iso(a.fecha),
      punto: String(a.datos?.punto ?? ""),
      piezas: Number(String(a.datos?.piezas ?? "").replace(/[^\d.]/g, "")) || 0,
      monto: Number(String(a.datos?.monto ?? "").replace(/[^\d.]/g, "")) || 0,
    })),
    envios: envios.filter((x: any) => x.to_pharmacy?.documentId).map((x: any) => ({ fecha: iso(x.transferred_at), farmacia: x.to_pharmacy.documentId, pedido: x.batchId || `linea-${x.id}`, piezas: Number(x.quantity ?? 0) })),
    casos: base.casos,
    estudios: base.estudios,
  };
}

// ── Configurar un punto por nombre (lo usa el asistente) ────────────────

export type PedidoPunto = { nombre: string; farmacias?: string[]; doctores?: string[]; responsables?: string[]; origen?: string[] };
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Resuelve nombres a registros (contiene, sin acentos). Un nombre que no
 * coincide con exactamente un registro no se adivina: va en `noEncontrados`
 * (cero o varios) y el punto no se guarda hasta que se aclare.
 */
export function resolverNombres<T>(nombres: string[], registros: T[], nombreDe: (r: T) => string): { ok: T[]; noEncontrados: string[] } {
  const ok: T[] = [];
  const noEncontrados: string[] = [];
  for (const n of nombres) {
    const q = norm(n);
    const hits = registros.filter((r) => norm(nombreDe(r)).includes(q));
    const exacto = hits.filter((r) => norm(nombreDe(r)) === q);
    const uno = exacto.length === 1 ? exacto[0] : hits.length === 1 ? hits[0] : null;
    if (uno) ok.push(uno);
    else noEncontrados.push(`${n} (${hits.length ? `${hits.length} coinciden` : "no existe"})`);
  }
  return { ok, noEncontrados };
}
