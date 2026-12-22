/**
 * La semana de dirección, cada domingo (21-dic-2026, Dr. Parra: «los domingos,
 * para el Dr. Parra y la Dra. Calleros, que les vaya dando el insight de lo que
 * tienen que hacer en la semana»). Va a quien tiene nivel `direccion` o
 * `direccion_medica` (por nivel, nunca por nombre).
 *
 * 1. Hechos, sin IA: cómo cerró la semana contra la anterior (casos nuevos,
 *    consultas, cirugías hechas, tareas cerradas, vencidas abiertas), lo que
 *    viene en los próximos 7 días (cirugías y las que no tienen fecha
 *    confirmada, requisitos de proyecto que vencen), decisiones que le esperan,
 *    a cuántas personas hay que pedirles algo (que-pedir.ts) y lo de cada punto.
 * 2. Lectura: una llamada al modelo (la misma del planeador) convierte esos
 *    hechos en una frase y 3 prioridades con quién y por qué. Si el modelo
 *    falla, tarda o no hay clave, las prioridades salen de reglas: el correo
 *    sale igual.
 *
 * Privacidad: de un caso solo el folio; nada clínico ni nombres de pacientes;
 * sin montos (va también a dirección médica). Domingo a las 18:00
 * (`DOMINGO_HORA`), con OPERACION_CRON; a mano: POST /operacion/rutinas/domingo.
 */

import { cargarContradicciones, hechosDeOperacion, type Contradiccion } from "./contradicciones";
import { diaLocal, hoyLocal, sumarDias } from "../../case/utils/fechas";
import { cargarEquipoConDireccion, type Miembro } from "./equipo";
import { entregar } from "./entregar";
import { quienTeEspera } from "./decisiones";
import { pedirJsonOSimular, type Simulacion } from "./modelo";
import { cargarDatosPuntos, leerPuntos, resumenPunto } from "./puntos";
import { leerAjustes } from "./ajustes";
import { quePedir } from "./que-pedir";
import type { Item, Reporte } from "./rutinas";
import { cargarSnapshot, type Snapshot } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";
import { diasAtraso } from "./vencidos";
import { esAutomatica } from "./atrasadas";

type Par = { semana: number; anterior: number };
export type Prioridad = { que: string; porque: string; quien: string };
export type HechosDomingo = {
  lector: string;
  semana: { desde: string; hasta: string };
  cierre: { casosNuevos: Par; consultas: Par; cirugiasHechas: Par; tareasCerradas: Par; vencidasAbiertas: number };
  viene: { cirugias: number; sinConfirmar: string[]; requisitos: Array<{ titulo: string; vence: string }> };
  decisiones: { total: number; top: string[] };
  pedir: { personas: number; pedidos: number; mas: Array<{ persona: string; cuantos: number }> };
  puntos: string[];
  /** Lo que el sistema cree y ya no es cierto (contradicciones.ts): mandan sobre el contexto. */
  contradicciones?: string[];
};

const abierta = (estado: string) => (ESTADOS_ABIERTOS as readonly string[]).includes(estado);
const flecha = (p: Par) => `${p.semana} (antes ${p.anterior})`;

export function hechosDomingo(
  lector: Miembro,
  s: Snapshot,
  equipo: Miembro[],
  hoy: string,
  ahora: Date,
  extra: { consultas: string[]; puntos: string[]; contradicciones?: string[] } = { consultas: [], puntos: [] },
): HechosDomingo {
  const desde = sumarDias(hoy, -6);
  const desdeAnt = sumarDias(hoy, -13);
  const par = (fechas: Array<string | null | undefined>): Par => {
    const d = fechas.filter(Boolean).map((f) => diaLocal(f!));
    return { semana: d.filter((x) => x >= desde && x <= hoy).length, anterior: d.filter((x) => x >= desdeAnt && x < desde).length };
  };
  const manana = sumarDias(hoy, 1);
  const fin = sumarDias(hoy, 7);
  const proximas = s.casos.filter((c) => c.abierto && c.surgeryDate && diaLocal(c.surgeryDate) >= manana && diaLocal(c.surgeryDate) <= fin);
  const d = quienTeEspera(lector, s, equipo, hoy, ahora);
  const pedir = quePedir(s, equipo.filter((m) => m.id !== lector.id), hoy);
  return {
    lector: lector.nombre,
    semana: { desde: manana, hasta: fin },
    cierre: {
      casosNuevos: par(s.casos.map((c) => c.createdAt)),
      consultas: par(extra.consultas),
      cirugiasHechas: par(s.casos.filter((c) => c.estado !== "closed_lost" && c.surgeryDate && diaLocal(c.surgeryDate) <= hoy).map((c) => c.surgeryDate)),
      tareasCerradas: par(s.tareas.filter((t) => t.estado === "hecha").map((t) => t.completadaEn)),
      // Solo trabajo de personas: los avisos del sistema no son atrasadas de nadie (atrasadas.ts).
      vencidasAbiertas: s.tareas.filter((t) => abierta(t.estado) && diasAtraso(t, hoy) > 0 && !esAutomatica(t)).length,
    },
    viene: {
      cirugias: proximas.length,
      sinConfirmar: proximas.filter((c) => !c.surgeryDateConfirmed).map((c) => c.folio),
      requisitos: s.tareas
        .filter((t) => t.proyecto && abierta(t.estado) && t.vencimiento && t.vencimiento >= manana && t.vencimiento <= fin && (!t.confidencial || lector.veConfidencial))
        .slice(0, 6)
        .map((t) => ({ titulo: t.titulo.replace(/\s+/g, " ").slice(0, 100), vence: t.vencimiento! })),
    },
    decisiones: { total: d.total, top: d.items.slice(0, 3).map((x) => `${x.que}${x.folio ? ` (${x.folio})` : ""}${x.dias ? `, espera hace ${x.dias} días` : ""}`) },
    pedir: { personas: pedir.length, pedidos: pedir.reduce((a, x) => a + x.pedidos.length, 0), mas: pedir.slice(0, 3).map((x) => ({ persona: x.persona, cuantos: x.pedidos.length })) },
    puntos: extra.puntos,
    contradicciones: extra.contradicciones ?? [],
  };
}

/** Sin modelo: las 3 prioridades por reglas, en orden de lo que más destraba. */
export function prioridadesRespaldo(h: HechosDomingo): Prioridad[] {
  const p: Prioridad[] = [];
  if (h.decisiones.total) p.push({ que: `Resuelve las ${h.decisiones.total} decisiones que te esperan, empezando por: ${h.decisiones.top[0] ?? "la más antigua"}.`, porque: "mientras no decides, alguien del equipo está detenido", quien: "Tú" });
  if (h.viene.sinConfirmar.length) p.push({ que: `Confirma fecha de cirugía de ${h.viene.sinConfirmar.join(", ")}.`, porque: `operan esta semana y la fecha no está confirmada`, quien: "Coordinación" });
  if (h.pedir.personas) p.push({ que: `El lunes manda a cada quien lo que hay que pedirle (${h.pedir.mas.map((x) => `${x.persona}: ${x.cuantos}`).join(", ")}).`, porque: `${h.pedir.pedidos} cosas sin registro o inconsistentes en ${h.pedir.personas} personas`, quien: "Tú o supervisión" });
  if (h.viene.requisitos.length) p.push({ que: `Asegura los requisitos que vencen: ${h.viene.requisitos.slice(0, 2).map((r) => r.titulo).join("; ")}.`, porque: "vencen esta semana", quien: "Responsable del proyecto" });
  if (h.cierre.casosNuevos.semana < h.cierre.casosNuevos.anterior) p.push({ que: "Revisa qué pasó con la entrada de pacientes y empuja campañas o médicos que refieren.", porque: `casos nuevos ${flecha(h.cierre.casosNuevos)}`, quien: "Comercial" });
  if (!p.length) p.push({ que: "Semana sin pendientes de dirección: dedica el tiempo a crecer (médicos nuevos, puntos, campañas).", porque: "no hay decisiones, cirugías por confirmar ni inconsistencias", quien: "Tú" });
  return p.slice(0, 3);
}

const SISTEMA = `Eres el asistente de dirección de Lymbika (coordinación de cirugías, consultas y farmacias en Ciudad Juárez y Chihuahua). Cada domingo lees los hechos de la semana y dices a dirección qué hacer en la semana que entra.
Reglas: usa solo los hechos que te dan, sin inventar cifras ni nombres; de un caso solo el folio; nada clínico (no diagnostiques ni sugieras tratamientos); sin dinero. Si "contradicciones" dice que algo YA OPERA, no lo propongas como decisión pendiente; lo desactualizado se actualiza (lo regulatorio lo confirma su responsable). Escribe en español de México, directo y cálido, sin rodeos.
Devuelve: "frase" (una línea: cómo cerró la semana y qué es lo más importante de la que entra) y "prioridades": exactamente 3, cada una con "que" (acción concreta, con folio o persona si aplica), "porque" (el dato que la justifica) y "quien" (quién la ejecuta: el lector, una persona del equipo o un área). Ordénalas por lo que más destraba.`;

const ESQUEMA = {
  type: "object",
  additionalProperties: false,
  required: ["frase", "prioridades"],
  properties: {
    frase: { type: "string" },
    prioridades: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["que", "porque", "quien"], properties: { que: { type: "string" }, porque: { type: "string" }, quien: { type: "string" } } },
    },
  },
};

const corto = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
/** Un teléfono (10+ dígitos seguidos) no tiene por qué salir del modelo: se descarta la respuesta. */
const traeTelefono = (t: string) => /\d[\d\s-]{8,}\d/.test(t.replace(/\d{4}-\d{2}-\d{2}/g, ""));

/** Valida lo que devolvió el modelo; null si no sirve (y se usan las reglas). */
export function validarLectura(datos: unknown): { frase: string; prioridades: Prioridad[] } | null {
  const d = datos as any;
  const frase = corto(d?.frase, 300);
  const prioridades: Prioridad[] = Array.isArray(d?.prioridades)
    ? d.prioridades.slice(0, 3).map((x: any) => ({ que: corto(x?.que, 220), porque: corto(x?.porque, 160), quien: corto(x?.quien, 60) })).filter((x: Prioridad) => x.que && x.porque)
    : [];
  if (!frase || !prioridades.length) return null;
  if ([frase, ...prioridades.flatMap((x) => [x.que, x.porque, x.quien])].some(traeTelefono)) return null;
  return { frase, prioridades };
}

function fraseRespaldo(h: HechosDomingo) {
  return `Cerró la semana con ${h.cierre.casosNuevos.semana} casos nuevos, ${h.cierre.consultas.semana} consultas y ${h.cierre.tareasCerradas.semana} tareas cerradas; vienen ${h.viene.cirugias} cirugías.`;
}

export function reporteDomingo(h: HechosDomingo, lectura: { frase: string; prioridades: Prioridad[] } | null): Reporte {
  const l = lectura ?? { frase: fraseRespaldo(h), prioridades: prioridadesRespaldo(h) };
  const items: Item[] = l.prioridades.map((p) => ({ texto: `${p.que} (${p.quien})`, siguientePaso: p.porque, impacto: 0 }) as Item);
  const cierre = [
    `Casos nuevos: ${flecha(h.cierre.casosNuevos)}`,
    `Consultas: ${flecha(h.cierre.consultas)}`,
    `Cirugías hechas: ${flecha(h.cierre.cirugiasHechas)}`,
    `Tareas cerradas: ${flecha(h.cierre.tareasCerradas)} · vencidas abiertas: ${h.cierre.vencidasAbiertas}`,
  ];
  const viene = [
    `Cirugías del ${h.semana.desde} al ${h.semana.hasta}: ${h.viene.cirugias}${h.viene.sinConfirmar.length ? ` (sin fecha confirmada: ${h.viene.sinConfirmar.join(", ")})` : ""}`,
    ...h.viene.requisitos.map((r) => `Vence ${r.vence}: ${r.titulo}`),
    h.decisiones.total ? `Te esperan ${h.decisiones.total} decisiones` : "Nadie espera una decisión tuya",
    h.pedir.personas ? `Hay algo que pedirle a ${h.pedir.personas} ${h.pedir.personas === 1 ? "persona" : "personas"} (${h.pedir.pedidos} en total)` : "Sin inconsistencias del equipo",
    ...h.puntos,
    ...(h.contradicciones ?? []),
  ];
  return {
    titulo: `Tu semana · ${h.semana.desde}`,
    items,
    notas: [l.frase],
    datos: { frase: l.frase, cierre, viene, conModelo: Boolean(lectura) },
  };
}

/** Lo que sale de cada punto en una línea (consultas y, si toca, pedidos de resurtido). */
/** Una línea por farmacia que ya opera y lo que quedó desactualizado de su apertura. */
function lineasContradicciones(cs: Contradiccion[]): string[] {
  const out = hechosDeOperacion(cs);
  for (const c of cs) out.push(`Desactualizado (${c.item.fuente}${c.item.regulatorio ? ", regulatorio: no se cierra por ventas" : ""}): «${c.item.titulo}»`);
  return out.slice(0, 12);
}

function lineasPuntos(r: ReturnType<typeof resumenPunto>[]): string[] {
  return r.map((x) => {
    const partes = [`consultas ${x.consultas.semana} (antes ${x.consultas.anterior})`, `prospectos abiertos ${x.casos.abiertos}`];
    if (x.resurtido) partes.push(`pedidos de resurtido ${x.resurtido.pedidos.semana} (antes ${x.resurtido.pedidos.anterior})`);
    return `${x.punto}: ${partes.join(", ")}`;
  });
}

export const horaDomingo = () => (/^\d{1,2}:\d{2}$/.test(process.env.DOMINGO_HORA?.trim() ?? "") ? process.env.DOMINGO_HORA!.trim() : "18:00");

export async function ejecutarDomingo(strapi: any, opciones: { ahora?: Date; repetir?: boolean; soloUserId?: number | null; simular?: Simulacion | null } = {}) {
  const ahora = opciones.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  const [equipo, s, ajustes] = await Promise.all([cargarEquipoConDireccion(strapi), cargarSnapshot(strapi, hoy), leerAjustes(strapi)]);
  const puntos = leerPuntos(ajustes.puntos);
  const datos = await cargarDatosPuntos(strapi, hoy, s).catch(() => null);
  const extra = {
    consultas: datos?.consultas.map((c) => c.fecha) ?? [],
    puntos: datos && puntos.length ? lineasPuntos(puntos.map((p) => resumenPunto(p, datos, hoy))) : [],
    contradicciones: lineasContradicciones(await cargarContradicciones(strapi, s.tareas, hoy, true)),
  };
  const lectores = equipo.filter((m) => ["direccion", "direccion_medica"].includes(m.nivel) && (!opciones.soloUserId || m.id === opciones.soloUserId));
  const resultados: Array<{ persona: string; entregada: boolean; conModelo: boolean; correo?: string }> = [];
  for (const m of lectores) {
    const h = hechosDomingo(m, s, equipo, hoy, ahora, extra);
    let lectura: ReturnType<typeof validarLectura> = null;
    try {
      const r = await pedirJsonOSimular(opciones.simular, () => ({ frase: "Semana de prueba.", prioridades: prioridadesRespaldo(h) }), SISTEMA, JSON.stringify(h), ESQUEMA);
      lectura = validarLectura(r.datos);
    } catch (error: any) {
      strapi.log.warn(`[domingo] sin lectura del modelo para ${m.documentId}: ${error.message}`);
    }
    const reporte = reporteDomingo(h, lectura);
    const base = `domingo:${m.documentId}:${hoy}`;
    const r = await entregar(strapi, m, "semana", hoy, reporte, opciones.repetir ? `${base}:manual:${ahora.getTime()}` : base, reporte);
    resultados.push({ persona: m.nombre, entregada: r.creada, conModelo: Boolean(lectura), correo: r.correo });
  }
  return { fecha: hoy, resultados };
}
