/**
 * Correo de las 8:00 (Parte B, dic-2026; antes 7:30, el 21-dic el Dr. Parra lo
 * pidió «a las 8 a todos, a sus correos»): a cada persona del equipo, y también
 * a dirección, antes de empezar, un solo correo con
 *   1. sus 5 tareas, cada una con folio y botón;
 *   2. cómo le fue ayer (último día hábil): tareas cerradas y registros;
 *   3. una meta semanal de crecimiento que sube poco a poco;
 *   4. a dirección, además: cuántas decisiones le esperan y, los lunes, a
 *      cuántas personas hay que pedirles algo (que-pedir.ts).
 * El botón «Empezar» abre Lymbika IA y arranca solo el día (?empezar=1): el
 * asistente ya trae lo de hoy preparado y la persona solo aprueba y manda.
 *
 * Reutiliza lo que ya existía: el reloj de rutinas (opKey por persona y día,
 * días hábiles, reintentos), `entregar` (panel + correo, interruptores de
 * correo) y las tareas del snapshot. Quien recibe este correo ya no recibe
 * el brief por correo (queda en su panel): un correo en la mañana, no dos.
 *
 * Metas: solo registros, seguimientos, prospectos y brochures (lista
 * cerrada). Nunca metas de indicación quirúrgica, cirugías, cierres ni
 * nada que empuje una decisión clínica: el número que crece es trabajo del
 * equipo, no pacientes operados.
 *
 * Privacidad (C10): folio y conteos. El título libre de una tarea solo va si
 * no es de un caso ni confidencial (trabajo entre el equipo, sin paciente).
 */

import { diaLocal, sumarDias } from "../../case/utils/fechas";
import { aMinutos, type Miembro } from "./equipo";
import { abierta, aplicaCaptura, porPrioridad } from "./jornada";
import type { Item, Reporte } from "./rutinas";
import type { Snapshot, TareaOp } from "./snapshot";
import { diasAtraso, textoDias } from "./vencidos";

// ── Cuándo y a quién ────────────────────────────────────────────────────────

export const HORA_MANANA = "08:00";

/** Hora del correo (OPERACION_CORREO_MANANA, "08:00" por defecto); "off" lo apaga y vuelve el brief por correo. */
export function horaManana(valor = process.env.OPERACION_CORREO_MANANA): number | null {
  const v = (valor ?? HORA_MANANA).trim().toLowerCase();
  if (["off", "false", "0", "no"].includes(v)) return null;
  return /^\d{1,2}:\d{2}$/.test(v) ? aMinutos(v.padStart(5, "0")) : aMinutos(HORA_MANANA);
}

/**
 * Lo recibe todo el equipo con jornada y dirección (aunque no tenga jornada),
 * a la misma hora: es lo que leen al llegar (pedido expreso; excepción a
 * "solo dentro de su horario"). Quien lo recibe ya no recibe el brief por
 * correo (queda en su panel): un correo en la mañana, no dos. Los doctores
 * no son del equipo y no salen en `cargarEquipo`.
 */
export function recibeCorreoManana(m: Miembro, valor = process.env.OPERACION_CORREO_MANANA): boolean {
  return horaManana(valor) !== null && (m.horasJornada > 0 || m.nivel === "direccion" || m.nivel === "direccion_medica");
}

// ── Registros (con cantidad y brochure, que el snapshot no trae) ────────────

export type RegistroDia = { autorId: number | null; tipo: string; dia: string; cantidad: number; brochure: boolean };

/** Registros diarios desde `desde` (YYYY-MM-DD). Solo tipo, día, cantidad y si hubo brochure. */
export async function cargarRegistros(strapi: any, desde: string): Promise<RegistroDia[]> {
  const filas = await strapi.db.query("api::actividad.actividad").findMany({
    where: { tipoRegistro: { $notNull: true }, dia: { $gte: desde } },
    select: ["tipoRegistro", "dia", "cantidad", "datos"],
    populate: { autor: { select: ["id"] } },
  });
  return filas.map((f: any) => ({
    autorId: f.autor?.id ?? null,
    tipo: String(f.tipoRegistro),
    dia: String(f.dia),
    cantidad: Number.isInteger(f.cantidad) && f.cantidad > 0 ? f.cantidad : 1,
    brochure: String(f.datos?.brochure ?? "").toLowerCase() === "si",
  }));
}

// ── Semanas ─────────────────────────────────────────────────────────────────

/** Lunes de la semana de `dia` (YYYY-MM-DD). */
export function lunesDe(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return sumarDias(dia, -((d + 6) % 7));
}

// ── Metas semanales ─────────────────────────────────────────────────────────

/** Lista cerrada. Nada de cirugías ni indicación quirúrgica (ver encabezado). */
export const METRICAS = ["registros", "seguimientos", "prospectos", "brochures"] as const;
export type Metrica = (typeof METRICAS)[number];

const NOMBRE_METRICA: Record<Metrica, string> = {
  registros: "Registros",
  seguimientos: "Seguimientos",
  prospectos: "Prospectos",
  brochures: "Brochures entregados",
};

/** Cuánto hizo la persona de cada métrica entre desde y hasta (incluidos). */
export function conteo(m: Miembro, s: Snapshot, regs: RegistroDia[], desde: string, hasta: string): Record<Metrica, number> {
  const mios = regs.filter((r) => r.autorId === m.id && r.dia >= desde && r.dia <= hasta);
  const seguimientos = s.tareas.filter(
    (t) => t.responsableId === m.id && t.estado === "hecha" && t.tipo === "seguimiento" && t.completadaEn && diaLocal(t.completadaEn) >= desde && diaLocal(t.completadaEn) <= hasta,
  ).length;
  const prospecto = mios.filter((r) => r.tipo === "prospecto");
  return {
    registros: mios.length,
    seguimientos,
    prospectos: prospecto.reduce((n, r) => n + r.cantidad, 0),
    brochures: prospecto.filter((r) => r.brochure).reduce((n, r) => n + r.cantidad, 0),
  };
}

/**
 * Meta que sube poco a poco: ~10 % sobre el promedio de las 4 semanas
 * anteriores, y al menos uno más que ese promedio. Sin historial, no hay meta
 * (salvo registros para quien captura: uno por día hábil).
 */
export function metaSemanal(historial: number[], arranque: number | null = null): number | null {
  const prom = historial.length ? historial.reduce((a, b) => a + b, 0) / historial.length : 0;
  if (prom <= 0) return arranque;
  return Math.max(Math.ceil(prom * 1.1), Math.floor(prom) + 1);
}

/** ¿Se le pone esta meta a esta persona? Por su área, o porque ya lo hace. */
function aplicaMetrica(m: Miembro, metrica: Metrica, historial: number[]) {
  if (historial.some((n) => n > 0)) return true;
  if (metrica === "registros") return aplicaCaptura(m);
  if (metrica === "seguimientos") return m.areas.includes("seguimiento");
  return m.areas.includes("comercial");
}

export type MetaSemana = { metrica: Metrica; nombre: string; meta: number; llevas: number; semanaPasada: number };

export function metasDeLaSemana(m: Miembro, s: Snapshot, regs: RegistroDia[], hoy: string): MetaSemana[] {
  const lunes = lunesDe(hoy);
  // Hasta ayer: a las 7:30 todavía no hay nada de hoy.
  const llevas = lunes < hoy ? conteo(m, s, regs, lunes, sumarDias(hoy, -1)) : null;
  const semanas = [1, 2, 3, 4].map((k) => conteo(m, s, regs, sumarDias(lunes, -7 * k), sumarDias(lunes, -7 * k + 6)));
  const metas: MetaSemana[] = [];
  for (const metrica of METRICAS) {
    const historial = semanas.map((c) => c[metrica]);
    if (!aplicaMetrica(m, metrica, historial)) continue;
    const meta = metaSemanal(historial, metrica === "registros" ? 5 : 1);
    if (meta === null) continue;
    metas.push({ metrica, nombre: NOMBRE_METRICA[metrica], meta, llevas: llevas?.[metrica] ?? 0, semanaPasada: historial[0] });
  }
  return metas;
}

// ── Ayer ────────────────────────────────────────────────────────────────────

const PLURAL: Record<string, [string, string]> = {
  mensajes: ["registro de mensajes", "registros de mensajes"],
  consulta: ["consulta", "consultas"],
  estudio: ["estudio", "estudios"],
  cotizacion: ["cotización", "cotizaciones"],
  prospecto: ["prospecto", "prospectos"],
  solicitud_medico: ["solicitud de médico", "solicitudes de médicos"],
  farmacia: ["registro de farmacia", "registros de farmacia"],
  administrativa: ["registro administrativo", "registros administrativos"],
  entregable: ["entregable", "entregables"],
  compromiso: ["compromiso", "compromisos"],
  decision: ["decisión", "decisiones"],
  negociacion: ["negociación", "negociaciones"],
  incidencia: ["incidencia", "incidencias"],
  otro: ["otro", "otros"],
};
const plural = (n: number, tipo: string) => `${n} ${(PLURAL[tipo] ?? [tipo, tipo])[n === 1 ? 0 : 1]}`;

export type Ayer = { dia: string; tareas: number; registros: number; porTipo: Array<{ tipo: string; total: number }> };

export function comoTeFueAyer(m: Miembro, s: Snapshot, regs: RegistroDia[], ayer: string): Ayer {
  const tareas = s.tareas.filter((t) => t.responsableId === m.id && t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) === ayer).length;
  const mios = regs.filter((r) => r.autorId === m.id && r.dia === ayer);
  const porTipo = new Map<string, number>();
  for (const r of mios) porTipo.set(r.tipo, (porTipo.get(r.tipo) ?? 0) + r.cantidad);
  return {
    dia: ayer,
    tareas,
    registros: mios.length,
    porTipo: [...porTipo].map(([tipo, total]) => ({ tipo, total })).sort((a, b) => b.total - a.total),
  };
}

export function textoAyer(a: Ayer): string {
  if (!a.tareas && !a.registros) return "Ayer no quedó nada registrado. Hoy empieza por la primera tarea y registra al terminar.";
  const partes = [
    a.tareas ? `cerraste ${a.tareas} tarea${a.tareas === 1 ? "" : "s"}` : null,
    a.registros ? `dejaste ${a.registros} registro${a.registros === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  const detalle = a.porTipo.slice(0, 3).map((p) => plural(p.total, p.tipo));
  return `Ayer ${partes.join(" y ")}${detalle.length ? ` (${detalle.join(", ")})` : ""}.`;
}

// ── Las 5 tareas ────────────────────────────────────────────────────────────

const TIPO_TAREA: Record<string, string> = {
  seguimiento: "Seguimiento",
  cotizacion: "Cotización",
  estudio: "Estudio",
  logistica_quirurgica: "Logística de cirugía",
  agenda: "Agenda",
  cita_especialidad: "Cita de especialidad",
  farmacia: "Farmacia",
  comunidades: "Comunidades",
  administracion: "Administración",
  administracion_apoyo: "Apoyo administrativo",
  control: "Control",
  datos: "Datos",
  incidencia: "Incidencia",
  decision_clinica: "Decisión clínica",
  decision_direccion: "Decisión de dirección",
  comercial: "Comercial",
  regulatorio: "Regulatorio",
};

/** Vencidas primero (las más atrasadas arriba), luego las de hoy, luego por prioridad y fecha. */
export function cincoTareas(m: Miembro, s: Snapshot, hoy: string): TareaOp[] {
  const mias = s.tareas.filter((t) => t.responsableId === m.id && abierta(t));
  const grupo = (t: TareaOp) => (t.vencimiento && t.vencimiento < hoy ? 0 : t.vencimiento === hoy ? 1 : 2);
  return mias
    .sort((a, b) => grupo(a) - grupo(b) || (grupo(a) === 0 ? (a.vencimiento ?? "").localeCompare(b.vencimiento ?? "") : 0) || porPrioridad(a, b))
    .slice(0, 5);
}

/** "LYM-… · Seguimiento · vence hoy": folio y tipo; sin el título libre si es de un caso o confidencial (C10). */
export function textoTareaCorreo(t: TareaOp, hoy: string): string {
  const cuando = !t.vencimiento
    ? "sin fecha"
    : t.vencimiento < hoy
      ? `vencida, ${textoDias(diasAtraso(t, hoy))}`
      : t.vencimiento === hoy
        ? "vence hoy"
        : `vence ${t.vencimiento}`;
  const tipo = TIPO_TAREA[t.tipo] ?? "Tarea";
  if (t.confidencial) return `Tarea confidencial · ${cuando}`;
  if (t.folio) return `${t.folio} · ${tipo} · ${cuando}`;
  const titulo = t.titulo.trim().replace(/\s+/g, " ");
  return `${titulo.length > 60 ? `${titulo.slice(0, 57)}…` : titulo} · ${cuando}`;
}

// ── El reporte ──────────────────────────────────────────────────────────────

export type PlanDelDia = { linea: string; tareas: Array<{ titulo: string; criterio: string; documentId: string }> };
/** Solo para dirección: lo que le espera hoy, en números. */
export type ExtraLider = { decisiones: number; quePedir: number | null };

export function correoManana(m: Miembro, s: Snapshot, regs: RegistroDia[], hoy: string, ayer: string, plan: PlanDelDia | null = null, lider: ExtraLider | null = null): Reporte {
  const tareas = cincoTareas(m, s, hoy);
  const items: Item[] = tareas.map((t) => ({ texto: textoTareaCorreo(t, hoy), folio: t.folio, caso: t.confidencial ? null : t.casoDocumentId, tarea: t.documentId, impacto: 0 }));
  const a = comoTeFueAyer(m, s, regs, ayer);
  const metas = metasDeLaSemana(m, s, regs, hoy);
  const notas = [
    textoAyer(a),
    ...metas.map((x) => `Meta de la semana · ${x.nombre}: llevas ${x.llevas} de ${x.meta} (la semana pasada ${x.semanaPasada}).`),
  ];
  if (!tareas.length) notas.unshift("Hoy no tienes tareas abiertas en el sistema.");
  // Planeador (si corrió y salió bien): cómo va la empresa y su parte hoy. Si no, el correo es el de siempre.
  if (plan) notas.push(`Construir empresa: ${plan.linea}`, ...plan.tareas.map((t) => `· ${t.titulo} (terminado cuando: ${t.criterio})`));
  if (lider) notas.unshift(...textosLider(lider));
  return {
    titulo: `Tu día · ${hoy}`,
    items,
    notas,
    datos: { ayer: a, metas, tareas: tareas.length, ...(plan ? { plan } : {}), ...(lider ? { lider: textosLider(lider) } : {}) },
  };
}

/** Las líneas de dirección: decisiones que le esperan y, los lunes, a cuántos pedirles algo. */
export function textosLider(l: ExtraLider): string[] {
  const t = [l.decisiones ? `Te esperan ${l.decisiones} ${l.decisiones === 1 ? "decisión" : "decisiones"} del equipo.` : "Nadie espera una decisión tuya hoy."];
  if (l.quePedir) t.push(`Esta semana hay algo que pedirle a ${l.quePedir} ${l.quePedir === 1 ? "persona" : "personas"}: al empezar te dejo su WhatsApp listo.`);
  return t;
}
