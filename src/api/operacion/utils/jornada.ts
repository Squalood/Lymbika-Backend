/**
 * Ritmo de la jornada y captura diaria (pedido del Dr. Parra, 30-nov-2026).
 * Funciones puras sobre el snapshot de la operación: se prueban sin Strapi.
 *
 * - Avance: cualquier registro propio del día (nota o captura en la bitácora,
 *   tarea empezada o completada, respuesta al seguimiento).
 * - 90 min sin avance dentro de la jornada → aviso en su panel con la
 *   siguiente tarea; 3 h → lista de Rosa (área control).
 * - Avance del día: completadas contra la meta (mínimo 5).
 * - Nunca "sin pendientes": con menos de 5 pendientes reales, el día se
 *   completa con tareas de captura de su área (lo que falta registrar).
 * - Sin ningún registro al terminar la jornada = falta de captura, no día
 *   sin trabajo: va a la lista de Rosa y al reporte de dirección.
 * - Todo dentro del horario de cada quien: fuera de jornada no hay avisos ni
 *   asignaciones.
 *
 * En las listas solo van folios, nunca nombres de pacientes.
 */

import { enCorreo, tareaEnCorreo } from "./modo-correo";
import { diaLocal } from "../../case/utils/fechas";
import { aMinutos, dentroDeHorario, esSupervision, horaLocal, puedeRecibir, type Miembro } from "./equipo";
import { etiquetaRegistro } from "./registros";
import type { Snapshot, TareaOp } from "./snapshot";
import { AREA_POR_TIPO, ESTADOS_ABIERTOS, type Area, type TipoTrabajo } from "./tipos";

export const MIN_PENDIENTES = 5;
export const AVISO_SIN_AVANCE_MIN = 90;
export const ROSA_SIN_AVANCE_MIN = 180;

const PESO: Record<string, number> = { urgente: 0, alta: 1, normal: 2 };

export const abierta = (t: TareaOp) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);

/** Prioridad (urgente, alta, normal), luego lo que vence antes, luego lo más viejo. */
export function porPrioridad(a: TareaOp, b: TareaOp) {
  return (
    (PESO[a.prioridad] ?? 2) - (PESO[b.prioridad] ?? 2) ||
    (a.vencimiento ?? "9999-12-31").localeCompare(b.vencimiento ?? "9999-12-31") ||
    a.createdAt.localeCompare(b.createdAt)
  );
}

/** Captura y supervisión aplican al equipo operativo; dirección y supervisión (nivel control) revisan. */
export const aplicaCaptura = (m: Miembro) =>
  m.horasJornada > 0 &&
  !["direccion", "direccion_medica"].includes(m.nivel) &&
  !esSupervision(m) &&
  !(m.areas.length === 1 && m.areas[0] === "control");

/** Tareas abiertas del día de la persona (vencen hoy, antes o sin fecha), por prioridad. */
export function tareasDelDia(m: Miembro, s: Snapshot, hoy: string) {
  return s.tareas.filter((t) => t.responsableId === m.id && abierta(t) && (!t.vencimiento || t.vencimiento <= hoy)).sort(porPrioridad);
}

/** Lo siguiente que debe hacer: la primera tarea propia que no está bloqueada ni por aceptar. */
export function siguienteTarea(m: Miembro, s: Snapshot, hoy: string): TareaOp | null {
  return tareasDelDia(m, s, hoy).find((t) => t.estado !== "bloqueada" && t.aceptacion !== "pendiente_aceptacion") ?? null;
}

/** Tarea sin responsable de su área (primero las sugeridas para ella), por prioridad. */
export function candidataDelArea(m: Miembro, s: Snapshot): TareaOp | null {
  const deSuArea = s.tareas.filter(
    (t) =>
      t.estado === "pendiente" &&
      !t.responsableId &&
      m.areas.includes(AREA_POR_TIPO[t.tipo as TipoTrabajo] as Area) &&
      puedeRecibir(m, t.tipo) &&
      (m.veConfidencial || !t.confidencial),
  );
  const sugeridas = deSuArea.filter((t) => t.sugeridoId === m.id).sort(porPrioridad);
  return sugeridas[0] ?? deSuArea.sort(porPrioridad)[0] ?? null;
}

/** Último registro propio de hoy (ISO) o null. */
export function ultimoAvance(m: Miembro, s: Snapshot, hoy: string): string | null {
  const hoyEs = (iso: string | null) => Boolean(iso) && diaLocal(iso!) === hoy;
  const marcas = [
    ...s.actividades.filter((a) => a.autorId === m.id && hoyEs(a.fecha)).map((a) => a.fecha),
    ...s.tareas.filter((t) => t.responsableId === m.id).flatMap((t) => [t.completadaEn, t.iniciadaEn]).filter(hoyEs),
    ...s.entregasHoy.filter((e) => e.destinatarioId === m.id && e.respondidaEn).map((e) => e.respondidaEn),
  ].filter(Boolean) as string[];
  return marcas.length ? marcas.sort().at(-1)! : null;
}

/** Minutos sin avance contando desde el inicio de su jornada; null fuera de jornada. */
export function minutosSinAvance(m: Miembro, s: Snapshot, hoy: string, ahora: Date): number | null {
  if (m.horasJornada <= 0 || !dentroDeHorario(m, ahora)) return null;
  const ultimo = ultimoAvance(m, s, hoy);
  const desde = Math.max(aMinutos(m.inicio), ultimo ? aMinutos(horaLocal(new Date(ultimo))) : 0);
  return Math.max(0, aMinutos(horaLocal(ahora)) - desde);
}

/** Registros propios del día: bitácora, tareas completadas y respuestas al seguimiento. */
export function registrosDelDia(m: Miembro, s: Snapshot, hoy: string) {
  return (
    s.actividades.filter((a) => a.autorId === m.id && diaLocal(a.fecha) === hoy).length +
    s.tareas.filter((t) => t.responsableId === m.id && t.completadaEn && diaLocal(t.completadaEn) === hoy).length +
    s.entregasHoy.filter((e) => e.destinatarioId === m.id && e.respondidaEn).length
  );
}

/** Terminó su jornada de hoy sin registrar nada. */
export function faltaDeCaptura(m: Miembro, s: Snapshot, hoy: string, ahora: Date) {
  return aplicaCaptura(m) && aMinutos(horaLocal(ahora)) > aMinutos(m.fin) && registrosDelDia(m, s, hoy) === 0;
}

export type Avance = {
  completadas: number;
  meta: number;
  faltan: number;
  porcentaje: number;
  evidencia: Array<{ titulo: string; folio: string | null; evidencia: string | null }>;
};

/** Completadas hoy contra la meta: lo del día (completado + abierto), mínimo 5. */
export function avanceDelDia(m: Miembro, s: Snapshot, hoy: string): Avance {
  const hechas = s.tareas.filter((t) => t.responsableId === m.id && t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) === hoy);
  const meta = Math.max(MIN_PENDIENTES, hechas.length + tareasDelDia(m, s, hoy).length);
  return {
    completadas: hechas.length,
    meta,
    faltan: Math.max(0, meta - hechas.length),
    porcentaje: Math.round((hechas.length / meta) * 100),
    evidencia: hechas.map((t) => ({ titulo: t.confidencial ? "Tarea confidencial" : t.titulo, folio: t.folio, evidencia: t.confidencial ? null : t.evidencia })),
  };
}

// ── Captura diaria ──────────────────────────────────────────────────────────

export type AccionCaptura = "atender_whatsapp" | "importar_chat" | "casos_sin_siguiente" | "registrar_cotizacion" | "registrar_estudio" | "bitacora";
export type ItemCaptura = { clave: string; titulo: string; tipo: TipoTrabajo; accion: AccionCaptura };

/** Tipo de trabajo con que se registra la captura de cada área (no confidencial). */
const TIPO_DEL_AREA: Partial<Record<Area, TipoTrabajo>> = {
  seguimiento: "seguimiento",
  agenda: "agenda",
  cotizaciones: "cotizacion",
  administracion: "administracion_apoyo",
  datos: "datos",
};

/**
 * Meta mínima de captura por área: seguimiento y agenda (WhatsApp) dejan como
 * caso, con siguiente paso, a todo paciente que escribió; cotizaciones registra
 * toda cotización y estudio pedido.
 */
const CAPTURA_DEL_AREA: Partial<Record<Area, Array<Omit<ItemCaptura, "tipo">>>> = {
  agenda: [
    { clave: "whatsapp_hoy", titulo: "Registrar como caso, con siguiente paso, a cada paciente que escribió hoy por WhatsApp", accion: "atender_whatsapp" },
    { clave: "whatsapp_ayer", titulo: "Registrar los pacientes que atendiste ayer por WhatsApp", accion: "atender_whatsapp" },
    { clave: "importar_hoy", titulo: "Importar los chats de WhatsApp del día", accion: "importar_chat" },
  ],
  seguimiento: [
    { clave: "whatsapp_hoy", titulo: "Registrar como caso, con siguiente paso, a cada paciente que escribió hoy por WhatsApp", accion: "atender_whatsapp" },
    { clave: "whatsapp_ayer", titulo: "Registrar los pacientes que atendiste ayer por WhatsApp", accion: "atender_whatsapp" },
    { clave: "importar_hoy", titulo: "Importar los chats de WhatsApp del día", accion: "importar_chat" },
  ],
  cotizaciones: [
    { clave: "cotizaciones", titulo: "Registrar cada cotización pedida hoy (folio, monto y vigencia)", accion: "registrar_cotizacion" },
    { clave: "estudios", titulo: "Registrar cada estudio pedido hoy (tipo, laboratorio y fecha prometida)", accion: "registrar_estudio" },
  ],
};

/** Lo que falta capturar hoy, en orden: primero lo de su área, luego lo común. */
export function planCaptura(m: Miembro, s: Snapshot): ItemCaptura[] {
  const area = m.areas.find((a) => TIPO_DEL_AREA[a]) ?? null;
  if (!area || !aplicaCaptura(m)) return [];
  const tipo = TIPO_DEL_AREA[area]!;
  const propios = m.areas.flatMap((a) => (CAPTURA_DEL_AREA[a] ?? []).map((i) => ({ ...i, tipo: TIPO_DEL_AREA[a] ?? tipo })));
  const sinSiguiente = s.casos.filter((c) => c.abierto && !c.nextAction && (c.ownerId === m.id || c.coordinadorId === m.id || c.ownerId == null)).length;
  const comunes: ItemCaptura[] = [
    ...(sinSiguiente ? [{ clave: "sin_siguiente", titulo: `Definir el siguiente paso de los casos que no lo tienen (${sinSiguiente})`, tipo, accion: "casos_sin_siguiente" as const }] : []),
    { clave: "bitacora", titulo: "Registrar en la bitácora lo que avanzaste hoy en tus casos", tipo, accion: "bitacora" },
  ];
  const vistos = new Set<string>();
  return [...propios, ...comunes].filter((i) => (vistos.has(i.clave) ? false : (vistos.add(i.clave), true)));
}

export const opKeyCaptura = (clave: string, m: Miembro, hoy: string) => `captura:${clave}:${m.documentId}:${hoy}`;

/** Botón con que se hace cada captura en el panel. */
export const ACCION_DE_CAPTURA: Record<string, AccionCaptura> = {
  whatsapp_hoy: "atender_whatsapp",
  whatsapp_ayer: "atender_whatsapp",
  importar_hoy: "importar_chat",
  cotizaciones: "registrar_cotizacion",
  estudios: "registrar_estudio",
  sin_siguiente: "casos_sin_siguiente",
  bitacora: "bitacora",
};

/** Escalamientos que le llegan a alguien: triage de WhatsApp, decisiones y urgencias, cirugías en riesgo. */
export const esEscalamiento = (t: { origen: string | null; tipo: string; prioridad: string; titulo: string }) =>
  t.origen === "whatsapp" || t.origen === "escalamiento" || ["decision_clinica", "decision_direccion"].includes(t.tipo) || /^Cirugía en riesgo/.test(t.titulo);

/** Lo que merece notificación del navegador: urgente o escalamiento. */
export const esUrgente = (t: { origen: string | null; tipo: string; prioridad: string; titulo: string }) => t.prioridad === "urgente" || esEscalamiento(t);

/** Clave de captura de una tarea (de su opKey), o null si no es de captura. */
export function claveCaptura(opKey: string | null | undefined): string | null {
  const r = /^captura:([a-z_]+):/.exec(opKey ?? "");
  return r ? r[1] : null;
}

/** Capturas que hay que crear para llegar a 5 pendientes (sin repetir las de hoy, abiertas o hechas). */
export function capturasPorCrear(m: Miembro, s: Snapshot, hoy: string, ahora: Date): ItemCaptura[] {
  if (!aplicaCaptura(m) || !dentroDeHorario(m, ahora)) return [];
  const faltan = MIN_PENDIENTES - tareasDelDia(m, s, hoy).length;
  if (faltan <= 0) return [];
  const yaHoy = new Set(s.tareas.filter((t) => t.opKey?.startsWith("captura:") && t.opKey.endsWith(`:${m.documentId}:${hoy}`)).map((t) => claveCaptura(t.opKey)));
  return planCaptura(m, s).filter((i) => !yaHoy.has(i.clave)).slice(0, faltan);
}

// ── Supervisión (Rosa) y dirección ──────────────────────────────────────────

export type PendienteRosa = {
  persona: string;
  motivo: string;
  minutos?: number;
  siguiente?: string | null;
  clase?: "sin_avance" | "falta_captura" | "vencidos" | "sin_registro";
};

/** Registros que la rutina de cada integrante espera (documento de rutinas individuales). */
export type RutinaEsperada = { persona: string | null; registros: string[] };

const ORDEN_CLASE: Record<string, number> = { sin_avance: 0, vencidos: 1, sin_registro: 2, falta_captura: 3 };

/**
 * En vivo, para control (seguimiento diario del equipo): 3 h sin avance en
 * jornada, compromisos vencidos, y al terminar la jornada lo que su rutina
 * pide registrar y no registró (o nada en absoluto: falta de captura).
 */
export function listaRosa(equipo: Miembro[], s: Snapshot, hoy: string, ahora: Date, rutinas: RutinaEsperada[] = []): PendienteRosa[] {
  const r: PendienteRosa[] = [];
  for (const m of equipo.filter(aplicaCaptura)) {
    const min = minutosSinAvance(m, s, hoy, ahora);
    const falta = faltaDeCaptura(m, s, hoy, ahora);
    if (min != null && min >= ROSA_SIN_AVANCE_MIN) {
      const sig = siguienteTarea(m, s, hoy);
      r.push({ persona: m.nombre, motivo: `${Math.floor(min / 60)} h ${min % 60} min sin avance`, minutos: min, siguiente: sig ? textoCorto(sig) : null, clase: "sin_avance" });
    } else if (falta) {
      r.push({ persona: m.nombre, motivo: "Terminó su jornada sin registrar nada (falta de captura)", clase: "falta_captura" });
    }
    const vencidas = s.tareas.filter((t) => t.responsableId === m.id && abierta(t) && t.vencimiento && t.vencimiento < hoy).length;
    if (vencidas) r.push({ persona: m.nombre, motivo: `${vencidas} compromiso${vencidas === 1 ? "" : "s"} vencido${vencidas === 1 ? "" : "s"}`, clase: "vencidos" });
    // Con varios perfiles, lo que piden todos.
    const esperados = [...new Set(rutinas.filter((x) => x.persona === m.documentId).flatMap((x) => x.registros))];
    if (!falta && esperados.length && aMinutos(horaLocal(ahora)) > aMinutos(m.fin)) {
      const hechos = new Set(s.actividades.filter((a) => a.autorId === m.id && a.tipoRegistro && (a.dia ?? diaLocal(a.fecha)) === hoy).map((a) => a.tipoRegistro));
      const faltan = esperados.filter((t) => !hechos.has(t));
      if (faltan.length) r.push({ persona: m.nombre, motivo: `Sin registro de: ${faltan.map(etiquetaRegistro).join(", ")}`, clase: "sin_registro" });
    }
  }
  // Primero quien lleva más tiempo sin avance; luego vencidos, registros que faltan y jornadas sin registro.
  return r.sort((a, b) => (b.minutos ?? -1) - (a.minutos ?? -1) || (ORDEN_CLASE[a.clase ?? ""] ?? 9) - (ORDEN_CLASE[b.clase ?? ""] ?? 9));
}

export const textoCorto = (t: TareaOp) =>
  t.confidencial ? "Tarea confidencial" : enCorreo() ? tareaEnCorreo(t) : t.folio && !t.titulo.includes(t.folio) ? `${t.folio}: ${t.titulo}` : t.titulo;

export type Cumplimiento = Avance & { persona: string; registros: number; faltaCaptura: boolean };

export function cumplimientoPorPersona(equipo: Miembro[], s: Snapshot, hoy: string, ahora: Date): Cumplimiento[] {
  return equipo
    .filter(aplicaCaptura)
    .map((m) => ({ persona: m.nombre, ...avanceDelDia(m, s, hoy), registros: registrosDelDia(m, s, hoy), faltaCaptura: faltaDeCaptura(m, s, hoy, ahora) }))
    .sort((a, b) => a.porcentaje - b.porcentaje);
}

const CANAL: Record<string, string> = { whatsapp: "WhatsApp", phone: "Llamada", web: "Página web", in_person: "En persona" };

/**
 * Contactos registrados hoy por persona y por canal. Quién lo registró: el
 * autor del alta en la bitácora (asistente o chat importado); si no, el
 * coordinador o el responsable del caso.
 */
export function contactosDelDia(equipo: Miembro[], s: Snapshot, hoy: string) {
  const nombre = (id: number | null) => (id == null ? "Sin registrar quién" : (equipo.find((m) => m.id === id)?.nombre ?? "Fuera del equipo"));
  const autorAlta = new Map<string, number | null>();
  for (const a of s.actividades) if (a.cambios?.alta && !autorAlta.has(a.casoDocumentId)) autorAlta.set(a.casoDocumentId, a.autorId);
  const porPersona = new Map<string, Record<string, number>>();
  const porCanal: Record<string, number> = {};
  const nuevos = s.casos.filter((c) => diaLocal(c.createdAt) === hoy);
  for (const c of nuevos) {
    const quien = nombre(autorAlta.get(c.documentId) ?? c.coordinadorId ?? c.ownerId);
    const canal = c.channel ? (CANAL[c.channel] ?? c.channel) : "Sin canal";
    const fila = porPersona.get(quien) ?? {};
    fila[canal] = (fila[canal] ?? 0) + 1;
    porPersona.set(quien, fila);
    porCanal[canal] = (porCanal[canal] ?? 0) + 1;
  }
  return {
    total: nuevos.length,
    porCanal,
    porPersona: [...porPersona.entries()].map(([persona, canales]) => ({ persona, total: Object.values(canales).reduce((x, y) => x + y, 0), canales })),
  };
}

/** Casos abiertos sin ningún movimiento hoy (ni bitácora ni cambios), solo folios. */
export function casosSinMovimiento(s: Snapshot, hoy: string) {
  const conActividad = new Set(s.actividades.filter((a) => diaLocal(a.fecha) === hoy).map((a) => a.casoDocumentId));
  return s.casos
    .filter((c) => c.abierto && !conActividad.has(c.documentId) && diaLocal(c.updatedAt) < hoy && diaLocal(c.createdAt) < hoy)
    .map((c) => ({ documentId: c.documentId, folio: c.folio }));
}
