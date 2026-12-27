/**
 * Panorama para dirección (dic-2026, pedido del Dr. Parra: «quiero ver cuántas
 * ventas tuvo el punto, pacientes, qué hizo el personal, lo que no se ha
 * cumplido y qué es, que sea más ágil»). Una sola lectura, sin IA, que junta lo
 * que antes pedía varias herramientas seguidas (estado_equipo, mis_pendientes,
 * resumen): así el asistente contesta en un paso y él agrega el consejo.
 *
 * - Ventas por farmacia: hoy, ayer y 7 días (número y monto), días hábiles sin
 *   venta y cajas sin corte. Solo lectura del POS: no toca dinero ni stock.
 *   Farmacias con `soloProveeduria` (dic-2026, Wiebe: la venta de mostrador es
 *   del dueño del punto y a Lymbika solo le toca lo que le surte): su venta sale
 *   como consumo, aparte, y no entra al total de Lymbika.
 * - Personal de caja: por `operador` de ventas y cajas. Mucha gente de farmacia
 *   no tiene perfil de jornada (no entra a «equipo») y solo así aparece.
 * - Pacientes: consultas del consultorio, casos nuevos y abiertos, casos sin
 *   siguiente acción y registros del día (llamadas, cotizaciones…). Solo
 *   números: ni nombres ni datos clínicos.
 * - Equipo: la fila de estado-equipo por persona, más quién tiene cuenta del
 *   equipo pero no perfil de jornada (para que nadie desaparezca en silencio).
 * - No cumplido: vencidas con qué son (motivo o criterio), de quién, cuántos
 *   días y si tienen fecha de compromiso; las confidenciales sin texto.
 */

import { cargarConsultas } from "./consultas-agendadas";
import { CAMPOS_USUARIO, nombreDeUsuario } from "../../case/utils/alcance";
import { diaLocal, sumarDias } from "../../case/utils/fechas";
import type { Miembro } from "./equipo";
import { estadoEquipo, type FilaEquipo } from "./estado-equipo";
import type { Lista } from "./pm-grupo";
import type { Snapshot } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";
import { diasAtraso } from "./vencidos";
import { esAutomatica } from "./atrasadas";
import { ACUERDOS_INICIALES, cuotaDeLinea, liquidar, normalizarAcuerdos, type Acuerdos } from "./acuerdos";
import { aCajaMetrica, deQueFue, leerCajasPOS, leerDevolucionesPOS, leerLineasPOS, leerVentasPOS, metricaVentas, utilidadDe, type VentaConLineas } from "./metricas-pos";

export type VentaP = { fecha: string; total: number; operador: string | null; farmacia: string };
export type CajaP = { fecha: string; estado: string; operador: string | null; cerro: string | null; farmacia: string };
export type ConsultaP = { fecha: string; doctor: string | null };
export type DetalleTarea = { motivo: string | null; criterio: string | null };
export type EntradaPanorama = {
  hoy: string;
  farmacias: string[];
  /** Nombres de las farmacias con `soloProveeduria`: su venta es consumo, no venta de Lymbika. */
  proveeduria?: string[];
  ventas: VentaP[];
  cajas: CajaP[];
  consultas: ConsultaP[];
  snapshot: Snapshot;
  equipo: Miembro[];
  sinPerfil: string[];
  listas: Map<number, Lista | null>;
  detalles: Map<string, DetalleTarea>;
  /** Ventas con sus líneas (utilidad y «¿de qué fue?»). Sin ellas, esos datos no salen. */
  lineas?: VentaConLineas[];
  /** Fechas de pedidos dictados (`pedido_resurtido`) por farmacia de solo proveeduría. */
  pedidos?: Map<string, string[]>;
  /** Acuerdos con los médicos que Lymbika administra (cuota por consulta/procedimiento). */
  acuerdos?: Acuerdos;
  /** Estudios pedidos (últimos días): tipo, laboratorio y si ya tienen resultado. */
  estudios?: Array<{ fecha: string; tipo: string; laboratorio: string | null; conResultado: boolean }>;
};

type Suma = { ventas: number; monto: number };
const MAX_NO_CUMPLIDO = 15;
const abierta = (estado: string) => (ESTADOS_ABIERTOS as readonly string[]).includes(estado);
const sumar = (xs: Array<{ total: number }>): Suma => ({ ventas: xs.length, monto: Math.round(xs.reduce((a, v) => a + v.total, 0)) });
const habil = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0;
const nombreCaja = (s: string | null) => (s ?? "").trim().replace(/\s+/g, " ") || "Sin nombre en el POS";

export function armarPanorama(e: EntradaPanorama) {
  const { hoy, snapshot: s } = e;
  const acuerdos = e.acuerdos ?? ACUERDOS_INICIALES;
  const cuota = (l: Parameters<typeof cuotaDeLinea>[1]) => cuotaDeLinea(acuerdos, l);
  const inicioMes = `${hoy.slice(0, 8)}01`;
  const ayer = sumarDias(hoy, -1);
  const desde7 = sumarDias(hoy, -6);
  const del = (fecha: string) => diaLocal(fecha);

  // ── Ventas por farmacia ───────────────────────────────────────────────
  const proveeduria = new Set(e.proveeduria ?? []);
  const farmacias = e.farmacias.map((nombre) => {
    const suyas = e.ventas.filter((v) => v.farmacia === nombre);
    const semana = suyas.filter((v) => del(v.fecha) >= desde7);
    const conVenta = new Set(suyas.map((v) => del(v.fecha)));
    const sinVenta: string[] = [];
    for (let d = desde7; d < hoy; d = sumarDias(d, 1)) if (habil(d) && !conVenta.has(d)) sinVenta.push(d);
    const cajas = e.cajas.filter((c) => c.farmacia === nombre);
    const s7 = sumar(semana);
    // Días hábiles SEGUIDOS sin venta hasta ayer (0 si vendió hoy). La lista de
    // arriba son días sueltos de la semana: «1 día sin venta» salía aunque
    // hubiera vendido hoy (22-dic-2026, Consultorio 631).
    let racha = 0;
    if (!conVenta.has(hoy)) for (let d = sumarDias(hoy, -1); d >= desde7 && !conVenta.has(d); d = sumarDias(d, -1)) if (habil(d)) racha++;
    // Solo proveeduría (Wiebe): pide una vez por semana; se mide desde su último pedido (POS o dictado).
    const esProv = proveeduria.has(nombre);
    const fechasPedido = [...conVenta, ...(e.pedidos?.get(nombre) ?? []).map(del)].sort();
    const ultimoPedido = fechasPedido.length ? fechasPedido[fechasPedido.length - 1] : null;
    const diasDesdePedido = ultimoPedido ? Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${ultimoPedido}T12:00:00Z`)) / 86400000) : null;
    const lineas = e.lineas?.filter((v) => v.farmacia === nombre);
    return {
      farmacia: nombre,
      soloProveeduria: proveeduria.has(nombre),
      hoy: sumar(suyas.filter((v) => del(v.fecha) === hoy)),
      ayer: sumar(suyas.filter((v) => del(v.fecha) === ayer)),
      semana: s7,
      ticketPromedio: s7.ventas ? Math.round(s7.monto / s7.ventas) : 0,
      diasSinVenta: sinVenta,
      rachaSinVenta: esProv ? 0 : racha,
      cadencia: esProv ? ("semanal" as const) : ("diaria" as const),
      ultimoPedido: esProv ? ultimoPedido : null,
      diasDesdePedido: esProv ? diasDesdePedido : null,
      // Sin ningún pedido registrado en la ventana también es atraso: no hay con qué saber que sí pidió.
      pedidoAtrasado: esProv ? diasDesdePedido == null || diasDesdePedido > 7 : false,
      cajaAbiertaHoy: cajas.some((c) => del(c.fecha) === hoy),
      cajasSinCorte: cajas.filter((c) => c.estado === "Abierta" && del(c.fecha) < hoy).length,
      utilidad: lineas
        ? {
            hoy: utilidadDe(lineas.filter((v) => del(v.fecha) === hoy), cuota),
            ayer: utilidadDe(lineas.filter((v) => del(v.fecha) === ayer), cuota),
            semana: utilidadDe(lineas.filter((v) => del(v.fecha) >= desde7), cuota),
          }
        : null,
      deQueFue: lineas ? deQueFue(lineas.filter((v) => del(v.fecha) >= desde7), 5, cuota) : [],
    };
  });
  const totales = (xs: VentaP[]) => ({
    hoy: sumar(xs.filter((v) => del(v.fecha) === hoy)),
    ayer: sumar(xs.filter((v) => del(v.fecha) === ayer)),
    semana: sumar(xs.filter((v) => del(v.fecha) >= desde7)),
  });
  const total = totales(e.ventas.filter((v) => !proveeduria.has(v.farmacia)));
  const lineasLymbika = e.lineas?.filter((v) => !proveeduria.has(v.farmacia));
  const utilidadTotal = lineasLymbika
    ? { hoy: utilidadDe(lineasLymbika.filter((v) => del(v.fecha) === hoy), cuota), ayer: utilidadDe(lineasLymbika.filter((v) => del(v.fecha) === ayer), cuota), semana: utilidadDe(lineasLymbika.filter((v) => del(v.fecha) >= desde7), cuota) }
    : null;
  // Liquidación por médico (honorarios: el controller la quita a supervisión).
  const liquidacion = e.lineas
    ? { farmacia: acuerdos.farmacia, semana: liquidar(acuerdos, e.lineas.filter((v) => del(v.fecha) >= desde7)), mes: liquidar(acuerdos, e.lineas.filter((v) => del(v.fecha) >= inicioMes)) }
    : null;
  // Lo que se vendió en farmacias que Lymbika solo surte: sirve para ver cuánto se mueve y cuánto surtir.
  const consumo = proveeduria.size ? totales(e.ventas.filter((v) => proveeduria.has(v.farmacia))) : null;

  // ── Personal de caja (por el nombre que captura el POS) ──────────────
  const caja = new Map<string, { persona: string; farmacias: Set<string>; hoy: Suma; semana: Suma; ultimaVenta: string | null; abrioHoy: boolean; cortes7: number }>();
  const fila = (n: string) => {
    const k = nombreCaja(n).toLowerCase();
    if (!caja.has(k)) caja.set(k, { persona: nombreCaja(n), farmacias: new Set(), hoy: { ventas: 0, monto: 0 }, semana: { ventas: 0, monto: 0 }, ultimaVenta: null, abrioHoy: false, cortes7: 0 });
    return caja.get(k)!;
  };
  for (const v of e.ventas) {
    if (del(v.fecha) < desde7) continue;
    const f = fila(v.operador ?? "");
    f.farmacias.add(v.farmacia);
    f.semana.ventas++;
    f.semana.monto += v.total;
    if (del(v.fecha) === hoy) {
      f.hoy.ventas++;
      f.hoy.monto += v.total;
    }
    if (!f.ultimaVenta || f.ultimaVenta < v.fecha) f.ultimaVenta = v.fecha;
  }
  for (const c of e.cajas) {
    if (del(c.fecha) < desde7) continue;
    if (c.operador) {
      const f = fila(c.operador);
      f.farmacias.add(c.farmacia);
      if (del(c.fecha) === hoy) f.abrioHoy = true;
    }
    if (c.cerro && c.estado === "Cerrada") fila(c.cerro).cortes7++;
  }
  const personalCaja = [...caja.values()]
    .map((f) => ({ ...f, farmacias: [...f.farmacias], hoy: { ...f.hoy, monto: Math.round(f.hoy.monto) }, semana: { ...f.semana, monto: Math.round(f.semana.monto) } }))
    .sort((a, b) => b.semana.monto - a.semana.monto);

  // ── Pacientes (solo números) ──────────────────────────────────────────
  const casos = s.casos;
  const abiertos = casos.filter((c) => c.abierto);
  const porEtapa: Record<string, number> = {};
  for (const c of abiertos) porEtapa[c.estado] = (porEtapa[c.estado] ?? 0) + 1;
  const registros7: Record<string, number> = {};
  for (const a of s.actividades) if (a.tipoRegistro && del(a.fecha) >= desde7) registros7[a.tipoRegistro] = (registros7[a.tipoRegistro] ?? 0) + 1;
  const porDoctor: Record<string, number> = {};
  for (const c of e.consultas) if (del(c.fecha) >= desde7) porDoctor[c.doctor ?? "Sin doctor"] = (porDoctor[c.doctor ?? "Sin doctor"] ?? 0) + 1;
  const pacientes = {
    consultasHoy: e.consultas.filter((c) => del(c.fecha) === hoy).length,
    consultas7: e.consultas.filter((c) => del(c.fecha) >= desde7).length,
    consultasPorDoctor7: porDoctor,
    casosNuevosHoy: casos.filter((c) => del(c.createdAt) === hoy).length,
    casosNuevos7: casos.filter((c) => del(c.createdAt) >= desde7).length,
    casosAbiertos: abiertos.length,
    casosPorEtapa: porEtapa,
    casosSinSiguienteAccion: abiertos.filter((c) => !c.nextAction).length,
    cirugiasProximas7: abiertos.filter((c) => c.surgeryDate && c.surgeryDate >= hoy && c.surgeryDate <= sumarDias(hoy, 7)).length,
    registros7,
    estudios7: resumirEstudios((e.estudios ?? []).filter((x) => del(x.fecha) >= desde7)),
  };

  // ── Equipo y lo no cumplido ──────────────────────────────────────────
  // Qué cerró cada quien en la semana (de un caso: folio y tipo, sin paciente).
  const hecho = (id: number) =>
    s.tareas
      .filter((t) => t.responsableId === id && t.estado === "hecha" && t.completadaEn && del(t.completadaEn) >= desde7)
      .sort((a, b) => (b.completadaEn! > a.completadaEn! ? 1 : -1))
      .slice(0, 8)
      .map((t) => (t.confidencial ? "Tarea confidencial" : t.casoDocumentId ? `${t.folio ?? "Caso"}: ${t.tipo}` : t.titulo.slice(0, 100)));
  const porDoc = new Map(e.equipo.map((m) => [m.documentId, m.id]));
  const equipo: Array<FilaEquipo & { hechoSemana: string[] }> = estadoEquipo(s, e.equipo, hoy, e.listas).map((f) => ({ ...f, hechoSemana: hecho(porDoc.get(f.documentId) ?? -1) }));
  const nombre = new Map(e.equipo.map((m) => [m.id, m.nombre]));
  // Solo trabajo de personas: los avisos del sistema (vigía, farmacias, tablero, plan del día…) no son «atrasadas» de nadie (dic-2026).
  const todasVencidas = s.tareas.filter((t) => abierta(t.estado) && diasAtraso(t, hoy) > 0);
  const vencidas = todasVencidas.filter((t) => !esAutomatica(t)).sort((a, b) => diasAtraso(b, hoy) - diasAtraso(a, hoy));
  const noCumplido = vencidas.slice(0, MAX_NO_CUMPLIDO).map((t) => {
    const d = e.detalles.get(t.documentId);
    return {
      documentId: t.documentId,
      que: t.confidencial ? "Tarea confidencial" : t.titulo,
      paraQue: t.confidencial ? null : (d?.motivo || d?.criterio || null)?.slice(0, 300) ?? null,
      responsable: t.responsableId ? nombre.get(t.responsableId) ?? "Fuera del equipo" : null,
      proyecto: t.proyecto ?? null,
      diasAtraso: diasAtraso(t, hoy),
      fechaCompromiso: t.fechaCompromiso ?? null,
      bloqueada: t.estado === "bloqueada",
    };
  });

  return {
    fecha: hoy,
    ventas: { total, consumo, farmacias, utilidad: utilidadTotal, liquidacion },
    personalCaja,
    pacientes,
    equipo,
    sinPerfilDeEquipo: e.sinPerfil,
    noCumplido: { vencidas: vencidas.length, avisosDelSistema: todasVencidas.length - vencidas.length, sinResponsable: s.tareas.filter((t) => abierta(t.estado) && !t.responsableId).length, lista: noCumplido },
    fuente: "POS (ventas y cajas; en farmacias de solo proveeduría la venta es del dueño del punto y cuenta como consumo, no como venta de Lymbika), consultas, casos, tareas, registros y el grupo de WhatsApp. Lo que no se registra no aparece.",
  };
}

/** Estudios por tipo y por laboratorio (a quién le mandamos más), sin datos clínicos. */
function resumirEstudios(xs: Array<{ tipo: string; laboratorio: string | null; conResultado: boolean }>) {
  const porTipo: Record<string, number> = {};
  const porLaboratorio: Record<string, number> = {};
  for (const x of xs) {
    porTipo[x.tipo] = (porTipo[x.tipo] ?? 0) + 1;
    const lab = x.laboratorio ?? "Sin laboratorio";
    porLaboratorio[lab] = (porLaboratorio[lab] ?? 0) + 1;
  }
  return { total: xs.length, conResultado: xs.filter((x) => x.conResultado).length, porTipo, porLaboratorio };
}

/** Lee lo que armarPanorama necesita, en paralelo (una sola ida a la base por colección). */
export async function cargarPanorama(strapi: any, hoy: string, base: { snapshot: Snapshot; equipo: Miembro[]; listas: Map<number, Lista | null> }) {
  const desde = `${sumarDias(hoy, -8)}T00:00:00.000Z`;
  const vencidas = base.snapshot.tareas.filter((t) => abierta(t.estado) && diasAtraso(t, hoy) > 0).map((t) => t.documentId);
  const enEquipo = new Set(base.equipo.map((m) => m.id));
  const [farmacias, lecturaVentas, lecturaCajas, consultas, detalles, cuentas, lecturaDevs, lineas, acuerdosGuardados, pedidosDictados, estudios] = await Promise.all([
    strapi.db.query("api::pharmacy.pharmacy").findMany({ where: { estado: "activo" }, select: ["nombre", "soloProveeduria"], limit: 200 }),
    // Una fila por documento (metricas-pos.ts): draft & publish dejaba cada venta y caja al doble.
    leerVentasPOS(strapi, desde),
    leerCajasPOS(strapi, `${sumarDias(hoy, -30)}T00:00:00.000Z`),
    // Hojas del Consultorio + citas agendadas (página o asistente) sin hoja: consultas-agendadas.ts.
    cargarConsultas(strapi, desde, `${sumarDias(hoy, 1)}T06:00:00.000Z`).then((r) => r.unidas),
    vencidas.length ? strapi.db.query("api::tarea.tarea").findMany({ where: { documentId: { $in: vencidas.slice(0, 200) } }, select: ["documentId", "motivo", "criterio"] }) : [],
    // Cuentas del personal (rol que no es de cliente) que no salen en «equipo»:
    // sin horas de jornada o con rol solo de POS (cajeros).
    strapi.db.query("plugin::users-permissions.user").findMany({ where: { blocked: { $ne: true }, role: { type: { $notIn: ["authenticated", "public"] } } }, select: [...CAMPOS_USUARIO, "nivelEquipo"], populate: { role: { select: ["name"] }, doctor: { select: ["id"] } }, limit: 500 }).catch(() => []),
    leerDevolucionesPOS(strapi, desde),
    // Desde el inicio del mes (o 8 días atrás, lo que sea antes): la liquidación del mes las necesita.
    leerLineasPOS(strapi, `${[sumarDias(hoy, -8), `${hoy.slice(0, 8)}01`].sort()[0]}T06:00:00.000Z`),
    strapi.documents("api::operacion.ajuste-operacion").findFirst().then((a: any) => a?.acuerdos ?? null).catch(() => null),
    strapi.db.query("api::actividad.actividad").findMany({ where: { tipoRegistro: "pedido_resurtido", fecha: { $gte: `${sumarDias(hoy, -30)}T00:00:00.000Z` } }, select: ["fecha", "datos"], limit: 2000 }).catch(() => []),
    strapi.db.query("api::estudio.estudio").findMany({ where: { createdAt: { $gte: desde }, estado: { $notIn: ["falta", "no_aplica"] } }, select: ["createdAt", "tipo", "proveedor", "estado"], populate: { laboratorio: { select: ["name"] } }, limit: 2000 }).catch(() => []),
  ]);
  const iso = (v: any) => new Date(v).toISOString();
  const doctores = new Set<number>(cuentas.filter((u: any) => u.doctor).map((u: any) => u.id));
  const ventas = lecturaVentas.ventas;
  const cajas = lecturaCajas.cajas;
  const proveeduriaNombres = farmacias.filter((f: any) => f.soloProveeduria === true).map((f: any) => f.nombre ?? "Farmacia");
  const activas = farmacias.map((f: any) => f.nombre ?? "Farmacia");
  // Cifras con evidencia y estado: el asistente las da tal cual (regla 60).
  const entradaVerdad = { ventas, devoluciones: lecturaDevs.devoluciones, cajas: cajas.map(aCajaMetrica), hoy, farmaciasActivas: activas, excluir: proveeduriaNombres, duplicadasDescartadas: lecturaVentas.calidad.duplicadasDescartadas + lecturaCajas.calidad.duplicadasDescartadas + lecturaDevs.calidad.duplicadasDescartadas };
  const verdad = {
    hoy: metricaVentas({ ...entradaVerdad, desde: hoy, hasta: hoy }),
    ayer: metricaVentas({ ...entradaVerdad, desde: sumarDias(hoy, -1), hasta: sumarDias(hoy, -1) }),
    semana: metricaVentas({ ...entradaVerdad, desde: sumarDias(hoy, -6), hasta: hoy }),
  };
  // Pedidos dictados por farmacia de solo proveeduría: el registro trae el punto como lo dijo quien lo registró.
  const sinAcento = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const pedidos = new Map<string, string[]>();
  for (const nombre of proveeduriaNombres) {
    const clave = sinAcento(nombre).split(/\s+/).filter((w: string) => w.length > 3 && !["farmacia", "healthcare", "lymbika"].includes(w));
    pedidos.set(nombre, pedidosDictados.filter((r: any) => clave.some((w: string) => sinAcento(String(r.datos?.punto ?? "")).includes(w))).map((r: any) => iso(r.fecha)));
  }
  return { ...armarPanorama({
    hoy,
    farmacias: farmacias.map((f: any) => f.nombre ?? "Farmacia"),
    proveeduria: proveeduriaNombres,
    // Las canceladas no cuentan como venta.
    ventas: ventas.filter((v) => v.estado !== "cancelada").map((v) => ({ fecha: v.fecha, total: v.total, operador: v.operador, farmacia: v.farmacia })),
    cajas: cajas.map((c: any) => ({ fecha: iso(c.fecha), estado: c.estado, operador: c.operador ?? null, cerro: c.closedBy ?? null, farmacia: c.pharmacy?.nombre ?? "Sin farmacia" })),
    consultas: consultas.map((c) => ({ fecha: c.fecha, doctor: c.doctorNombre })),
    snapshot: base.snapshot,
    equipo: base.equipo.filter((m) => !doctores.has(m.id)),
    // Los doctores no son empleados: ni en el equipo ni como «cuentas sin perfil».
    sinPerfil: cuentas.filter((u: any) => !enEquipo.has(u.id) && u.nivelEquipo !== "direccion" && !u.doctor).map((u: any) => `${nombreDeUsuario(u)}${u.role?.name ? ` (${u.role.name})` : ""}`),
    listas: base.listas,
    detalles: new Map(detalles.map((d: any) => [d.documentId, { motivo: d.motivo ?? null, criterio: d.criterio ?? null }])),
    lineas,
    pedidos,
    acuerdos: (() => {
      try {
        return normalizarAcuerdos(acuerdosGuardados);
      } catch {
        return ACUERDOS_INICIALES;
      }
    })(),
    estudios: estudios.map((x: any) => ({ fecha: iso(x.createdAt), tipo: String(x.tipo ?? "Estudio"), laboratorio: x.laboratorio?.name ?? x.proveedor ?? null, conResultado: x.estado === "resultado_recibido" })),
  }), verdad };
}
