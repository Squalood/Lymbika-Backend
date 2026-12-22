/**
 * Planeador con IA (cada día hábil, antes del correo de las 7:30).
 *
 * Por persona, una llamada al modelo que lee: el contexto de empresa que esa
 * persona puede ver (sin lo confidencial si no lo ve), su perfil (áreas,
 * nivel, horas), la foto de la operación en números, sus tareas abiertas, lo
 * que cerró la semana pasada y su parte del reparto de la semana aprobado
 * (si lo hay). Devuelve JSON con:
 * - `linea`: cómo va la empresa y cuál es su parte hoy (una línea);
 * - 0 a 2 tareas de construcción de empresa ligadas a un objetivo o
 *   compromiso del contexto, concretas, que quepan en sus horas, con criterio
 *   de terminado.
 *
 * El JSON se valida contra los datos antes de usarlo (objetivo existente,
 * minutos dentro de su capacidad, fecha en los próximos 7 días, sin datos de
 * pacientes, sin metas de indicación quirúrgica ni presión sobre decisiones
 * clínicas). Las tareas válidas se crean como tareas normales (origen
 * «planeador», objetivo ligado): entran a vencidos, escalación y supervisión.
 * Las tareas de operación siguen saliendo de las reglas de siempre.
 *
 * Si el modelo falla, tarda o devuelve algo inválido, no se guarda nada y el
 * correo de las 7:30 sale como hoy.
 */

import { cargarContradicciones, hechosDeOperacion } from "./contradicciones";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { datoDePaciente } from "../../aprendizaje/utils/aprendizajes";
import { contextoVigente, objetivosDe, seccionesPara, textoContexto } from "../../contexto-empresa/utils/contexto";
import { entregar, yaEntregada } from "./entregar";
import { aMinutos, cargarEquipo, diaSemanaLocal, horaLocal, puedeRecibir, type Miembro } from "./equipo";
import { horaManana } from "./manana";
import { costoEstimadoUsd, ModeloNoDisponible, pedirJsonOSimular, type Simulacion, type UsoModelo } from "./modelo";
import type { Reporte } from "./rutinas";
import { cargarSnapshot, type Snapshot, type TareaOp } from "./snapshot";
import { contextoDeAsignacion, crearTareaServidor } from "./tareas";
import { ESTADOS_ABIERTOS } from "./tipos";

export const TIPOS_PLAN = ["comercial", "administracion_apoyo", "datos", "regulatorio"] as const;
export type TipoPlan = (typeof TIPOS_PLAN)[number];
export const MAX_TAREAS_PLAN = 2;

/** Qué devuelve el modelo (structured outputs). */
export const ESQUEMA_PLAN = {
  type: "object",
  additionalProperties: false,
  required: ["linea", "tareas"],
  properties: {
    linea: { type: "string", description: "Una línea: cómo va la empresa (según el contexto y la foto) y cuál es su parte hoy." },
    tareas: {
      type: "array",
      description: "0 a 2 tareas de construcción de empresa.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["titulo", "objetivo", "criterio", "minutos", "vence", "tipo"],
        properties: {
          titulo: { type: "string", description: "Qué hacer, concreto, empezando con verbo." },
          objetivo: { type: "string", description: "Uno de los objetivos o compromisos de la lista, copiado tal cual." },
          criterio: { type: "string", description: "Cómo se sabe que quedó terminada (el entregable o el resultado verificable)." },
          minutos: { type: "integer", description: "Minutos estimados." },
          vence: { type: "string", description: "YYYY-MM-DD." },
          tipo: { type: "string", enum: [...TIPOS_PLAN] },
        },
      },
    },
  },
} as const;

/** Igual para todas las personas (se cachea). */
export const SISTEMA_PLANEADOR = `Eres el planeador de Lymbika, un consultorio médico en Ciudad Juárez. Cada mañana, para una persona del equipo, lees el contexto de empresa (qué está construyendo la empresa y por qué), su perfil, la foto de la operación, sus tareas abiertas y lo que cerró la semana pasada, y devuelves:

1. "linea": una sola línea (máximo 200 caracteres), en español, de tú, cálida y concreta: cómo va la empresa hacia sus objetivos y cuál es su parte hoy. Sin cifras que no estén en los datos; si falta un dato, no lo inventes.
2. "tareas": de 0 a 2 tareas de construcción de empresa (no de operación diaria: de esas se encargan las reglas del sistema). Cada una:
   - ligada a un objetivo o compromiso de la lista "Objetivos y compromisos", copiado tal cual en "objetivo";
   - concreta y que esa persona pueda hacer con su perfil (sus áreas) y en sus minutos disponibles hoy;
   - con "criterio" de terminado verificable (un entregable, un número, algo que se pueda revisar);
   - "vence" entre hoy y la fecha límite indicada;
   - "tipo": comercial (médicos, clínicas, convenios, campañas), administracion_apoyo (material, páginas, documentos, contenidos), datos (reportes, tableros, bases) o regulatorio (trámites).
   Son trabajo del equipo: contactos, médicos, contratos, páginas, campañas, materiales, reportes.

Reglas que no se rompen:
- Nunca metas de indicación quirúrgica, de cirugías ni de convencer pacientes; nada que presione decisiones clínicas. Lo clínico lo decide el médico.
- Nunca datos de pacientes (nombres, teléfonos, folios, datos clínicos).
- No repitas una tarea que ya tiene abierta ni una que el planeador ya le dio.
- Si no hay nada útil que quepa en su tiempo, devuelve "tareas": [] (está bien).
- Lo de "Reparto de la semana aprobado", si viene, manda sobre tu criterio.
- Si viene "Enfoque de dirección", la persona es dirección general: su plan es de estrategia (contratos, médicos, campañas e inversión), nunca de operación diaria; la línea dice cómo va la empresa hacia sus objetivos y qué decisión o movimiento suyo la acerca más hoy.`;

export type EntradaPlan = {
  persona: { nombre: string; areas: string[]; nivel: string; horas: number; horario: string };
  hoy: string;
  hasta: string;
  capacidadMin: number;
  contexto: string;
  objetivos: string[];
  foto: Record<string, number | string>;
  abiertas: string[];
  delPlaneador: string[];
  cerradas: string[];
  repartoSemana: string | null;
  /** Solo dirección general: en qué se enfoca su plan. */
  enfoque?: string | null;
  /** Hechos observados que mandan sobre el contexto (contradicciones.ts): p. ej. una farmacia que ya opera. */
  hechos?: string[];
};

/** Dirección general (Dr. Parra): estrategia, no operación (parte 5). */
export const ENFOQUE_DIRECCION =
  "Estrategia, no operación. Sus tareas son de: contratos (convenios con hospitales, aseguradoras, clínicas y empresas), médicos (aliados y red de referencia), campañas (crecer la audiencia de las clínicas digitales y de lymbika.com) e inversión (en qué poner dinero o tiempo esta semana, con el dato que lo sostiene). Nada del día a día de los casos.";

/** Minutos al día que dirección general dedica a su plan (no tiene jornada operativa). */
export const minutosDireccion = () => Math.max(15, Number(process.env.PLANEADOR_MINUTOS_DIRECCION) || 90);

const abierta = (t: TareaOp) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);
export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Cómo se nombra una tarea para el modelo: de un caso solo tipo y fecha (sin paciente); sin caso, su título. */
function textoTarea(t: TareaOp) {
  const cuando = t.vencimiento ? ` · vence ${t.vencimiento}` : "";
  if (t.confidencial) return `Tarea confidencial${cuando}`;
  if (t.casoDocumentId) return `Tarea de un caso (${t.tipo})${cuando}`;
  return `${t.titulo.slice(0, 120)}${cuando}`;
}

/**
 * Minutos que puede dedicar hoy a construir empresa: sus horas menos lo que
 * ya tiene vencido o para hoy, con tope de la mitad de su jornada (la
 * operación va primero).
 */
export function capacidad(m: Miembro, s: Snapshot, hoy: string): number {
  // Dirección general: un bloque fijo para estrategia (no tiene jornada operativa).
  if (m.nivel === "direccion") return minutosDireccion();
  const total = Math.round(m.horasJornada * 60);
  const carga = s.tareas
    .filter((t) => t.responsableId === m.id && abierta(t) && t.vencimiento && t.vencimiento <= hoy)
    .reduce((a, t) => a + (t.minutos || 0), 0);
  return Math.max(0, Math.min(Math.floor(total / 2), total - carga));
}

/** Foto de la operación en números (sin pacientes). */
export function fotoOperacion(s: Snapshot, hoy: string): Record<string, number> {
  const abiertas = s.tareas.filter(abierta);
  const hace7 = sumarDias(hoy, -7);
  return {
    casosAbiertos: s.casos.filter((c) => c.abierto).length,
    casosNuevosUltimos7Dias: s.casos.filter((c) => c.createdAt && c.createdAt.slice(0, 10) >= hace7).length,
    cirugiasProximos7Dias: s.casos.filter((c) => c.surgeryDate && c.surgeryDate.slice(0, 10) >= hoy && c.surgeryDate.slice(0, 10) <= sumarDias(hoy, 7)).length,
    tareasAbiertasEquipo: abiertas.length,
    tareasVencidasEquipo: abiertas.filter((t) => t.vencimiento && t.vencimiento < hoy).length,
    tareasCerradasUltimos7Dias: s.tareas.filter((t) => t.estado === "hecha" && t.completadaEn && t.completadaEn.slice(0, 10) >= hace7).length,
  };
}

export function entradaPara(
  m: Miembro,
  s: Snapshot,
  contexto: NonNullable<Awaited<ReturnType<typeof contextoVigente>>>,
  hoy: string,
  repartoSemana: string | null = null,
): EntradaPlan | null {
  const visibles = seccionesPara(contexto.secciones, m.veConfidencial);
  const objetivos = objetivosDe(visibles).map((o) => o.texto);
  if (!objetivos.length) return null;
  const mias = s.tareas.filter((t) => t.responsableId === m.id);
  const hace7 = sumarDias(hoy, -7);
  return {
    persona: { nombre: m.nombre.split(/\s+/)[0], areas: m.areas, nivel: m.nivel, horas: m.horasJornada, horario: `${m.inicio}–${m.fin}` },
    hoy,
    hasta: sumarDias(hoy, 7),
    capacidadMin: capacidad(m, s, hoy),
    contexto: textoContexto(visibles).slice(0, 40_000),
    objetivos,
    foto: fotoOperacion(s, hoy),
    abiertas: mias.filter((t) => abierta(t) && t.origen !== "planeador").slice(0, 25).map(textoTarea),
    delPlaneador: mias.filter((t) => abierta(t) && t.origen === "planeador").map(textoTarea),
    cerradas: mias.filter((t) => t.estado === "hecha" && t.completadaEn && t.completadaEn.slice(0, 10) >= hace7).slice(0, 20).map(textoTarea),
    repartoSemana,
    enfoque: m.nivel === "direccion" ? ENFOQUE_DIRECCION : null,
  };
}

export function textoUsuario(e: EntradaPlan): string {
  const lista = (l: string[]) => (l.length ? l.map((x) => `- ${x}`).join("\n") : "(ninguna)");
  return [
    `Hoy: ${e.hoy}. Fecha límite para "vence": ${e.hasta}.`,
    `Persona: ${e.persona.nombre} · áreas: ${e.persona.areas.join(", ") || "sin área"} · nivel: ${e.persona.nivel} · ${e.persona.horas} h (${e.persona.horario}).`,
    `Minutos disponibles hoy para construir empresa: ${e.capacidadMin}${e.capacidadMin < 15 ? " (no le alcanza: devuelve tareas vacías)" : ""}.`,
    e.hechos?.length ? `# Hechos observados en el sistema (mandan sobre el contexto si lo contradicen)\n${lista(e.hechos)}` : "",
    `# Contexto de empresa\n${e.contexto}`,
    `# Objetivos y compromisos (para "objetivo", copia uno tal cual)\n${lista(e.objetivos)}`,
    e.enfoque ? `# Enfoque de dirección\n${e.enfoque}` : "",
    e.repartoSemana ? `# Reparto de la semana aprobado por dirección (su parte)\n${e.repartoSemana}` : "",
    `# Foto de la operación\n${Object.entries(e.foto).map(([k, v]) => `- ${k}: ${v}`).join("\n")}`,
    `# Sus tareas abiertas\n${lista(e.abiertas)}`,
    `# Tareas que el planeador ya le dio y siguen abiertas\n${lista(e.delPlaneador)}`,
    `# Lo que cerró en los últimos 7 días\n${lista(e.cerradas)}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Metas de cirugía o presión sobre decisiones clínicas: no se aceptan en un plan. */
/**
 * `datoDePaciente` sin confundir fechas: su filtro de teléfonos toma
 * «2026-12-19» como número largo, y un compromiso con fecha es justo lo que se pide.
 */
export const datoDePacienteSinFechas = (t: string, nombres: readonly string[] = []) => datoDePaciente(t.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " fecha "), nombres);

export const CLINICO = /indicaci[oó]n(es)? quir[uú]rgica|cirug[ií]as? (indicad|programad|cerrad)|meta(s)? de cirug|convenc\w* .{0,40}(operar|cirug|tratamiento)|que acepte(n)? (la )?(cirug|operaci|tratamiento)|decisi[oó]n(es)? cl[ií]nica|diagn[oó]stic/i;

export type TareaPlan = { titulo: string; objetivo: string; criterio: string; minutos: number; vence: string; tipo: TipoPlan };
export type PlanValido = { linea: string; tareas: TareaPlan[]; descartadas: string[] };

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/**
 * Valida el JSON del modelo contra los datos. Lanza si la línea no sirve (el
 * plan entero se descarta); descarta tareas sueltas que no cumplan y dice por qué.
 */
export function validarPlan(datos: unknown, e: EntradaPlan, nombresPacientes: readonly string[] = []): PlanValido {
  const d = datos as any;
  const linea = texto(d?.linea, 240);
  if (linea.length < 10) throw new ModeloNoDisponible("Plan sin línea.");
  if (datoDePacienteSinFechas(linea, nombresPacientes) || CLINICO.test(linea)) throw new ModeloNoDisponible("La línea del plan traía datos de pacientes o metas clínicas.");
  const objetivos = new Map(e.objetivos.map((o) => [norm(o), o]));
  const descartadas: string[] = [];
  const tareas: TareaPlan[] = [];
  let usados = 0;
  for (const t of Array.isArray(d?.tareas) ? d.tareas : []) {
    const titulo = texto(t?.titulo, 120);
    const criterio = texto(t?.criterio, 240);
    const objetivo = objetivos.get(norm(String(t?.objetivo ?? "")));
    const minutos = Number(t?.minutos);
    const vence = String(t?.vence ?? "");
    const tipo = (TIPOS_PLAN as readonly string[]).includes(t?.tipo) ? (t.tipo as TipoPlan) : null;
    const motivo =
      tareas.length >= MAX_TAREAS_PLAN ? "más de 2 tareas"
      : titulo.length < 8 ? "título vacío"
      : criterio.length < 10 ? "sin criterio de terminado"
      : !objetivo ? "objetivo que no está en el contexto"
      : !tipo ? "tipo inválido"
      : !puedeRecibir({ nivel: e.persona.nivel }, tipo) ? "tipo que esa persona no recibe"
      : !Number.isInteger(minutos) || minutos < 15 ? "minutos inválidos"
      : usados + minutos > e.capacidadMin ? "no cabe en sus horas"
      : !/^\d{4}-\d{2}-\d{2}$/.test(vence) || vence < e.hoy || vence > e.hasta ? "fecha fuera de los próximos 7 días"
      : CLINICO.test(`${titulo} ${criterio}`) ? "meta clínica o de cirugía"
      : datoDePacienteSinFechas(`${titulo} ${criterio}`, nombresPacientes) ? "datos de pacientes"
      : e.delPlaneador.some((x) => norm(x).startsWith(norm(titulo))) || e.abiertas.some((x) => norm(x).startsWith(norm(titulo))) ? "repetida"
      : null;
    if (motivo) {
      descartadas.push(`${titulo || "(sin título)"}: ${motivo}`);
      continue;
    }
    usados += minutos;
    tareas.push({ titulo, objetivo: objetivo!, criterio, minutos, vence, tipo: tipo! });
  }
  return { linea, tareas, descartadas };
}

/** Plan simulado, solo fuera de producción (pruebas sin modelo): una tarea con el primer objetivo. */
export function planSimulado(e: EntradaPlan) {
  return {
    linea: `Plan de prueba: hoy tu parte es avanzar «${e.objetivos[0].slice(0, 80)}».`,
    tareas: e.capacidadMin >= 30 ? [{ titulo: `Avanzar: ${e.objetivos[0].slice(0, 90)}`, objetivo: e.objetivos[0], criterio: "Entregable listo y compartido con dirección", minutos: 30, vence: sumarDias(e.hoy, 1), tipo: "administracion_apoyo" }] : [],
  };
}

export async function nombresPacientes(strapi: any): Promise<string[]> {
  const casos = await strapi.db.query("api::case.case").findMany({ select: ["fullName"], limit: 20000 });
  return casos.map((c: any) => String(c.fullName ?? "")).filter(Boolean);
}

/**
 * A quién se le planea: quien tiene jornada y dirección general (su plan es
 * de estrategia; parte 5). En el reparto de la semana solo entra el equipo
 * con jornada (`recibeReparto`).
 */
export const recibePlan = (m: Miembro) => m.horasJornada > 0 || m.nivel === "direccion";
export const recibeReparto = (m: Miembro) => m.horasJornada > 0 && m.nivel !== "direccion";

/** Minuto del día en que corre: 45 min antes del correo de la mañana (6:45 por defecto). */
export const minutoPlaneador = () => Math.max(0, (horaManana() ?? aMinutos("07:30")) - 45);

export type { Simulacion };
export type ResultadoPlan = { persona: string; entregada: boolean; motivo?: string; tareas?: number; descartadas?: string[]; costoUsd?: number | null };

const opKeyPlan = (m: Pick<Miembro, "documentId">, hoy: string) => `planeador:${m.documentId}:${hoy}`;

/**
 * Corre el planeador para el equipo (o una persona). Idempotente por día y
 * persona. `simular` solo fuera de producción. Nunca lanza por una persona:
 * su falla queda en el resultado y en el log.
 */
export async function ejecutarPlaneador(
  strapi: any,
  opciones: { ahora?: Date; forzar?: boolean; soloUserId?: number | null; simular?: Simulacion | null; habiles?: number[]; reparto?: (hoy: string) => Promise<Map<number, string>> } = {},
): Promise<ResultadoPlan[]> {
  const ahora = opciones.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  const simular = process.env.NODE_ENV === "production" ? null : (opciones.simular ?? null);
  if (!opciones.forzar) {
    if (opciones.habiles && !opciones.habiles.includes(diaSemanaLocal(ahora))) return [];
    const minuto = aMinutos(horaLocal(ahora));
    // Solo en su ventana: desde el minuto del planeador hasta el correo. Después ya no sirve.
    if (minuto < minutoPlaneador() || minuto >= (horaManana() ?? aMinutos("07:30"))) return [];
  }
  const contexto = await contextoVigente(strapi);
  if (!contexto) return [];
  const equipo = (await cargarEquipo(strapi)).filter((m) => recibePlan(m) && (!opciones.soloUserId || m.id === opciones.soloUserId));
  if (!equipo.length) return [];
  const [s, nombres, asignacion] = await Promise.all([cargarSnapshot(strapi, hoy), nombresPacientes(strapi), contextoDeAsignacion(strapi, hoy)]);
  // Su parte del reparto aprobado por dirección esta semana (semana.ts); sin reparto, solo el contexto.
  const reparto = (await opciones.reparto?.(hoy).catch(() => null)) ?? new Map<number, string>();
  // Hechos del POS que contradicen el contexto (una farmacia que ya vende): el plan no pide decidir su apertura.
  const hechos = hechosDeOperacion(await cargarContradicciones(strapi, s.tareas, hoy, true));

  const resultados: ResultadoPlan[] = [];
  const porPersona = async (m: Miembro) => {
    const opKey = opKeyPlan(m, hoy);
    if (await yaEntregada(strapi, opKey)) return void resultados.push({ persona: m.nombre, entregada: false, motivo: "ya planeado hoy" });
    const e0 = entradaPara(m, s, contexto, hoy, reparto.get(m.id) ?? null);
    if (!e0) return void resultados.push({ persona: m.nombre, entregada: false, motivo: "sin objetivos visibles en el contexto" });
    const e = { ...e0, hechos };
    let plan: PlanValido;
    let uso: UsoModelo | null = null;
    try {
      const r = await pedirJsonOSimular(simular, () => planSimulado(e), SISTEMA_PLANEADOR, textoUsuario(e), ESQUEMA_PLAN as unknown as Record<string, unknown>);
      uso = r.uso;
      plan = validarPlan(r.datos, e, nombres);
    } catch (error: any) {
      strapi.log.warn(`[planeador] ${m.nombre}: sin plan (${error.message}); el correo sale como siempre.`);
      return void resultados.push({ persona: m.nombre, entregada: false, motivo: `sin plan: ${error.message}` });
    }
    const creadas: Array<TareaPlan & { documentId: string }> = [];
    for (const [i, t] of plan.tareas.entries()) {
      const r = await crearTareaServidor(
        strapi,
        { titulo: t.titulo, tipo: t.tipo, vencimiento: t.vence, origen: "planeador", motivo: `Objetivo: ${t.objetivo}\nTerminado cuando: ${t.criterio}`, opKey: `${opKey}:${i}`, responsableFijoId: m.id, minutos: t.minutos, objetivo: t.objetivo, criterio: t.criterio },
        asignacion,
      );
      creadas.push({ ...t, documentId: r.documentId });
    }
    const costoUsd = uso ? costoEstimadoUsd(uso) : null;
    const reporte: Reporte = {
      titulo: `Tu plan · ${hoy}`,
      items: creadas.map((t) => ({ texto: t.titulo, tarea: t.documentId, impacto: 50, siguientePaso: `Terminado cuando: ${t.criterio}` })),
      notas: [plan.linea],
      datos: { linea: plan.linea, tareas: creadas, descartadas: plan.descartadas, conReparto: Boolean(e.repartoSemana), simulado: Boolean(simular), uso, costoUsd },
    };
    const r = await entregar(strapi, m, "plan", hoy, reporte, opKey);
    resultados.push({ persona: m.nombre, entregada: r.creada, tareas: creadas.length, descartadas: plan.descartadas, costoUsd });
  };
  // De 3 en 3: el equipo completo cabe holgado antes del correo.
  for (let i = 0; i < equipo.length; i += 3) await Promise.all(equipo.slice(i, i + 3).map(porPersona));
  return resultados;
}

/** Los planes de hoy por persona (para el correo de las 7:30). */
export async function planesDeHoy(strapi: any, hoy: string): Promise<Map<number, { linea: string; tareas: Array<{ titulo: string; criterio: string; documentId: string }> }>> {
  const filas = await strapi.db.query("api::entrega.entrega").findMany({ where: { tipo: "plan", fecha: hoy }, select: ["contenido"], populate: { destinatario: { select: ["id"] } }, limit: 200 });
  const m = new Map();
  for (const f of filas) if (f.destinatario?.id && f.contenido?.datos?.linea) m.set(f.destinatario.id, { linea: f.contenido.datos.linea, tareas: f.contenido.datos.tareas ?? [] });
  return m;
}
