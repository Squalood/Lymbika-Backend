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

import { ZONA_OPERACION, hoyLocal } from "../../case/utils/fechas";
import { ejecutarDeteccion } from "./deteccion";
import { entregar, type TipoEntrega, yaEntregada } from "./entregar";
import { aMinutos, cargarEquipo, diaSemanaLocal, horaLocal, type Miembro, momentoDe } from "./equipo";
import * as R from "./rutinas";
import { cargarSnapshot } from "./snapshot";
import { contextoDeAsignacion } from "./tareas";

export const RUTINAS = [
  "brief",
  "excepciones",
  "pregunta_mediodia",
  "pregunta_tarde",
  "reporte_dia",
  "supervision",
  "planeacion",
  "wbr",
  "deteccion",
] as const;
export type Rutina = (typeof RUTINAS)[number];

const TIPO: Record<Exclude<Rutina, "deteccion">, TipoEntrega> = {
  brief: "brief",
  excepciones: "excepciones",
  pregunta_mediodia: "pregunta",
  pregunta_tarde: "pregunta",
  reporte_dia: "reporte_dia",
  supervision: "supervision",
  planeacion: "planeacion",
  wbr: "wbr",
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
    case "brief":
    case "excepciones":
    case "pregunta_mediodia":
    case "pregunta_tarde":
    case "reporte_dia":
      // Dirección solo decisiones y excepciones de su nivel: brief y excepciones.
      if (m.nivel === "direccion" && !["brief", "excepciones"].includes(rutina)) return null;
      return momentoDe(m, rutina);
    case "supervision":
      if (!m.areas.includes("control")) return null;
      return aMinutos("17:30") >= ini && aMinutos("17:30") <= fin ? aMinutos("17:30") : Math.max(ini, fin - 30);
    case "planeacion":
      if (diaSemana !== 1) return null;
      if (!(m.areas.includes("control") || m.nivel === "direccion" || m.nivel === "direccion_medica")) return null;
      return dentroOInicio(aMinutos("09:00"));
    case "wbr":
      if (diaSemana !== 5) return null;
      if (!(m.areas.includes("control") || m.nivel === "direccion" || m.nivel === "direccion_medica")) return null;
      return dentroOInicio(aMinutos("09:00"));
    default:
      return null;
  }
}

export function calcular(rutina: Exclude<Rutina, "deteccion">, m: Miembro, s: Awaited<ReturnType<typeof cargarSnapshot>>, equipo: Miembro[], hoy: string, ahora: Date) {
  switch (rutina) {
    case "brief":
      return R.brief(m, s, hoy, ahora);
    case "excepciones":
      return R.excepciones(m, s, hoy);
    case "pregunta_mediodia":
    case "pregunta_tarde":
      return R.pregunta(m, s, hoy);
    case "reporte_dia":
      return R.reporteDia(m, s, hoy);
    case "supervision":
      return R.supervision(m, s, equipo, hoy, ahora);
    case "planeacion":
      return R.planeacion(equipo, s, hoy);
    case "wbr":
      return R.wbr(m, s, hoy, ahora);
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
  opciones: { ahora?: Date; forzar?: boolean; repetir?: boolean; soloUserId?: number | null } = {},
): Promise<{ resultados: ResultadoRutina[]; deteccion?: unknown }> {
  const ahora = opciones.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  if (rutina === "deteccion") {
    const [s, ctx] = await Promise.all([cargarSnapshot(strapi, hoy), contextoDeAsignacion(strapi, hoy)]);
    return { resultados: [], deteccion: await ejecutarDeteccion(strapi, s, ctx, ahora) };
  }
  const equipo = await cargarEquipo(strapi);
  const s = await cargarSnapshot(strapi, hoy);
  const dia = diaSemanaLocal(ahora);
  const minuto = aMinutos(horaLocal(ahora));
  const habil = diasHabiles().includes(dia);
  const resultados: ResultadoRutina[] = [];

  for (const m of equipo) {
    if (opciones.soloUserId && m.id !== opciones.soloUserId) continue;
    const momento = momentoRutina(m, rutina, opciones.forzar ? (rutina === "planeacion" ? 1 : rutina === "wbr" ? 5 : dia) : dia);
    if (momento == null) continue;
    if (!opciones.forzar) {
      if (!habil) continue;
      // Solo dentro de su horario (regla 12): desde el momento hasta el fin de jornada.
      if (minuto < momento || minuto > aMinutos(m.fin)) continue;
    }
    const base = `${rutina}:${m.documentId}:${hoy}`;
    const opKey = opciones.repetir ? `${base}:manual:${ahora.getTime()}` : base;
    if (!opciones.repetir && (await yaEntregada(strapi, opKey))) {
      resultados.push({ rutina, persona: m.nombre, entregada: false, motivo: "ya entregada hoy" });
      continue;
    }
    const reporte = calcular(rutina, m, s, equipo, hoy, ahora);
    if (!reporte) {
      // 13:30 sin excepciones: no se manda nada (y tampoco se marca, por si
      // aparece una excepción antes de que termine su jornada).
      resultados.push({ rutina, persona: m.nombre, entregada: false, motivo: "nada que reportar" });
      continue;
    }
    const r = await entregar(strapi, m, TIPO[rutina], hoy, reporte, opKey);
    resultados.push({ rutina, persona: m.nombre, entregada: r.creada, correo: r.correo, puntos: reporte.items.length, motivo: r.creada ? undefined : r.correo });
  }
  return { resultados };
}

let ocupado = false;

export async function tick(strapi: any, ahora = new Date()) {
  if (ocupado) return; // un tick lento no se encima con el siguiente
  ocupado = true;
  try {
    for (const r of RUTINAS.filter((r) => r !== "deteccion")) {
      try {
        const { resultados } = await ejecutarRutina(strapi, r, { ahora });
        const n = resultados.filter((x) => x.entregada).length;
        if (n) strapi.log.info(`[operacion] ${r}: ${n} entrega(s)`);
      } catch (error: any) {
        strapi.log.error(`[operacion] ${r}: ${error.message}`);
      }
    }
  } finally {
    ocupado = false;
  }
}

export function programarOperacion(strapi: any) {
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
  strapi.log.info(`[operacion] rutinas activas: tick cada 15 min y detección cada 2 h (${ZONA_OPERACION})`);
}
