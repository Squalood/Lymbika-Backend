/**
 * La semana de construir empresa (parte 3, dic-2026).
 *
 * - **Lunes 8:00, reparto:** el modelo propone a dirección cómo repartir la
 *   semana por persona y objetivo del contexto. Es una propuesta firmada
 *   (`firma` = huella de lo que se mostró): Aprobar, Editar o Rechazar en
 *   Configuración. Solo lo aprobado alimenta al planeador de cada día
 *   (`repartoDeLaSemana`); sin aprobación, el planeador decide solo con el
 *   contexto.
 * - **Viernes, WBR:** el WBR gana «Construir empresa» (tareas del planeador
 *   hechas, objetivos que avanzaron o se atrasaron; cuentas propias, sin
 *   modelo). Antes del WBR, el modelo propone 3 cambios; dirección aprueba o
 *   rechaza cada uno. Uno aprobado se vuelve un aprendizaje o una propuesta de
 *   cambio al contexto, que dirección todavía tiene que aceptar en la pestaña
 *   Contexto. Nada cambia el contexto solo.
 *
 * Igual que el planeador: sin datos de pacientes, sin metas clínicas, y si el
 * modelo falla no hay propuesta y todo lo demás sale como siempre.
 */

import crypto from "node:crypto";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { contextoVigente, objetivosDe, SECCIONES, seccionesPara, textoContexto, type ClaveSeccion, type Seccion } from "../../contexto-empresa/utils/contexto";
import { entregar, yaEntregada } from "./entregar";
import { aMinutos, cargarEquipo, diaSemanaLocal, horaLocal, type Miembro } from "./equipo";
import { lunesDe } from "./manana";
import { costoEstimadoUsd, ModeloNoDisponible, pedirJsonOSimular, type Simulacion, type UsoModelo } from "./modelo";
import { CLINICO, datoDePacienteSinFechas, fotoOperacion, nombresPacientes, norm, recibeReparto } from "./planeador";
import type { Item, Reporte } from "./rutinas";
import { cargarSnapshot, type Snapshot, type TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";

type Contexto = NonNullable<Awaited<ReturnType<typeof contextoVigente>>>;
const UID_ENTREGA = "api::entrega.entrega";

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const abierta = (t: TareaOp) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);
const prohibido = (t: string, nombres: readonly string[]) => (CLINICO.test(t) ? "meta clínica o de cirugía" : datoDePacienteSinFechas(t, nombres) ? "datos de pacientes" : null);
const firmar = (x: unknown) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);

/** Objetivos (rumbo y compromisos) que esta persona puede ver. */
export const objetivosVisibles = (contexto: Contexto, veConfidencial: boolean) => objetivosDe(seccionesPara(contexto.secciones, veConfidencial)).map((o) => o.texto);

// ── Avance por objetivo (WBR y reparto) ─────────────────────────────────────

export type AvanceObjetivo = { objetivo: string; hechas: number; abiertas: number; vencidas: number; estado: "avanzó" | "atrasado" | "sin movimiento" };

/**
 * Cómo va cada objetivo según las tareas del planeador ligadas a él: avanzó
 * si se cerró alguna desde `desde`; atrasado si tiene alguna vencida.
 */
export function avanceObjetivos(s: Snapshot, objetivos: readonly string[], desde: string, hoy: string): AvanceObjetivo[] {
  const del = s.tareas.filter((t) => t.origen === "planeador" && t.objetivo);
  return objetivos.map((objetivo) => {
    const mias = del.filter((t) => norm(t.objetivo!) === norm(objetivo));
    const hechas = mias.filter((t) => t.estado === "hecha" && t.completadaEn && t.completadaEn.slice(0, 10) >= desde).length;
    const abiertas = mias.filter(abierta);
    const vencidas = abiertas.filter((t) => t.vencimiento && t.vencimiento < hoy).length;
    return { objetivo, hechas, abiertas: abiertas.length, vencidas, estado: vencidas > 0 ? "atrasado" : hechas > 0 ? "avanzó" : "sin movimiento" };
  });
}

export type Construccion = {
  hechas: Array<{ titulo: string; objetivo: string }>;
  vencidas: number;
  avance: AvanceObjetivo[];
};

/** «Construir empresa» del WBR para quien lo lee: solo objetivos que puede ver. */
export function construccionSemana(s: Snapshot, objetivos: readonly string[], hoy: string): Construccion {
  const desde = sumarDias(hoy, -6);
  const visibles = new Set(objetivos.map(norm));
  const del = s.tareas.filter((t) => t.origen === "planeador" && t.objetivo && visibles.has(norm(t.objetivo)));
  return {
    hechas: del.filter((t) => t.estado === "hecha" && t.completadaEn && t.completadaEn.slice(0, 10) >= desde).map((t) => ({ titulo: t.titulo, objetivo: t.objetivo! })),
    vencidas: del.filter((t) => abierta(t) && t.vencimiento && t.vencimiento < hoy).length,
    avance: avanceObjetivos(s, objetivos, desde, hoy),
  };
}

/** Lo que el WBR agrega con la construcción y las propuestas del viernes. */
export function itemsConstruccion(c: Construccion, propuestas: PropuestaViernes[] = []): Item[] {
  const avanzaron = c.avance.filter((a) => a.estado === "avanzó");
  const atrasados = c.avance.filter((a) => a.estado === "atrasado");
  const items: Item[] = [
    {
      texto: `Construir empresa: ${c.hechas.length} tareas hechas, ${c.vencidas} vencidas. Avanzaron: ${avanzaron.map((a) => a.objetivo).join("; ") || "ninguno"}. Atrasados: ${atrasados.map((a) => a.objetivo).join("; ") || "ninguno"}.`,
      impacto: 60,
    },
  ];
  for (const p of propuestas) items.push({ texto: `Propuesta: ${p.texto}${p.tipo === "contexto" ? " (cambio al contexto)" : " (aprendizaje)"}`, impacto: 40, siguientePaso: "Aprobar o rechazar en Configuración → Semana" });
  return items;
}

// ── Reparto del lunes ───────────────────────────────────────────────────────

export const ESQUEMA_REPARTO = {
  type: "object",
  additionalProperties: false,
  required: ["resumen", "personas"],
  properties: {
    resumen: { type: "string", description: "2 o 3 líneas: cómo va cada objetivo y en qué se enfoca la semana." },
    personas: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["persona", "objetivos", "enfoque", "horas"],
        properties: {
          persona: { type: "string", description: "Nombre de la persona, tal cual la lista." },
          objetivos: { type: "array", items: { type: "string" }, description: "1 a 3 objetivos de los que esa persona puede recibir, copiados tal cual." },
          enfoque: { type: "string", description: "Una línea: qué debe quedar hecho esta semana (entregable o resultado)." },
          horas: { type: "number", description: "Horas de la semana para construir empresa (máximo las que tiene disponibles)." },
        },
      },
    },
  },
} as const;

export const SISTEMA_REPARTO = `Eres el planeador de Lymbika, un consultorio médico en Ciudad Juárez. Cada lunes propones a dirección cómo repartir la semana de construir empresa: qué objetivos del contexto lleva cada persona, en qué se enfoca y cuántas horas.

Reglas:
- Solo objetivos de la lista, copiados tal cual, y solo los que esa persona puede recibir.
- Horas: nunca más de las disponibles de la persona (la operación va primero).
- Trabajo de equipo: contactos, médicos, contratos, páginas, campañas, procesos, datos. Nunca metas de indicación quirúrgica ni presión sobre decisiones clínicas.
- Sin datos de pacientes (nombres, folios, teléfonos, diagnósticos).
- Prioriza lo atrasado y los compromisos con fecha cercana; reparte según las áreas de cada quien.
- Si un dato no está, no lo inventes.
- Español, concreto, sin adornos.`;

export type PersonaReparto = { personaId: number; documentId: string; nombre: string; objetivos: string[]; enfoque: string; horas: number };
export type Reparto = { semana: string; resumen: string; personas: PersonaReparto[]; descartadas: string[] };

/** Horas de la semana para construir empresa: la mitad de su jornada de 5 días. */
export const horasSemana = (m: Miembro) => Math.floor((m.horasJornada * 5) / 2);

export function textoReparto(equipo: Miembro[], s: Snapshot, contexto: Contexto, hoy: string): string {
  const objetivos = objetivosVisibles(contexto, true);
  const publicos = new Set(objetivosVisibles(contexto, false).map(norm));
  const avance = avanceObjetivos(s, objetivos, sumarDias(hoy, -7), hoy);
  return [
    `Semana del ${lunesDe(hoy)}.`,
    `# Contexto de empresa\n${textoContexto(contexto.secciones).slice(0, 40_000)}`,
    `# Objetivos (copia tal cual)\n${avance.map((a) => `- ${a.objetivo}${publicos.has(norm(a.objetivo)) ? "" : " [confidencial]"} · semana pasada: ${a.hechas} hechas, ${a.abiertas} abiertas, ${a.vencidas} vencidas`).join("\n")}`,
    `# Foto de la operación\n${Object.entries(fotoOperacion(s, hoy)).map(([k, v]) => `- ${k}: ${v}`).join("\n")}`,
    `# Equipo\n${equipo.map((m) => `- ${m.nombre} · áreas: ${m.areas.join(", ") || "sin área"} · ${horasSemana(m)} h disponibles · ${m.veConfidencial ? "puede recibir objetivos confidenciales" : "NO puede recibir objetivos [confidencial]"}`).join("\n")}`,
  ].join("\n\n");
}

/**
 * Valida el reparto contra el equipo y el contexto. Lanza si el resumen no
 * sirve; descarta personas u objetivos que no cumplen y dice por qué.
 */
export function validarReparto(datos: unknown, equipo: Miembro[], contexto: Contexto, semana: string, nombres: readonly string[] = []): Reparto {
  const d = datos as any;
  const resumen = texto(d?.resumen, 600);
  if (resumen.length < 10) throw new ModeloNoDisponible("Reparto sin resumen.");
  if (prohibido(resumen, nombres)) throw new ModeloNoDisponible("El resumen del reparto traía datos de pacientes o metas clínicas.");
  const descartadas: string[] = [];
  const personas: PersonaReparto[] = [];
  for (const p of Array.isArray(d?.personas) ? d.personas : []) {
    const nombre = texto(p?.persona, 120);
    const m = equipo.find((x) => norm(x.nombre) === norm(nombre));
    if (!m) {
      descartadas.push(`${nombre || "(sin nombre)"}: no está en el equipo`);
      continue;
    }
    const r = validarPersona(m, p, contexto, nombres);
    if (typeof r === "string") descartadas.push(`${m.nombre}: ${r}`);
    else if (personas.some((x) => x.personaId === m.id)) descartadas.push(`${m.nombre}: repetida`);
    else personas.push(r);
  }
  return { semana, resumen, personas, descartadas };
}

/** Una persona del reparto (del modelo o editada por dirección): el resultado o el motivo para descartarla. */
export function validarPersona(m: Miembro, p: any, contexto: Contexto, nombres: readonly string[] = []): PersonaReparto | string {
  const puede = new Map(objetivosVisibles(contexto, m.veConfidencial).map((o) => [norm(o), o]));
  const lista: unknown[] = Array.isArray(p?.objetivos) ? p.objetivos : [];
  const objetivos = [...new Set(lista.map((o) => puede.get(norm(String(o)))).filter((o): o is string => Boolean(o)))].slice(0, 3);
  if (!objetivos.length) return "sin objetivos que pueda recibir";
  const enfoque = texto(p?.enfoque, 300);
  if (enfoque.length < 10) return "sin enfoque";
  const motivo = prohibido(enfoque, nombres);
  if (motivo) return motivo;
  const horas = Math.round(Number(p?.horas) * 2) / 2;
  if (!Number.isFinite(horas) || horas <= 0 || horas > horasSemana(m)) return "no cabe en sus horas";
  return { personaId: m.id, documentId: m.documentId, nombre: m.nombre, objetivos, enfoque, horas };
}

export function repartoSimulado(equipo: Miembro[], contexto: Contexto) {
  return {
    resumen: "Reparto de prueba: cada quien avanza su primer objetivo visible.",
    personas: equipo
      .filter((m) => objetivosVisibles(contexto, m.veConfidencial).length && horasSemana(m) > 0)
      .map((m) => ({ persona: m.nombre, objetivos: [objetivosVisibles(contexto, m.veConfidencial)[0]], enfoque: "Dejar listo un entregable del objetivo", horas: Math.min(4, horasSemana(m)) })),
  };
}

const lineaPersona = (p: PersonaReparto, publicos: Set<string> | null) =>
  `${p.nombre}: ${p.objetivos.map((o) => (publicos && !publicos.has(norm(o)) ? "(objetivo confidencial)" : o)).join(" · ")} — ${p.enfoque} (~${p.horas} h)`;

/** Resumen de estrategia del lunes: cómo va cada objetivo la semana pasada (sin modelo). */
export function itemsAvance(avance: AvanceObjetivo[]): Item[] {
  const orden = { atrasado: 0, "sin movimiento": 1, "avanzó": 2 } as const;
  return [...avance]
    .sort((a, b) => orden[a.estado] - orden[b.estado])
    .map((a) => ({ texto: `Avance · ${a.objetivo}: ${a.estado} (${a.hechas} hechas, ${a.vencidas} vencidas, ${a.abiertas} abiertas)`, impacto: a.estado === "atrasado" ? 80 : a.estado === "sin movimiento" ? 60 : 30 }));
}

export function reporteReparto(r: Reparto, extra: Record<string, unknown>, lector: Miembro, contexto: Contexto, avance: AvanceObjetivo[] = []): Reporte {
  const publicos = lector.veConfidencial ? null : new Set(objetivosVisibles(contexto, false).map(norm));
  const visibles = publicos ? avance.filter((a) => publicos.has(norm(a.objetivo))) : avance;
  return {
    titulo: `Estrategia y reparto de la semana · ${r.semana}`,
    items: [
      ...itemsAvance(visibles),
      ...r.personas.map((p) => ({ texto: lineaPersona(p, publicos), impacto: 50, siguientePaso: "Aprobar, editar o rechazar en Configuración → Semana" })),
    ],
    notas: [r.resumen, "Hasta que apruebes el reparto, el planeador decide cada día solo con el contexto."],
    datos: { semana: r.semana, estado: "propuesta", resumen: r.resumen, personas: r.personas, descartadas: r.descartadas, avance: visibles, firma: firmar({ semana: r.semana, resumen: r.resumen, personas: r.personas }), ...extra },
  };
}

export type ResultadoSemana = { persona: string; entregada: boolean; motivo?: string; puntos?: number };

/** Ventana de una rutina de la semana: su día hábil, desde `desde` hasta las 13:00. */
function enVentana(ahora: Date, dia: number, desde: string, habiles: number[]) {
  const d = diaSemanaLocal(ahora);
  const minuto = aMinutos(horaLocal(ahora));
  return d === dia && habiles.includes(d) && minuto >= aMinutos(desde) && minuto < aMinutos("13:00");
}

/** Lunes 8:00: propuesta de reparto para dirección (nivel direccion). Una llamada al modelo por semana. */
export async function ejecutarReparto(
  strapi: any,
  o: { ahora?: Date; forzar?: boolean; soloUserId?: number | null; simular?: Simulacion | null; habiles?: number[] } = {},
): Promise<ResultadoSemana[]> {
  const ahora = o.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  if (!o.forzar && !enVentana(ahora, 1, "08:00", o.habiles ?? [1, 2, 3, 4, 5])) return [];
  const equipo = await cargarEquipo(strapi);
  const lectores = equipo.filter((m) => m.nivel === "direccion" && (!o.soloUserId || m.id === o.soloUserId));
  if (!lectores.length) return [];
  const semana = lunesDe(hoy);
  const pendientes = [];
  for (const m of lectores) if (!(await yaEntregada(strapi, `reparto:${m.documentId}:${semana}`))) pendientes.push(m);
  if (!pendientes.length) return lectores.map((m) => ({ persona: m.nombre, entregada: false, motivo: "ya propuesto esta semana" }));
  const contexto = await contextoVigente(strapi);
  if (!contexto) return pendientes.map((m) => ({ persona: m.nombre, entregada: false, motivo: "sin contexto de empresa" }));
  const plan = equipo.filter(recibeReparto);
  if (!plan.length) return pendientes.map((m) => ({ persona: m.nombre, entregada: false, motivo: "nadie con jornada" }));

  let reparto: Reparto;
  let uso: UsoModelo | null = null;
  let avance: AvanceObjetivo[] = [];
  try {
    const [s, nombres] = await Promise.all([cargarSnapshot(strapi, hoy), nombresPacientes(strapi)]);
    avance = avanceObjetivos(s, objetivosVisibles(contexto, true), sumarDias(hoy, -7), hoy);
    const r = await pedirJsonOSimular(o.simular, () => repartoSimulado(plan, contexto), SISTEMA_REPARTO, textoReparto(plan, s, contexto, hoy), ESQUEMA_REPARTO as unknown as Record<string, unknown>);
    uso = r.uso;
    reparto = validarReparto(r.datos, plan, contexto, semana, nombres);
  } catch (error: any) {
    strapi.log.warn(`[semana] sin reparto (${error.message}); el planeador sigue solo con el contexto.`);
    return pendientes.map((m) => ({ persona: m.nombre, entregada: false, motivo: `sin reparto: ${error.message}` }));
  }
  const extra = { uso, costoUsd: uso ? costoEstimadoUsd(uso) : null, simulado: Boolean(o.simular && process.env.NODE_ENV !== "production") };
  const out: ResultadoSemana[] = [];
  for (const m of pendientes) {
    const r = await entregar(strapi, m, "reparto", hoy, reporteReparto(reparto, extra, m, contexto, avance), `reparto:${m.documentId}:${semana}`);
    out.push({ persona: m.nombre, entregada: r.creada, puntos: reparto.personas.length });
  }
  return out;
}

/** Entregas de una semana de un tipo (una por persona de dirección que la recibió). */
async function entregasDeSemana(strapi: any, tipo: "reparto" | "propuestas", semana: string) {
  const filas = await strapi.db.query(UID_ENTREGA).findMany({ where: { tipo, fecha: { $gte: semana, $lte: sumarDias(semana, 6) } }, orderBy: [{ id: "desc" }], limit: 50 });
  return filas.filter((f: any) => f.contenido?.datos?.semana === semana);
}

/** Su parte del reparto aprobado de esta semana, en texto para el planeador. */
export async function repartoDeLaSemana(strapi: any, hoy: string): Promise<Map<number, string>> {
  const filas = await entregasDeSemana(strapi, "reparto", lunesDe(hoy));
  const aprobada = filas.find((f: any) => f.contenido.datos.estado === "aprobada");
  const m = new Map<number, string>();
  for (const p of (aprobada?.contenido.datos.personas ?? []) as PersonaReparto[]) m.set(p.personaId, `Objetivos: ${p.objetivos.join("; ")}. Enfoque: ${p.enfoque}. Unas ${p.horas} h en la semana.`);
  return m;
}

export class Conflicto extends Error {}
export class Invalido extends Error {}

/**
 * Aprobar, editar o rechazar el reparto. `firma` debe ser la de lo que se
 * mostró: si cambió, Conflicto. Editar valida a cada persona otra vez y
 * queda aprobado. Se aplica a todas las copias de esa semana.
 */
export async function decidirReparto(strapi: any, documentId: string, accion: string, firma: unknown, personasEditadas: unknown, quien: { id: number; nombre: string }) {
  const fila = await strapi.db.query(UID_ENTREGA).findOne({ where: { documentId, tipo: "reparto" } });
  if (!fila) throw new Invalido("No encontré ese reparto.");
  const datos = fila.contenido?.datos ?? {};
  if (!["aprobar", "editar", "rechazar"].includes(accion)) throw new Invalido("accion: aprobar, editar o rechazar.");
  if (datos.estado !== "propuesta") throw new Conflicto(`Ese reparto ya está ${datos.estado}.`);
  if (firma !== datos.firma) throw new Conflicto("El reparto cambió desde que lo abriste; recarga.");
  let personas: PersonaReparto[] = datos.personas;
  if (accion === "editar") {
    const contexto = await contextoVigente(strapi);
    if (!contexto) throw new Invalido("No hay contexto de empresa vigente.");
    const equipo = (await cargarEquipo(strapi)).filter(recibeReparto);
    const nombres = await nombresPacientes(strapi);
    if (!Array.isArray(personasEditadas)) throw new Invalido("Faltan las personas.");
    personas = [];
    for (const p of personasEditadas as any[]) {
      const m = equipo.find((x) => x.documentId === p?.documentId);
      if (!m) throw new Invalido("Una persona del reparto no está en el equipo.");
      const r = validarPersona(m, p, contexto, nombres);
      if (typeof r === "string") throw new Invalido(`${m.nombre}: ${r}.`);
      if (personas.some((x) => x.personaId === m.id)) throw new Invalido(`${m.nombre} está dos veces.`);
      personas.push(r);
    }
  }
  const estado = accion === "rechazar" ? "rechazada" : "aprobada";
  const decision = { estado, personas, editado: accion === "editar", decididoPor: quien, decididoEn: new Date().toISOString() };
  for (const f of await entregasDeSemana(strapi, "reparto", datos.semana)) {
    if (f.contenido.datos.firma !== datos.firma) continue;
    await strapi.db.query(UID_ENTREGA).update({ where: { id: f.id }, data: { contenido: { ...f.contenido, datos: { ...f.contenido.datos, ...decision } } } });
  }
  return { semana: datos.semana as string, ...decision };
}

// ── Propuestas del viernes ──────────────────────────────────────────────────

export const MAX_PROPUESTAS = 3;

export const ESQUEMA_PROPUESTAS = {
  type: "object",
  additionalProperties: false,
  required: ["propuestas"],
  properties: {
    propuestas: {
      type: "array",
      description: "Exactamente 3 propuestas.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["texto", "tipo", "seccion", "cambio"],
        properties: {
          texto: { type: "string", description: "La propuesta en una línea, con el porqué (lo que pasó esta semana)." },
          tipo: { type: "string", enum: ["aprendizaje", "contexto"], description: "aprendizaje: una regla para el asistente («Cuando…, haz…»). contexto: un cambio al contexto de empresa." },
          seccion: { type: "string", enum: [...SECCIONES, "ninguna"], description: "Si tipo es contexto, la sección que cambia; si no, ninguna." },
          cambio: { type: "string", description: "Si tipo es contexto, el renglón que se agrega a esa sección; si es aprendizaje, la regla tal cual." },
        },
      },
    },
  },
} as const;

export const SISTEMA_PROPUESTAS = `Eres el planeador de Lymbika, un consultorio médico en Ciudad Juárez. Cada viernes lees cómo avanzó la semana de construir empresa y propones a dirección exactamente 3 cambios que más ayudarían la semana siguiente.

Cada propuesta es una de dos:
- aprendizaje: una regla para el asistente, escrita como «Cuando…, haz…».
- contexto: un renglón para agregar a una sección del contexto de empresa (por ejemplo, un compromiso con responsable y fecha, o una regla de la casa).

Reglas:
- Basadas en lo que pasó (avance, atrasos), no genéricas.
- Trabajo de equipo: contactos, médicos, contratos, páginas, campañas, procesos, datos. Nunca metas de indicación quirúrgica ni presión sobre decisiones clínicas.
- Sin datos de pacientes (nombres, folios, teléfonos, diagnósticos).
- Si un dato no está, no lo inventes.
- Español, concreto.`;

export type PropuestaViernes = { id: number; texto: string; tipo: "aprendizaje" | "contexto"; seccion: ClaveSeccion | null; cambio: string; estado: "propuesta" | "aprobada" | "rechazada" };

export function validarPropuestas(datos: unknown, nombres: readonly string[] = []): { propuestas: PropuestaViernes[]; descartadas: string[] } {
  const d = datos as any;
  const propuestas: PropuestaViernes[] = [];
  const descartadas: string[] = [];
  for (const p of Array.isArray(d?.propuestas) ? d.propuestas : []) {
    const t = texto(p?.texto, 400);
    const cambio = texto(p?.cambio, 500);
    const tipo = p?.tipo === "contexto" ? "contexto" : p?.tipo === "aprendizaje" ? "aprendizaje" : null;
    const seccion = (SECCIONES as readonly string[]).includes(p?.seccion) ? (p.seccion as ClaveSeccion) : null;
    const motivo =
      propuestas.length >= MAX_PROPUESTAS ? "más de 3"
      : t.length < 10 ? "sin texto"
      : !tipo ? "tipo inválido"
      : cambio.length < 10 ? "sin cambio"
      : tipo === "contexto" && !seccion ? "sin sección"
      : prohibido(`${t} ${cambio}`, nombres);
    if (motivo) {
      descartadas.push(`${t || "(sin texto)"}: ${motivo}`);
      continue;
    }
    propuestas.push({ id: propuestas.length, texto: t, tipo: tipo!, seccion: tipo === "contexto" ? seccion : null, cambio, estado: "propuesta" });
  }
  if (!propuestas.length) throw new ModeloNoDisponible("Ninguna propuesta válida.");
  return { propuestas, descartadas };
}

export function propuestasSimuladas(objetivos: readonly string[]) {
  return {
    propuestas: [
      { texto: "Repetir el formato de tareas que sí se cerraron esta semana.", tipo: "aprendizaje", seccion: "ninguna", cambio: "Cuando propongas una tarea de construcción, incluye el entregable concreto en el título." },
      { texto: `Fijar fecha al siguiente paso de «${(objetivos[0] ?? "el primer objetivo").slice(0, 80)}».`, tipo: "contexto", seccion: "compromisos", cambio: `- Siguiente paso de ${(objetivos[0] ?? "el primer objetivo").slice(0, 80)} · dirección · próximo viernes` },
      { texto: "Revisar los objetivos sin movimiento en la junta del lunes.", tipo: "aprendizaje", seccion: "ninguna", cambio: "Cuando un objetivo lleve una semana sin movimiento, menciónalo primero en el reparto del lunes." },
    ],
  };
}

/**
 * Viernes 8:30, antes del WBR: 3 propuestas para dirección (direccion y
 * direccion_medica). Una llamada al modelo por semana; se guarda como entrega
 * `propuestas` (solo panel) y el WBR de dirección las lista.
 */
export async function ejecutarPropuestas(
  strapi: any,
  o: { ahora?: Date; forzar?: boolean; soloUserId?: number | null; simular?: Simulacion | null; habiles?: number[] } = {},
): Promise<ResultadoSemana[]> {
  const ahora = o.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  if (!o.forzar && !enVentana(ahora, 5, "08:30", o.habiles ?? [1, 2, 3, 4, 5])) return [];
  const equipo = await cargarEquipo(strapi);
  const lectores = equipo.filter((m) => (m.nivel === "direccion" || m.nivel === "direccion_medica") && (!o.soloUserId || m.id === o.soloUserId));
  if (!lectores.length) return [];
  const semana = lunesDe(hoy);
  const pendientes = [];
  for (const m of lectores) if (!(await yaEntregada(strapi, `propuestas:${m.documentId}:${semana}`))) pendientes.push(m);
  if (!pendientes.length) return lectores.map((m) => ({ persona: m.nombre, entregada: false, motivo: "ya propuesto esta semana" }));
  const contexto = await contextoVigente(strapi);
  if (!contexto) return pendientes.map((m) => ({ persona: m.nombre, entregada: false, motivo: "sin contexto de empresa" }));
  // Lo que ven todos los que la reciben: sin lo confidencial si alguno no lo ve.
  const ve = pendientes.every((m) => m.veConfidencial);
  const objetivos = objetivosVisibles(contexto, ve);

  let r: { propuestas: PropuestaViernes[]; descartadas: string[] };
  let uso: UsoModelo | null = null;
  try {
    const [s, nombres] = await Promise.all([cargarSnapshot(strapi, hoy), nombresPacientes(strapi)]);
    const c = construccionSemana(s, objetivos, hoy);
    const usuario = [
      `Semana del ${semana} (hoy ${hoy}).`,
      `# Contexto de empresa\n${textoContexto(seccionesPara(contexto.secciones, ve)).slice(0, 40_000)}`,
      `# Avance por objetivo (tareas del planeador)\n${c.avance.map((a) => `- ${a.objetivo}: ${a.estado} · ${a.hechas} hechas, ${a.abiertas} abiertas, ${a.vencidas} vencidas`).join("\n") || "(sin objetivos)"}`,
      `# Tareas de construcción hechas\n${c.hechas.map((h) => `- ${h.titulo} (${h.objetivo})`).join("\n") || "(ninguna)"}`,
      `# Foto de la operación\n${Object.entries(fotoOperacion(s, hoy)).map(([k, v]) => `- ${k}: ${v}`).join("\n")}`,
    ].join("\n\n");
    const x = await pedirJsonOSimular(o.simular, () => propuestasSimuladas(objetivos), SISTEMA_PROPUESTAS, usuario, ESQUEMA_PROPUESTAS as unknown as Record<string, unknown>);
    uso = x.uso;
    r = validarPropuestas(x.datos, nombres);
  } catch (error: any) {
    strapi.log.warn(`[semana] sin propuestas (${error.message}); el WBR sale como siempre.`);
    return pendientes.map((m) => ({ persona: m.nombre, entregada: false, motivo: `sin propuestas: ${error.message}` }));
  }
  const firma = firmar({ semana, propuestas: r.propuestas });
  const out: ResultadoSemana[] = [];
  for (const m of pendientes) {
    const reporte: Reporte = {
      titulo: `Propuestas de la semana · ${semana}`,
      items: r.propuestas.map((p) => ({ texto: p.texto, impacto: 40, siguientePaso: p.tipo === "contexto" ? `Agregar a ${p.seccion}: ${p.cambio}` : `Aprendizaje: ${p.cambio}` })),
      notas: ["Aprueba o rechaza cada una en Configuración → Semana. Un cambio al contexto aprobado queda como propuesta en la pestaña Contexto hasta que lo aceptes."],
      datos: { semana, propuestas: r.propuestas, descartadas: r.descartadas, firma, uso, costoUsd: uso ? costoEstimadoUsd(uso) : null },
    };
    const e = await entregar(strapi, m, "propuestas", hoy, reporte, `propuestas:${m.documentId}:${semana}`);
    out.push({ persona: m.nombre, entregada: e.creada, puntos: r.propuestas.length });
  }
  return out;
}

/** Las propuestas de esta semana que siguen sin decidir (para el WBR de dirección). */
export async function propuestasDeLaSemana(strapi: any, hoy: string): Promise<PropuestaViernes[]> {
  const [f] = await entregasDeSemana(strapi, "propuestas", lunesDe(hoy));
  return ((f?.contenido.datos.propuestas ?? []) as PropuestaViernes[]).filter((p) => p.estado === "propuesta");
}

/**
 * Aprobar o rechazar una propuesta del viernes. Aprobada: un aprendizaje
 * (aprobado por quien decide) o una versión `propuesta` del contexto, que
 * todavía hay que aceptar en la pestaña Contexto. Nunca cambia el contexto vigente.
 */
export async function decidirPropuesta(strapi: any, documentId: string, indice: number, accion: string, firma: unknown, quien: { id: number; nombre: string }) {
  const fila = await strapi.db.query(UID_ENTREGA).findOne({ where: { documentId, tipo: "propuestas" } });
  if (!fila) throw new Invalido("No encontré esas propuestas.");
  if (!["aprobar", "rechazar"].includes(accion)) throw new Invalido("accion: aprobar o rechazar.");
  const datos = fila.contenido?.datos ?? {};
  if (firma !== datos.firma) throw new Conflicto("Las propuestas cambiaron desde que las abriste; recarga.");
  const p = (datos.propuestas as PropuestaViernes[] | undefined)?.find((x) => x.id === indice);
  if (!p) throw new Invalido("No encontré esa propuesta.");
  // El estado vigente vive en la copia más reciente de la semana.
  const copias = (await entregasDeSemana(strapi, "propuestas", datos.semana)).filter((f: any) => f.contenido.datos.firma === datos.firma);
  const actual = copias.map((f: any) => (f.contenido.datos.propuestas as PropuestaViernes[]).find((x) => x.id === indice)).find((x: any) => x && x.estado !== "propuesta");
  if (actual) throw new Conflicto(`Esa propuesta ya está ${actual.estado}.`);

  let resultado: { aprendizaje?: string; contextoPropuesta?: number } = {};
  if (accion === "aprobar") {
    const dato = datoDePacienteSinFechas(`${p.texto} ${p.cambio}`, await nombresPacientes(strapi));
    if (dato) throw new Invalido(`No se guarda: ${dato}`);
    if (p.tipo === "aprendizaje") {
      const opKey = `wbr:${datos.firma}:${indice}`;
      const previo = await strapi.db.query("api::aprendizaje.aprendizaje").findOne({ where: { opKey }, select: ["documentId"] });
      const a =
        previo ??
        (await strapi.documents("api::aprendizaje.aprendizaje").create({
          data: { texto: p.cambio.slice(0, 500), alcance: "equipo", origen: "wbr", tema: "otro", estado: "aprobada", aprobadoPor: quien.id, aprobadoEn: new Date().toISOString(), opKey } as any,
        }));
      resultado = { aprendizaje: a.documentId };
    } else {
      const UID = "api::contexto-empresa.contexto-empresa";
      const vigente = await strapi.db.query(UID).findOne({ where: { estado: "vigente" }, orderBy: [{ version: "desc" }] });
      if (!vigente) throw new Invalido("No hay contexto de empresa vigente.");
      const secciones: Seccion[] = (vigente.secciones as Seccion[]).map((s) => (s.clave === p.seccion ? { ...s, texto: `${s.texto.trimEnd()}\n${p.cambio}`.trim() } : s));
      if (secciones.some((s) => s.texto.length > 10_000)) throw new Invalido("La sección quedaría arriba del máximo; edítala en Contexto.");
      const opKey = `contexto:wbr:${datos.firma}:${indice}`;
      const previo = await strapi.db.query(UID).findOne({ where: { opKey }, select: ["version"] });
      if (previo) resultado = { contextoPropuesta: previo.version };
      else {
        const ultima = await strapi.db.query(UID).findOne({ orderBy: [{ version: "desc" }], select: ["version"] });
        const version = (ultima?.version ?? 0) + 1;
        await strapi.db.query(UID).create({ data: { version, estado: "propuesta", secciones, nota: `Propuesta del WBR (${datos.semana}): ${p.texto}`.slice(0, 300), opKey } });
        resultado = { contextoPropuesta: version };
      }
    }
  }
  const estado = accion === "aprobar" ? "aprobada" : "rechazada";
  for (const f of copias) {
    const propuestas = (f.contenido.datos.propuestas as PropuestaViernes[]).map((x) => (x.id === indice ? { ...x, estado, decididoPor: quien, decididoEn: new Date().toISOString(), ...resultado } : x));
    await strapi.db.query(UID_ENTREGA).update({ where: { id: f.id }, data: { contenido: { ...f.contenido, datos: { ...f.contenido.datos, propuestas } } } });
  }
  return { semana: datos.semana as string, propuesta: { ...p, estado, ...resultado } };
}

/** Lo que ve dirección en Configuración → Semana: el reparto y las propuestas más recientes. */
export async function datosSemana(strapi: any, lector: Miembro, hoy: string) {
  const ultima = async (tipo: "reparto" | "propuestas") => {
    const f = await strapi.db.query(UID_ENTREGA).findOne({ where: { tipo, fecha: { $gte: sumarDias(lunesDe(hoy), -7) } }, orderBy: [{ fecha: "desc" }, { id: "desc" }] });
    return f ? { documentId: f.documentId as string, fecha: f.fecha as string, ...(f.contenido?.datos ?? {}) } : null;
  };
  const [reparto, propuestas, contexto, equipo] = await Promise.all([ultima("reparto"), ultima("propuestas"), contextoVigente(strapi), cargarEquipo(strapi)]);
  const publicos = new Set(contexto ? objetivosVisibles(contexto, false).map(norm) : []);
  const ocultar = (o: string) => (lector.veConfidencial || publicos.has(norm(o)) ? o : "(objetivo confidencial)");
  return {
    reparto: reparto && {
      ...reparto,
      personas: ((reparto as any).personas as PersonaReparto[]).map((p) => ({ ...p, objetivos: p.objetivos.map(ocultar) })),
      uso: undefined,
    },
    propuestas: propuestas && { ...propuestas, uso: undefined },
    // Para editar el reparto: quién puede recibir qué y cuántas horas tiene.
    equipo: contexto
      ? equipo.filter(recibeReparto).map((m) => ({ documentId: m.documentId, nombre: m.nombre, horas: horasSemana(m), objetivos: objetivosVisibles(contexto, m.veConfidencial).filter((o) => lector.veConfidencial || publicos.has(norm(o))) }))
      : [],
  };
}
