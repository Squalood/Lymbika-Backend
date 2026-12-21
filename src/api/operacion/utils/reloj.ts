/**
 * Reloj de la operación (encargo LOS, puntos 2, 3, 10, 11 y 12).
 *
 * Un tick cada 15 min revisa, persona por persona, qué rutina le toca ya y no
 * se le ha entregado hoy (opKey `<rutina>:<persona>:<día>`). Así:
 * - todo sale en su horario (si la hora fija cae fuera, se mueve dentro: ver
 *   `momentoDe`), nunca fuera de él;
 * - si el servidor se reinicia, el siguiente tick recupera lo pendiente
 *   mientras la persona siga en horario;
 * - repetir el tick no duplica nada.
 *
 * La detección corre cada 2 h por separado. Días hábiles: OPERACION_DIAS
 * (por defecto "1-5", lunes a viernes). Apagado salvo OPERACION_CRON=true,
 * igual que RESUMENES_CRON: un develop local con datos de prueba no manda nada.
 */

import { ZONA_OPERACION, hoyLocal, sumarDias } from "../../case/utils/fechas";
import { leerFunciones, marcarCorridas } from "./ajustes";
import { completarConCaptura } from "./captura";
import { ejecutarDeteccion } from "./deteccion";
import { entregar, type TipoEntrega, yaEntregada } from "./entregar";
import { aMinutos, cargarEquipo, cargarEquipoConDireccion, diaSemanaLocal, horaLocal, type Miembro, momentoDe } from "./equipo";
import type { RutinaEsperada } from "./jornada";
import * as R from "./rutinas";
import { avisoVencidosPersona } from "./vencidos";
import { cargarSnapshot } from "./snapshot";
import { paraCorreo } from "./modo-correo";
import { cargarRegistros, correoManana, horaManana, lunesDe, recibeCorreoManana, type PlanDelDia, type RegistroDia } from "./manana";
import { ejecutarPlaneador, planesDeHoy, type Simulacion } from "./planeador";
import { construccionSemana, ejecutarPropuestas, ejecutarReparto, objetivosVisibles, propuestasDeLaSemana, repartoDeLaSemana, type Construccion, type PropuestaViernes } from "./semana";
import { contextoVigente } from "../../contexto-empresa/utils/contexto";
import { resumenDia, type ExtrasResumen } from "./resumen-dia";
import { contextoDeAsignacion } from "./tareas";
import { cargarMejoras, resumenMejoras, type DatosMejoras } from "../../aprendizaje/utils/mejoras";
import { ejecutarVigia, horasVigia, modoVigia, reglaCron } from "./vigia";
import { ejecutarTablero } from "./tablero";
import { ejecutarDomingo, horaDomingo } from "./domingo";
import { ejecutarCaducidades } from "./caducidades";
import { ejecutarFarmacias } from "./farmacias";
import { sembrarRequisitos } from "./proyectos";
import { quienTeEspera } from "./decisiones";
import { quePedir } from "./que-pedir";

export const RUTINAS = [
  "planeador",
  "reparto",
  "propuestas",
  "manana",
  "brief",
  "excepciones",
  "pregunta_mediodia",
  "pregunta_tarde",
  "reporte_dia",
  "supervision",
  "planeacion",
  "wbr",
  "resumen_dia",
  "cierre",
  "recordatorio",
  "vencidos",
  "mejoras",
  "deteccion",
  "vigia",
  "tablero",
  "caducidades",
  "farmacias",
  "domingo",
] as const;
export type Rutina = (typeof RUTINAS)[number];

type RutinaModelo = "deteccion" | "planeador" | "reparto" | "propuestas" | "vigia" | "tablero" | "caducidades" | "farmacias" | "domingo";
const TIPO: Record<Exclude<Rutina, RutinaModelo>, TipoEntrega> = {
  manana: "manana",
  brief: "brief",
  excepciones: "excepciones",
  pregunta_mediodia: "pregunta",
  pregunta_tarde: "pregunta",
  reporte_dia: "reporte_dia",
  supervision: "supervision",
  planeacion: "planeacion",
  wbr: "wbr",
  cierre: "cierre",
  recordatorio: "recordatorio",
  vencidos: "vencidos",
  mejoras: "mejoras",
  resumen_dia: "resumen_dia",
};

export function diasHabiles(): number[] {
  const v = (process.env.OPERACION_DIAS ?? "1-5").trim();
  const dias = new Set<number>();
  for (const parte of v.split(",")) {
    const [a, b] = parte.split("-").map((x) => Number(x.trim()));
    if (Number.isNaN(a)) continue;
    for (let d = a; d <= (Number.isNaN(b) ? a : b); d++) dias.add(d % 7);
  }
  return [...dias];
}

/** Quién recibe cada rutina y a qué hora (minutos del día), o null si no le toca. */
export function momentoRutina(m: Miembro, rutina: Rutina, diaSemana: number): number | null {
  const ini = aMinutos(m.inicio);
  const fin = aMinutos(m.fin);
  const dentroOInicio = (fijo: number) => (fijo >= ini && fijo <= fin ? fijo : ini);
  switch (rutina) {
    case "manana":
      // 8:00 para todos, dirección incluida (antes de su horario: lo leen al llegar). Ver manana.ts.
      return recibeCorreoManana(m) ? horaManana() : null;
    case "brief":
    case "excepciones":
    case "pregunta_mediodia":
    case "pregunta_tarde":
    case "reporte_dia":
      // Dirección solo decisiones y excepciones de su nivel: brief y excepciones.
      if (m.nivel === "direccion" && !["brief", "excepciones"].includes(rutina)) return null;
      return momentoDe(m, rutina);
    case "supervision":
      // "A las 5 para ver cómo andan los chavos" (si su horario no llega, al final de él).
      if (!m.areas.includes("control")) return null;
      return aMinutos("17:00") >= ini && aMinutos("17:00") <= fin ? aMinutos("17:00") : Math.max(ini, fin - 30);
    case "recordatorio":
      // Dos horas después de empezar su jornada; solo sale si no ha registrado avance (ver calcular).
      if (m.nivel === "direccion" || m.horasJornada <= 0 || fin - ini < 180) return null;
      return ini + 120;
    case "vencidos":
      // Recordatorio de vencidas y petición de fecha de compromiso: al empezar su
      // día (como el brief), solo si tiene jornada; calcular decide si hay algo.
      if (m.horasJornada <= 0) return null;
      return momentoDe(m, "brief");
    case "planeacion":
      if (diaSemana !== 1) return null;
      if (!(m.areas.includes("control") || m.nivel === "direccion" || m.nivel === "direccion_medica")) return null;
      return dentroOInicio(aMinutos("09:00"));
    case "wbr":
      if (diaSemana !== 5) return null;
      if (!(m.areas.includes("control") || m.nivel === "direccion" || m.nivel === "direccion_medica")) return null;
      return dentroOInicio(aMinutos("09:00"));
    case "mejoras":
      // Viernes 9:00: lo que el equipo le enseñó o pidió al asistente (aprendizaje/utils/mejoras.ts).
      if (diaSemana !== 5) return null;
      if (!(m.nivel === "direccion" || m.nivel === "direccion_medica")) return null;
      return dentroOInicio(aMinutos("09:00"));
    case "resumen_dia":
      // Dirección general: el resumen de toda la actividad a las 19:00 (resumen-dia.ts).
      return m.nivel === "direccion" ? horaResumenDia() : null;
    case "cierre":
      // Dirección médica: al final de su jornada si termina a las 18:00 o después; si
      // no, al inicio de la siguiente (y entonces reporta el día hábil anterior).
      // Dirección general ya no: recibe el resumen del día.
      if (m.nivel !== "direccion_medica") return null;
      return fin >= CIERRE_MIN ? fin - 15 : ini;
    default:
      return null;
  }
}

/** Hora del resumen del día (RESUMEN_DIA_HORA, HH:MM; 19:00 por defecto). */
export function horaResumenDia(valor = process.env.RESUMEN_DIA_HORA): number {
  return /^\d{1,2}:\d{2}$/.test(valor ?? "") ? aMinutos(valor!) : aMinutos("19:00");
}

/** A partir de esta hora el cierre reporta el mismo día; antes, el día hábil anterior. */
const CIERRE_MIN = aMinutos("18:00");

export function diaDelCierre(hoy: string, ahora: Date): string {
  if (aMinutos(horaLocal(ahora)) >= CIERRE_MIN) return hoy;
  return diaHabilAnterior(hoy);
}

/** El día hábil anterior a `hoy` ("ayer" del correo de la mañana; el lunes, el viernes). */
export function diaHabilAnterior(hoy: string): string {
  const habiles = diasHabiles();
  let d = sumarDias(hoy, -1);
  for (let i = 0; i < 7 && !habiles.includes(new Date(`${d}T12:00:00Z`).getUTCDay()); i++) d = sumarDias(d, -1);
  return d;
}

export function calcular(
  rutina: Exclude<Rutina, RutinaModelo>,
  m: Miembro,
  s: Awaited<ReturnType<typeof cargarSnapshot>>,
  equipo: Miembro[],
  hoy: string,
  ahora: Date,
  rutinas: RutinaEsperada[] = [],
  registros: RegistroDia[] = [],
  mejoras: DatosMejoras | null = null,
  planes: Map<number, PlanDelDia> = new Map(),
  semana: Map<number, { construccion: Construccion; propuestas: PropuestaViernes[] }> = new Map(),
  resumen: ExtrasResumen | null = null,
) {
  switch (rutina) {
    case "manana": {
      // Dirección: además, decisiones que le esperan y (lunes) a cuántos pedirles algo.
      const lider =
        m.nivel === "direccion"
          ? { decisiones: quienTeEspera(m, s, equipo, hoy, ahora).total, quePedir: diaSemanaLocal(ahora) === 1 ? quePedir(s, equipo.filter((x) => x.id !== m.id), hoy).length : null }
          : null;
      return correoManana(m, s, registros, hoy, diaHabilAnterior(hoy), planes.get(m.id) ?? null, lider);
    }
    case "resumen_dia":
      return resumenDia(m, equipo, s, hoy, diaHabilAnterior(hoy), ahora, { ...(resumen ?? { nombres: new Map(), construccion: null, preguntasSinRespuesta: null }), construccion: semana.get(m.id)?.construccion ?? resumen?.construccion ?? null });
    case "cierre":
      return R.cierre(equipo, s, diaDelCierre(hoy, ahora), ahora);
    case "brief":
      return R.brief(m, s, hoy, ahora, equipo);
    case "excepciones":
      return R.excepciones(m, s, hoy);
    case "pregunta_mediodia":
    case "pregunta_tarde":
      return R.pregunta(m, s, hoy);
    case "reporte_dia":
      return R.reporteDia(m, s, hoy);
    case "supervision":
      return R.supervision(m, s, equipo, hoy, ahora, rutinas);
    case "planeacion":
      return R.planeacion(equipo, s, hoy);
    case "wbr":
      return R.wbr(m, s, hoy, ahora, semana.get(m.id) ?? null);
    case "recordatorio":
      return R.recordatorio(m, s, hoy);
    case "vencidos":
      return avisoVencidosPersona(m, s, hoy);
    case "mejoras":
      return mejoras ? resumenMejoras(mejoras) : null;
  }
}

export type ResultadoRutina = { rutina: string; persona: string; entregada: boolean; motivo?: string; correo?: string; puntos?: number };

/**
 * Ejecuta una rutina. Con `forzar` (disparo manual) ignora la hora y el día;
 * con `repetir` entrega aunque ya se haya entregado hoy (opKey con sufijo).
 */
export async function ejecutarRutina(
  strapi: any,
  rutina: Rutina,
  opciones: { ahora?: Date; forzar?: boolean; repetir?: boolean; reintentar?: boolean; soloUserId?: number | null; simular?: Simulacion | null } = {},
): Promise<{ resultados: ResultadoRutina[]; deteccion?: unknown; vigia?: unknown; tablero?: unknown; caducidades?: unknown; farmacias?: unknown }> {
  if (rutina === "domingo") {
    // Domingo: la semana de dirección (domingo.ts). Una llamada al modelo por persona; si falla, reglas.
    const ahora = opciones.ahora ?? new Date();
    const r = await ejecutarDomingo(strapi, { ahora, repetir: opciones.repetir, soloUserId: opciones.soloUserId, simular: opciones.simular });
    if (opciones.forzar) await marcarCorridas(strapi, ["domingo"], ahora);
    return { resultados: r.resultados.map((x) => ({ rutina, persona: x.persona, entregada: x.entregada, motivo: x.conModelo ? "con lectura del modelo" : "prioridades por reglas", correo: x.correo })) };
  }
  const ahora = opciones.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  if (rutina === "planeador") {
    // Una llamada al modelo por persona; si falla, no hay plan y el correo sale como siempre.
    const r = await ejecutarPlaneador(strapi, { ahora, forzar: opciones.forzar, soloUserId: opciones.soloUserId, simular: opciones.simular, habiles: diasHabiles(), reparto: (d) => repartoDeLaSemana(strapi, d) });
    if (opciones.forzar) await marcarCorridas(strapi, ["planeador"], ahora);
    return { resultados: r.map((x) => ({ rutina, persona: x.persona, entregada: x.entregada, motivo: x.motivo, puntos: x.tareas })) };
  }
  if (rutina === "reparto" || rutina === "propuestas") {
    // Una llamada al modelo por semana (semana.ts); si falla, no hay propuesta y lo demás sigue igual.
    const correr = rutina === "reparto" ? ejecutarReparto : ejecutarPropuestas;
    const r = await correr(strapi, { ahora, forzar: opciones.forzar, soloUserId: opciones.soloUserId, simular: opciones.simular, habiles: diasHabiles() });
    if (opciones.forzar) await marcarCorridas(strapi, [rutina], ahora);
    return { resultados: r.map((x) => ({ rutina, ...x })) };
  }
  if (rutina === "vigia") {
    // Atención, proceso, sistema y plataforma (vigia.ts). Apagado salvo VIGIA_MODO;
    // a mano corre en sombra aunque esté apagado (sin crear tareas).
    const vigia = await ejecutarVigia(strapi, { ahora, hoy, forzar: opciones.forzar, repetir: opciones.repetir });
    if (opciones.forzar) await marcarCorridas(strapi, ["vigia"], ahora);
    return { resultados: [], vigia };
  }
  if (rutina === "farmacias") {
    // Días hábiles: revisión de cada farmacia con datos del POS (farmacias.ts).
    const farmacias = await ejecutarFarmacias(strapi, { ahora });
    if (opciones.forzar) await marcarCorridas(strapi, ["farmacias"], ahora);
    return { resultados: [], farmacias };
  }
  if (rutina === "caducidades") {
    // Lunes y jueves: una tarea de farmacia por farmacia con lo vencido y lo que caduca en 30 días.
    const caducidades = await ejecutarCaducidades(strapi, { ahora });
    if (opciones.forzar) await marcarCorridas(strapi, ["caducidades"], ahora);
    return { resultados: [], caducidades };
  }
  if (rutina === "tablero") {
    // Lunes: tablero del Dr. Parra (tablero.ts); lo que falta va a supervisión.
    const tablero = await ejecutarTablero(strapi, { ahora, repetir: opciones.repetir });
    if (opciones.forzar) await marcarCorridas(strapi, ["tablero"], ahora);
    return { resultados: [], tablero };
  }
  if (rutina === "deteccion") {
    const [s, ctx] = await Promise.all([cargarSnapshot(strapi, hoy), contextoDeAsignacion(strapi, hoy)]);
    const deteccion = await ejecutarDeteccion(strapi, s, ctx, ahora);
    await marcarCorridas(strapi, ["deteccion"], ahora);
    return { resultados: [], deteccion };
  }
  // El de la mañana incluye a dirección aunque no tenga jornada capturada (equipo.ts).
  const [equipo, funciones] = await Promise.all([rutina === "manana" ? cargarEquipoConDireccion(strapi) : cargarEquipo(strapi), rutina === "supervision" ? leerFunciones(strapi) : null]);
  const rutinas: RutinaEsperada[] = funciones?.personas ?? [];
  let s = await cargarSnapshot(strapi, hoy);
  // Correo de la mañana: registros de las 4 semanas anteriores (metas) y de esta.
  const registros = rutina === "manana" ? await cargarRegistros(strapi, sumarDias(lunesDe(hoy), -28)) : [];
  const mejoras = rutina === "mejoras" ? await cargarMejoras(strapi, ahora) : null;
  const planes = rutina === "manana" ? await planesDeHoy(strapi, hoy).catch(() => new Map()) : new Map();
  // WBR: «Construir empresa» con los objetivos que cada quien ve y, para dirección, las propuestas sin decidir.
  const semana = rutina === "wbr" || rutina === "resumen_dia" ? await extrasWbr(strapi, equipo, s, hoy).catch(() => new Map()) : new Map();
  const resumen = rutina === "resumen_dia" ? await extrasResumen(strapi, s, hoy).catch(() => null) : null;
  const dia = diaSemanaLocal(ahora);
  const minuto = aMinutos(horaLocal(ahora));
  const habil = diasHabiles().includes(dia);
  const resultados: ResultadoRutina[] = [];

  for (const m of equipo) {
    if (opciones.soloUserId && m.id !== opciones.soloUserId) continue;
    const momento = momentoRutina(m, rutina, opciones.forzar ? (rutina === "planeacion" ? 1 : rutina === "wbr" || rutina === "mejoras" ? 5 : dia) : dia);
    if (momento == null) continue;
    if (!opciones.forzar) {
      if (!habil) continue;
      // Solo dentro de su horario (regla 12): desde el momento hasta el fin de jornada.
      // El resumen del día sale después de su jornada (19:00): hasta el final del día.
      // El de la mañana: hasta 3 h después aunque su jornada termine antes (dirección no tiene jornada).
      const hasta = rutina === "resumen_dia" ? aMinutos("23:59") : rutina === "manana" ? Math.max(aMinutos(m.fin), momento + 180) : aMinutos(m.fin);
      if (minuto < momento || minuto > hasta) continue;
    }
    const base = `${rutina}:${m.documentId}:${hoy}`;
    let opKey = opciones.repetir ? `${base}:manual:${ahora.getTime()}` : base;
    // Reintentar: solo a quien ya tiene la de hoy pero sin correo enviado (sin servidor, sin correo, falló).
    if (opciones.reintentar && !opciones.repetir && (await yaEntregada(strapi, base))) {
      if (await correoEnviadoHoy(strapi, rutina, m.id, hoy)) {
        resultados.push({ rutina, persona: m.nombre, entregada: false, motivo: "ya le llegó hoy" });
        continue;
      }
      opKey = `${base}:reintento:${ahora.getTime()}`;
    }
    if (!opciones.repetir && opKey === base && (await yaEntregada(strapi, opKey))) {
      resultados.push({ rutina, persona: m.nombre, entregada: false, motivo: "ya entregada hoy" });
      continue;
    }
    // Brief: con menos de 5 pendientes, sus primeras tareas del día son de captura.
    if (rutina === "brief" && (await completarConCaptura(strapi, m, s, hoy, ahora))) s = await cargarSnapshot(strapi, hoy);
    const reporte = calcular(rutina, m, s, equipo, hoy, ahora, rutinas, registros, mejoras, planes, semana, resumen);
    // C10: el correo lleva folio y conteos; títulos y próximas acciones, solo en el panel.
    const reporteCorreo = reporte ? paraCorreo(() => calcular(rutina, m, s, equipo, hoy, ahora, rutinas, registros, mejoras, planes, semana, resumen)) : null;
    if (!reporte) {
      // 13:30 sin excepciones: no se manda nada (y tampoco se marca, por si
      // aparece una excepción antes de que termine su jornada).
      resultados.push({ rutina, persona: m.nombre, entregada: false, motivo: "nada que reportar" });
      continue;
    }
    const r = await entregar(strapi, m, TIPO[rutina], hoy, reporte, opKey, reporteCorreo ?? reporte);
    // Vencidos: se marca en cada tarea qué aviso ya se dio, para no repetirlo mañana.
    if (rutina === "vencidos" && r.creada) await marcarAvisos(strapi, (reporte.datos?.avisos as Array<{ tarea: string; aviso: string }>) ?? []);
    resultados.push({ rutina, persona: m.nombre, entregada: r.creada, correo: r.correo, puntos: reporte.items.length, motivo: r.creada ? undefined : r.correo });
  }
  if (opciones.forzar) await marcarCorridas(strapi, [rutina], ahora);
  return { resultados };
}

/** Para el resumen del día: nombres de los pacientes (para nombrarlos) y preguntas sin respuesta de hoy. */
async function extrasResumen(strapi: any, s: Awaited<ReturnType<typeof cargarSnapshot>>, hoy: string): Promise<ExtrasResumen> {
  const docs = s.casos.map((c) => c.documentId);
  const filas = docs.length ? await strapi.db.query("api::case.case").findMany({ where: { documentId: { $in: docs } }, select: ["documentId", "fullName"], limit: docs.length }) : [];
  const nombres = new Map<string, string>(filas.map((f: any) => [f.documentId, String(f.fullName ?? "")]));
  // Desde el inicio del día en Juárez (UTC−7; en horario de verano cuenta una hora de más).
  let preguntasSinRespuesta: number | null = null;
  try {
    preguntasSinRespuesta = await strapi.db.query("api::aprendizaje.aprendizaje").count({ where: { origen: "pregunta_sin_respuesta", createdAt: { $gte: new Date(`${hoy}T07:00:00Z`) } } });
  } catch {
    preguntasSinRespuesta = null;
  }
  return { nombres, construccion: null, preguntasSinRespuesta };
}

async function extrasWbr(strapi: any, equipo: Miembro[], s: Awaited<ReturnType<typeof cargarSnapshot>>, hoy: string) {
  const m = new Map<number, { construccion: Construccion; propuestas: PropuestaViernes[] }>();
  const contexto = await contextoVigente(strapi);
  if (!contexto) return m;
  const propuestas = await propuestasDeLaSemana(strapi, hoy).catch(() => []);
  for (const x of equipo) {
    const direccion = x.nivel === "direccion" || x.nivel === "direccion_medica";
    m.set(x.id, { construccion: construccionSemana(s, objetivosVisibles(contexto, x.veConfidencial), hoy), propuestas: direccion ? propuestas : [] });
  }
  return m;
}

/** Guarda en cada tarea el aviso de vencida entregado. Nunca lanza. */
async function marcarAvisos(strapi: any, avisos: Array<{ tarea: string; aviso: string }>) {
  for (const a of avisos) {
    try {
      await strapi.db.query("api::tarea.tarea").update({ where: { documentId: a.tarea }, data: { avisoVencido: a.aviso } });
    } catch (error: any) {
      strapi.log.error(`[operacion] aviso de vencida en ${a.tarea}: ${error.message}`);
    }
  }
}

/** ¿Alguna entrega de esta rutina, persona y día salió por correo? */
async function correoEnviadoHoy(strapi: any, rutina: string, userId: number, hoy: string) {
  const n = await strapi.db.query("api::entrega.entrega").count({ where: { tipo: TIPO[rutina as keyof typeof TIPO], destinatario: { id: userId }, fecha: hoy, correo: "enviado" } });
  return n > 0;
}

let ocupado = false;

export async function tick(strapi: any, ahora = new Date()) {
  if (ocupado) return; // un tick lento no se encima con el siguiente
  ocupado = true;
  try {
    const corridas: string[] = [];
    // Detección y vigía tienen su propio horario (programarOperacion).
    for (const r of RUTINAS.filter((r) => r !== "deteccion" && r !== "vigia" && r !== "tablero" && r !== "caducidades" && r !== "farmacias" && r !== "domingo")) {
      try {
        const { resultados } = await ejecutarRutina(strapi, r, { ahora });
        const n = resultados.filter((x) => x.entregada).length;
        if (n) strapi.log.info(`[operacion] ${r}: ${n} entrega(s)`);
        corridas.push(r);
      } catch (error: any) {
        strapi.log.error(`[operacion] ${r}: ${error.message}`);
      }
    }
    // Para /dashboard/configuracion: cuándo corrió cada rutina (una escritura por tick).
    await marcarCorridas(strapi, corridas, ahora);
  } finally {
    ocupado = false;
  }
}

export function programarOperacion(strapi: any) {
  // Requisitos que dictó dirección (proyectos.ts): se crean una vez, con o sin cron.
  void sembrarRequisitos(strapi);
  if (process.env.OPERACION_CRON !== "true") {
    strapi.log.info("[operacion] rutinas automáticas apagadas (OPERACION_CRON != true)");
    return;
  }
  strapi.cron.add({
    operacionTick: {
      task: ({ strapi }: { strapi: any }) => tick(strapi),
      options: { rule: "*/15 * * * *", tz: ZONA_OPERACION },
    },
    operacionDeteccion: {
      task: async ({ strapi }: { strapi: any }) => {
        try {
          const { deteccion } = await ejecutarRutina(strapi, "deteccion");
          strapi.log.info(`[operacion] detección: ${JSON.stringify(deteccion)}`);
        } catch (error: any) {
          strapi.log.error(`[operacion] detección: ${error.message}`);
        }
      },
      options: { rule: "5 */2 * * *", tz: ZONA_OPERACION },
    },
  });
  // La semana de dirección: domingo a las 18:00 (DOMINGO_HORA).
  {
    const [h, mnt] = horaDomingo().split(":").map(Number);
    strapi.cron.add({
      operacionDomingo: {
        task: async ({ strapi }: { strapi: any }) => {
          try {
            const r = await ejecutarRutina(strapi, "domingo");
            strapi.log.info(`[domingo] ${r.resultados.filter((x) => x.entregada).length} entrega(s)`);
          } catch (error: any) {
            strapi.log.error(`[domingo] ${error.message}`);
          }
        },
        options: { rule: `${mnt} ${h} * * 0`, tz: ZONA_OPERACION },
      },
    });
  }
  // Tablero del Dr. Parra: lunes 08:15 (después del reparto de las 08:00).
  strapi.cron.add({
    operacionTablero: {
      task: async ({ strapi }: { strapi: any }) => {
        try {
          const { tablero } = await ejecutarRutina(strapi, "tablero");
          strapi.log.info(`[tablero] ${JSON.stringify({ ...(tablero as any), texto: undefined })}`);
        } catch (error: any) {
          strapi.log.error(`[tablero] ${error.message}`);
        }
      },
      options: { rule: "15 8 * * 1", tz: ZONA_OPERACION },
    },
  });
  // Revisión de farmacias: lunes a sábado 09:15 (las farmacias abren en sábado).
  strapi.cron.add({
    operacionFarmacias: {
      task: async ({ strapi }: { strapi: any }) => {
        try {
          const { farmacias } = await ejecutarRutina(strapi, "farmacias");
          strapi.log.info(`[farmacias] ${JSON.stringify({ ...(farmacias as any), revisiones: undefined })}`);
        } catch (error: any) {
          strapi.log.error(`[farmacias] ${error.message}`);
        }
      },
      options: { rule: "15 9 * * 1-6", tz: ZONA_OPERACION },
    },
  });
  // Caducidades: lunes y jueves 09:00.
  strapi.cron.add({
    operacionCaducidades: {
      task: async ({ strapi }: { strapi: any }) => {
        try {
          const { caducidades } = await ejecutarRutina(strapi, "caducidades");
          strapi.log.info(`[caducidades] ${JSON.stringify(caducidades)}`);
        } catch (error: any) {
          strapi.log.error(`[caducidades] ${error.message}`);
        }
      },
      options: { rule: "0 9 * * 1,4", tz: ZONA_OPERACION },
    },
  });
  // Vigía: a sus horas, solo en días hábiles y si VIGIA_MODO no está apagado.
  if (modoVigia() !== "apagado") {
    for (const hora of horasVigia()) {
      strapi.cron.add({
        [`operacionVigia${hora.replace(":", "")}`]: {
          task: async ({ strapi }: { strapi: any }) => {
            const ahora = new Date();
            if (!diasHabiles().includes(diaSemanaLocal(ahora))) return;
            try {
              await ejecutarRutina(strapi, "vigia", { ahora });
            } catch (error: any) {
              strapi.log.error(`[vigia] ${error.message}`);
            }
          },
          options: { rule: reglaCron(hora), tz: ZONA_OPERACION },
        },
      });
    }
    strapi.log.info(`[vigia] modo ${modoVigia()}: ${horasVigia().join(", ")} en días hábiles`);
  } else {
    strapi.log.info("[vigia] apagado (VIGIA_MODO no es sombra ni activo)");
  }
  strapi.log.info(`[operacion] rutinas activas: tick cada 15 min y detección cada 2 h (${ZONA_OPERACION})`);
}
