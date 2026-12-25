/**
 * Cálculo de resúmenes y del reporte de origen. Funciones puras, sin IA y sin
 * Strapi: reciben filas de `case` (y de `actividad`) ya filtradas por alcance y
 * devuelven listas y conteos. Así se prueban con un conjunto sintético fijo y
 * dan el mismo resultado con o sin el servicio del agente.
 *
 * Reglas (alcance de la fase 1, agente/docs/FASE1_ALCANCE.md §4 y §5):
 * - "Abierto" = etapa distinta de closed_won y closed_lost.
 * - Fechas `date` (nextActionDue, nextReviewDate, quoteValidUntil) se comparan
 *   como texto YYYY-MM-DD; las `datetime` (surgeryDate, createdAt, updatedAt) se
 *   pasan al día de America/Ciudad_Juarez.
 * - Un caso puede aparecer en varias listas del diario (p. ej. vencido y urgente).
 */

import { diaLocal, lunesDe, semanaIso, sumarDias } from "../../case/utils/fechas";

// ── Tipos ────────────────────────────────────────────────────────────────────

export type Responsable = { id?: number; documentId: string; nombre: string };

export type CasoResumen = {
  documentId: string;
  caseNumber: string | null;
  fullName: string | null;
  estado: string;
  priority?: string | null;
  emergencyFlag?: boolean | null;
  nextAction?: string | null;
  nextActionOwner?: Responsable | null;
  nextActionDue?: string | null;
  nextReviewDate?: string | null;
  blocker?: string | null;
  surgeryDate?: string | null;
  surgeryDateConfirmed?: boolean | null;
  quoteValidUntil?: string | null;
  quotePresented?: boolean | null;
  surgeryIndicated?: string | null;
  intent?: string | null;
  channel?: string | null;
  originType?: string | null;
  source?: string | null;
  landingPath?: string | null;
  utm?: Record<string, string> | null;
  /** Triage de WhatsApp: agendado | esperando_respuesta | declino | escalado. */
  estadoContacto?: string | null;
  closeReason?: string | null;
  /** Médico que refirió al paciente (`doctorReferente`, 25-dic-2026). */
  referente?: string | null;
  /** Día en que se hizo la cirugía. */
  cirugiaRealizadaEn?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ActividadResumen = {
  casoDocumentId: string;
  tipo: string;
  fecha: string;
  cambios?: { estado?: { de?: string | null; a?: string | null } } | null;
};

/** Lo único que sale de un caso hacia un resumen o correo: sin teléfono, relato ni montos. */
export type ItemCaso = {
  documentId: string;
  caseNumber: string | null;
  nombre: string;
  estado: string;
  nextAction: string | null;
  responsable: string | null;
  nextActionDue: string | null;
  nextReviewDate: string | null;
  surgeryDate: string | null;
  surgeryDateConfirmed: boolean | null;
  quoteValidUntil?: string | null;
};

export const ETAPAS_CERRADAS = ["closed_won", "closed_lost"];
export const HORAS_DETENIDO = 48;
export const DIAS_CIRUGIA = 7;
export const DIAS_COTIZACION = 3;

export const LISTAS_DIARIO = [
  "vencidos",
  "paraHoy",
  "incompletos",
  "detenidos",
  "bloqueados",
  "cirugias7d",
  "cotizacionesPorVencer",
  "urgentes",
  "prospectosQuirurgicos",
  "esperandoRespuesta",
  "contactosEscalados",
] as const;
export type ListaDiario = (typeof LISTAS_DIARIO)[number];

// ── Utilidades ───────────────────────────────────────────────────────────────

export const esAbierto = (c: CasoResumen) => !ETAPAS_CERRADAS.includes(c.estado);
const conTexto = (v: unknown) => typeof v === "string" && v.trim().length > 0;

export function nombreDePila(fullName: string | null | undefined): string {
  return (fullName ?? "").trim().split(/\s+/)[0] ?? "";
}

export function itemCaso(c: CasoResumen, conCotizacion = false): ItemCaso {
  return {
    documentId: c.documentId,
    caseNumber: c.caseNumber,
    nombre: nombreDePila(c.fullName),
    estado: c.estado,
    nextAction: c.nextAction ?? null,
    responsable: c.nextActionOwner?.nombre ?? null,
    nextActionDue: c.nextActionDue ?? null,
    nextReviewDate: c.nextReviewDate ?? null,
    surgeryDate: c.surgeryDate ?? null,
    surgeryDateConfirmed: c.surgeryDate ? Boolean(c.surgeryDateConfirmed) : null,
    ...(conCotizacion ? { quoteValidUntil: c.quoteValidUntil ?? null } : {}),
  };
}

function contar(valores: Array<string | null | undefined>, vacio: string) {
  const conteo: Record<string, number> = {};
  for (const v of valores) {
    const clave = conTexto(v) ? String(v).trim() : vacio;
    conteo[clave] = (conteo[clave] ?? 0) + 1;
  }
  return conteo;
}

const porNumero = (a: CasoResumen, b: CasoResumen) =>
  String(a.caseNumber ?? "").localeCompare(String(b.caseNumber ?? ""));

// ── Diario ───────────────────────────────────────────────────────────────────

export type OpcionesDiario = {
  hoy: string; // YYYY-MM-DD en Ciudad Juárez
  ahora: Date;
  /** Casos con actividad registrada en las últimas 48 h (no cuentan como detenidos). */
  conActividadReciente?: Set<string>;
  /** El especialista no ve cotizaciones (igual que en el controller de case). */
  incluirCotizaciones?: boolean;
};

/** ¿En qué listas del diario cae el caso? Base de todas las cuentas del diario. */
export function listasDelCaso(c: CasoResumen, o: OpcionesDiario): ListaDiario[] {
  const listas: ListaDiario[] = [];
  const abierto = esAbierto(c);
  const limiteCirugia = sumarDias(o.hoy, DIAS_CIRUGIA);
  const limiteCotizacion = sumarDias(o.hoy, DIAS_COTIZACION);

  if (abierto) {
    if (c.nextActionDue && c.nextActionDue < o.hoy) listas.push("vencidos");
    if (c.nextActionDue === o.hoy || (c.nextReviewDate && c.nextReviewDate <= o.hoy)) listas.push("paraHoy");
    if (!conTexto(c.nextAction) || !c.nextActionOwner || !c.nextActionDue) listas.push("incompletos");
    const sinCambiosDesde = o.ahora.getTime() - HORAS_DETENIDO * 3600_000;
    if (new Date(c.updatedAt).getTime() < sinCambiosDesde && !o.conActividadReciente?.has(c.documentId)) {
      listas.push("detenidos");
    }
    if (conTexto(c.blocker)) listas.push("bloqueados");
    if (c.priority === "urgent" || c.emergencyFlag) listas.push("urgentes");
    if (["yes", "unsure"].includes(c.surgeryIndicated ?? "") || ["cost", "schedule"].includes(c.intent ?? "")) {
      listas.push("prospectosQuirurgicos");
    }
    // Contactos de WhatsApp: lo que espera respuesta lo retoma la persona de
    // seguimiento en su bloque; lo escalado necesita a una persona hoy.
    if (c.estadoContacto === "esperando_respuesta") listas.push("esperandoRespuesta");
    if (c.estadoContacto === "escalado") listas.push("contactosEscalados");
    if (
      o.incluirCotizaciones !== false &&
      c.estado === "in_decision" &&
      c.quoteValidUntil &&
      c.quoteValidUntil >= o.hoy &&
      c.quoteValidUntil <= limiteCotizacion
    ) {
      listas.push("cotizacionesPorVencer");
    }
  }
  // Un caso ganado puede tener la cirugía por delante: solo se excluye el perdido.
  if (c.estado !== "closed_lost" && c.surgeryDate) {
    const dia = diaLocal(c.surgeryDate);
    if (dia >= o.hoy && dia <= limiteCirugia) listas.push("cirugias7d");
  }
  return listas;
}

export function resumenDiario(casos: CasoResumen[], o: OpcionesDiario) {
  const listas = Object.fromEntries(LISTAS_DIARIO.map((l) => [l, [] as ItemCaso[]])) as Record<
    ListaDiario,
    ItemCaso[]
  >;
  for (const c of [...casos].sort(porNumero)) {
    for (const lista of listasDelCaso(c, o)) {
      listas[lista].push(itemCaso(c, lista === "cotizacionesPorVencer"));
    }
  }
  if (o.incluirCotizaciones === false) delete (listas as any).cotizacionesPorVencer;
  const conteos = Object.fromEntries(Object.entries(listas).map(([k, v]) => [k, v.length]));
  const abiertos = casos.filter(esAbierto);
  // porEtapa: solo conteos (sin nombres); el asistente lo usa para la gráfica de casos por etapa.
  return { fecha: o.hoy, casosAbiertos: abiertos.length, porEtapa: contar(abiertos.map((c) => c.estado), "sin_etapa"), conteos, listas };
}

/** Un diario por responsable (nextActionOwner). Los casos sin responsable solo van en el total. */
export function diarioPorResponsable(casos: CasoResumen[], o: OpcionesDiario) {
  const grupos = new Map<string, { responsable: Responsable; casos: CasoResumen[] }>();
  for (const c of casos) {
    const r = c.nextActionOwner;
    if (!r) continue;
    if (!grupos.has(r.documentId)) grupos.set(r.documentId, { responsable: r, casos: [] });
    grupos.get(r.documentId)!.casos.push(c);
  }
  return [...grupos.values()]
    .sort((a, b) => a.responsable.nombre.localeCompare(b.responsable.nombre, "es"))
    .map((g) => ({ responsable: g.responsable, resumen: resumenDiario(g.casos, o) }));
}

// ── Semanal ──────────────────────────────────────────────────────────────────

export type OpcionesSemanal = { hoy: string; incluirCotizaciones?: boolean };

/**
 * Periodo = semana anterior completa (lunes a domingo) respecto de `hoy`.
 * "Cirugías de la semana" mira la semana en curso, la que empieza el lunes del envío.
 */
export function resumenSemanal(casos: CasoResumen[], actividades: ActividadResumen[], o: OpcionesSemanal) {
  const lunesActual = lunesDe(o.hoy);
  const desde = sumarDias(lunesActual, -7);
  const hasta = sumarDias(lunesActual, -1);
  const finSemanaActual = sumarDias(lunesActual, 6);
  const enPeriodo = (dia: string) => dia >= desde && dia <= hasta;
  const porId = new Map(casos.map((c) => [c.documentId, c]));

  const nuevos = casos.filter((c) => enPeriodo(diaLocal(c.createdAt)));

  // Cierres y avances salen de la bitácora (cambio_etapa), no del estado actual:
  // un caso cerrado y reabierto en la semana sí cuenta como cierre de esa semana.
  const cambios = actividades.filter(
    (a) => a.tipo === "cambio_etapa" && porId.has(a.casoDocumentId) && enPeriodo(diaLocal(a.fecha)),
  );
  const ultimoCierre = new Map<string, string>();
  for (const a of [...cambios].sort((x, y) => x.fecha.localeCompare(y.fecha))) {
    const destino = a.cambios?.estado?.a;
    if (destino && ETAPAS_CERRADAS.includes(destino)) ultimoCierre.set(a.casoDocumentId, destino);
  }
  const ganados = [...ultimoCierre].filter(([, e]) => e === "closed_won").map(([id]) => porId.get(id)!);
  const perdidos = [...ultimoCierre].filter(([, e]) => e === "closed_lost").map(([id]) => porId.get(id)!);

  const transiciones: Record<string, number> = {};
  for (const a of cambios) {
    const clave = `${a.cambios?.estado?.de ?? "sin_etapa"}→${a.cambios?.estado?.a ?? "sin_etapa"}`;
    transiciones[clave] = (transiciones[clave] ?? 0) + 1;
  }

  const cotizacionesSinDecision =
    o.incluirCotizaciones === false
      ? undefined
      : casos.filter((c) => c.quotePresented && c.estado === "in_decision").sort(porNumero);
  const cirugias = casos
    .filter((c) => c.estado !== "closed_lost" && c.surgeryDate)
    .filter((c) => {
      const dia = diaLocal(c.surgeryDate!);
      return dia >= lunesActual && dia <= finSemanaActual;
    })
    .sort((a, b) => String(a.surgeryDate).localeCompare(String(b.surgeryDate)));
  const sinResponsable = casos.filter((c) => esAbierto(c) && !c.nextActionOwner).sort(porNumero);

  return {
    periodo: { desde, hasta },
    semanaCirugias: { desde: lunesActual, hasta: finSemanaActual },
    nuevos: {
      total: nuevos.length,
      porCanal: contar(nuevos.map((c) => c.channel), "sin_canal"),
      porOrigen: contar(nuevos.map((c) => c.originType), "sin_origen"),
    },
    cerrados: {
      ganados: ganados.length,
      perdidos: perdidos.length,
      perdidosPorMotivo: contar(perdidos.map((c) => c.closeReason), "sin_motivo"),
      listaGanados: ganados.sort(porNumero).map((c) => itemCaso(c)),
      listaPerdidos: perdidos.sort(porNumero).map((c) => ({ ...itemCaso(c), closeReason: c.closeReason ?? null })),
    },
    ...(cotizacionesSinDecision
      ? {
          cotizacionesSinDecision: {
            total: cotizacionesSinDecision.length,
            lista: cotizacionesSinDecision.map((c) => itemCaso(c, true)),
          },
        }
      : {}),
    cirugiasSemana: { total: cirugias.length, lista: cirugias.map((c) => itemCaso(c)) },
    sinResponsable: { total: sinResponsable.length, lista: sinResponsable.map((c) => itemCaso(c)) },
    avancesEtapa: {
      total: cambios.length,
      casos: new Set(cambios.map((a) => a.casoDocumentId)).size,
      transiciones,
    },
  };
}

// ── Reporte de origen ────────────────────────────────────────────────────────

export type OpcionesOrigen = { desde: string; hasta: string };

function desglose(casos: CasoResumen[]) {
  return {
    total: casos.length,
    sinCanal: casos.filter((c) => !conTexto(c.channel)).length,
    porCanal: contar(casos.map((c) => c.channel), "sin_canal"),
    porOriginType: contar(casos.map((c) => c.originType), "sin_origen"),
    porSource: contar(casos.map((c) => c.source), "sin_source"),
    porLandingPath: contar(casos.map((c) => c.landingPath), "sin_landing"),
    porUtmSource: contar(casos.map((c) => c.utm?.utm_source), "sin_utm_source"),
    porUtmCampaign: contar(casos.map((c) => c.utm?.utm_campaign), "sin_utm_campaign"),
    porReferente: contar(casos.map((c) => c.referente), "sin_referente"),
    cirugiasRealizadas: casos.filter((c) => Boolean(c.cirugiaRealizadaEn)).length,
  };
}

/** Conteos por canal, tipo de origen, source, landing y utm; total y por semana ISO y mes (de createdAt). */
export function reporteOrigen(casos: CasoResumen[], o: OpcionesOrigen) {
  const enRango = casos.filter((c) => {
    const dia = diaLocal(c.createdAt);
    return dia >= o.desde && dia <= o.hasta;
  });
  const agrupar = (clave: (dia: string) => string) => {
    const grupos = new Map<string, CasoResumen[]>();
    for (const c of enRango) {
      const k = clave(diaLocal(c.createdAt));
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k)!.push(c);
    }
    return Object.fromEntries([...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, desglose(v)]));
  };
  return {
    rango: o,
    ...desglose(enRango),
    porSemana: agrupar(semanaIso),
    porMes: agrupar((dia) => dia.slice(0, 7)),
  };
}
