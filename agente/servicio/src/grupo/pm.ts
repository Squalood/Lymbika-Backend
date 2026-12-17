/**
 * PM del grupo (lado del servicio). Strapi arma los textos, guarda las listas
 * del día y aplica las respuestas (src/api/operacion/utils/pm-grupo.ts); aquí:
 *
 * - `interpretarRespuesta`: «1 hecho», «2 y 3 listo», «4 no contesta»,
 *   «1 bloqueado porque falta el estudio», «2 en curso». Reglas, sin modelo.
 * - `programarPm`: publica a sus horas (GRUPO_PM_HORAS, por defecto 09:00,
 *   12:30, 16:30 y 18:00) en días hábiles. Strapi recuerda si ya salió cada
 *   momento (sobrevive reinicios); se marca solo si Meta aceptó el mensaje.
 *
 * Apagado salvo GRUPO_PM=1. Con el PM encendido no sale el resumen viejo de la
 * mañana: el PM lo reemplaza con la lista numerada.
 */

import type { ConfigGrupo } from "./config.ts";
import { momentoJuarez } from "./grupo.ts";
import type { StrapiGrupo } from "./strapi-grupo.ts";

export const MOMENTOS = ["manana", "mediodia", "tarde", "cierre"] as const;
export type Momento = (typeof MOMENTOS)[number];
export type AccionPm = "hecho" | "no_contesta" | "bloqueado" | "en_curso";
export type Respuesta = { numeros: number[]; accion: AccionPm; nota: string };

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const PALABRAS: Array<[RegExp, AccionPm]> = [
  [/^(hecho|hecha|hechos|hechas|listo|lista|listos|listas|ya quedo|ya quedaron|terminado|terminada|ok|✅)/, "hecho"],
  [/^(no contesta|no contestan|no contesto|no responde|no respondio|sin respuesta|no me contesta)/, "no_contesta"],
  [/^(bloqueado|bloqueada|bloqueados|bloqueadas|atorado|atorada|detenido|detenida)/, "bloqueado"],
  [/^(en curso|en eso|empece|empezado|empezada|trabajando|lo estoy haciendo)/, "en_curso"],
];

/**
 * «1 hecho», «1, 2 y 3 listo», «#2 no contesta», «3 bloqueado porque falta X».
 * Null si no es una respuesta de PM (el mensaje sigue su camino normal).
 */
export function interpretarRespuesta(texto: string): Respuesta | null {
  const m = /^\s*#?(\d{1,2}(?:\s*(?:,|y|e|&)\s*#?\d{1,2})*)\s*[-:.)]?\s+(.+)$/i.exec(texto.trim());
  if (!m) return null;
  const numeros = [...new Set(m[1].split(/\s*(?:,|y|e|&)\s*/i).map((x) => Number(x.replace("#", ""))))].filter((n) => n >= 1 && n <= 20);
  if (!numeros.length) return null;
  const resto = m[2].trim();
  const r = sinAcentos(resto);
  for (const [patron, accion] of PALABRAS) {
    const p = patron.exec(r);
    if (!p) continue;
    // La nota es lo que sigue a la palabra clave, sin «porque», «:» o «-».
    const nota = resto.slice(p[0].length).replace(/^[\s,:;.-]*(?:(?:porque|por que|xq|pq|ya que)(?=[\s,:;]|$))?[\s,:;-]*/i, "").trim();
    return { numeros, accion, nota: nota.slice(0, 300) };
  }
  return null;
}

/** "09:00,12:30,16:30,18:00" → minutos por momento. Inválido → por defecto. */
export function leerHorasPm(valor: string | null | undefined): Record<Momento, number> {
  const defecto = [9 * 60, 12 * 60 + 30, 16 * 60 + 30, 18 * 60];
  const partes = (valor ?? "").split(",").map((h) => /^(\d{1,2}):(\d{2})$/.exec(h.trim()));
  const ok = partes.length === 4 && partes.every((p) => p && Number(p[1]) < 24 && Number(p[2]) < 60);
  const mins = ok ? partes.map((p) => Number(p![1]) * 60 + Number(p![2])) : defecto;
  const ordenadas = mins.every((x, i) => i === 0 || x > mins[i - 1]);
  const v = ordenadas ? mins : defecto;
  return { manana: v[0], mediodia: v[1], tarde: v[2], cierre: v[3] };
}

/** Qué momento toca ahora (desde su hora y por 2 h, si el servicio arrancó tarde), o null. */
export function momentoQueToca(c: NonNullable<ConfigGrupo["pm"]>, fecha: Date): Momento | null {
  const { dia, minutos } = momentoJuarez(fecha);
  if (!c.activo || !c.dias.includes(dia)) return null;
  // El más reciente que ya empezó (si se juntan dos, el último manda; el anterior ya no tiene caso).
  for (const m of [...MOMENTOS].reverse()) if (minutos >= c.horas[m] && minutos < c.horas[m] + 120) return m;
  return null;
}

export async function pasadaPm(
  c: ConfigGrupo,
  strapi: Pick<StrapiGrupo, "pm" | "pmEnviado">,
  publicar: (texto: string) => Promise<string | null>,
  ahora: Date,
): Promise<{ momento: Momento | null; resultado: "fuera_de_horario" | "sin_grupo" | "ya_enviado" | "sin_pendientes" | "enviado" }> {
  if (!c.grupoId) return { momento: null, resultado: "sin_grupo" };
  const momento = c.pm ? momentoQueToca(c.pm, ahora) : null;
  if (!momento) return { momento, resultado: "fuera_de_horario" };
  const r = await strapi.pm(momento);
  if (!r || r.yaEnviado) return { momento, resultado: "ya_enviado" };
  if (!r.texto) {
    await strapi.pmEnviado(momento);
    return { momento, resultado: "sin_pendientes" };
  }
  const id = await publicar(r.texto);
  if (!id) throw new Error(`Meta no devolvió id del mensaje del PM (${momento}).`);
  await strapi.pmEnviado(momento);
  return { momento, resultado: "enviado" };
}

/** Revisa cada 5 min si toca publicar. Devuelve la función para detenerlo. */
export function programarPm(c: ConfigGrupo, strapi: StrapiGrupo, publicar: (texto: string) => Promise<string | null>) {
  let corriendo = false;
  const tic = async () => {
    if (corriendo) return;
    corriendo = true;
    try {
      const r = await pasadaPm(c, strapi, publicar, new Date());
      if (r.resultado === "enviado" || r.resultado === "sin_pendientes") console.log(JSON.stringify({ origen: "grupo", evento: "pm", ...r }));
    } catch (error) {
      console.error(JSON.stringify({ origen: "grupo", evento: "error_pm", error: error instanceof Error ? error.message : String(error) }));
    } finally {
      corriendo = false;
    }
  };
  const t = setInterval(tic, 5 * 60_000);
  t.unref();
  void tic();
  return () => clearInterval(t);
}

/**
 * «ya envié…», «ya quedó…», «listo…»: aviso de algo terminado. Strapi decide si
 * corresponde a un pendiente (misma expresión que AVISO_HECHO en
 * operacion/utils/pm-grupo.ts; el servicio no importa código de Strapi).
 */
export const AVISO_HECHO = /\b(?:ya\s+(?:envi[eé]|mand[eé]|qued[oó]|qued[aá]ron|est[aá]n?|termin[eé]|sub[ií]|entregu[eé]|hice|pagu[eé]|llam[eé]|cerr[eé]|captur[eé]|registr[eé]|actualic[eé])|list[oa]s?\b|terminad[oa]s?|entregad[oa]s?)/i;
