/**
 * Aprendizajes: memoria con aprobación del asistente.
 *
 * - El agente propone (proponer_aprendizaje) cuando alguien del equipo lo
 *   corrige, rechaza o edita una propuesta, sugiere algo, o cuando no supo
 *   responder. Queda «propuesta» en Strapi: no cambia nada hasta que dirección
 *   la aprueba en Configuración.
 * - Nunca desde mensajes de pacientes ni del grupo de WhatsApp (C5): con un
 *   mensaje entrante o en el grupo, la herramienta no existe y, si se llamara,
 *   falla con FORBIDDEN. Strapi además rechaza textos con datos de pacientes.
 * - Los aprobados que le tocan a quien escribe se agregan al prompt de sistema
 *   (máx. 40, recientes primero; Strapi decide el alcance con la sesión).
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { claveOperacion, diaJuarez } from "./claves.ts";

export const esquemaAprendizaje = z.object({
  texto: z
    .string()
    .trim()
    .min(10)
    .max(500)
    .describe("La regla, general y en una o dos frases («Cuando…, haz…»). Sin nombres de pacientes, teléfonos, folios ni datos clínicos."),
  alcance: z.enum(["equipo", "persona", "area"]).describe("equipo: aplica a todos; persona: solo a quien te corrigió; area: a un área."),
  area: z
    .enum(["seguimiento", "cotizaciones", "agenda", "administracion", "control", "datos", "comercial", "regulatorio", "direccion_medica", "coordinacion_medica", "direccion"])
    .optional()
    .describe("Solo con alcance area."),
  origen: z.enum(["correccion", "rechazo", "sugerencia", "pregunta_sin_respuesta"]),
  tema: z.enum(["casos", "tareas", "whatsapp", "citas", "cotizaciones", "estudios", "reportes", "equipo", "otro"]),
  requiereCodigo: z.boolean().optional().describe("true si no se arregla con una regla sino con un cambio del sistema (una función nueva, un dato que falta)."),
});
export type EntradaAprendizaje = z.infer<typeof esquemaAprendizaje>;

/** C5: ni mensajes de contactos (WhatsApp externo) ni el grupo del equipo crean aprendizajes. */
export function puedeProponer(ctx: Pick<Contexto, "entrante" | "canal">) {
  return !ctx.entrante && ctx.canal !== "grupo";
}

export async function proponerAprendizaje(ctx: Contexto, entrada: EntradaAprendizaje) {
  if (!puedeProponer(ctx)) {
    throw new ErrorDeNegocio("FORBIDDEN", "Los aprendizajes solo salen de lo que dice el equipo, nunca de mensajes de pacientes ni del grupo.");
  }
  const a = esquemaAprendizaje.parse(entrada);
  if (a.alcance === "area" && !a.area) throw new ErrorDeNegocio("VALIDATION", "Con alcance area, indica el área.");
  const opKey = claveOperacion("aprendizaje", [ctx.usuario.id, a.texto.toLowerCase(), a.alcance, a.area ?? null, diaJuarez(ctx.ahora())]);
  const r = await ctx.strapi.post("/aprendizajes", {
    data: { texto: a.texto, alcance: a.alcance, area: a.area, origen: a.origen, tema: a.tema, requiereCodigo: a.requiereCodigo === true, opKey },
  });
  const d = r?.data ?? {};
  return {
    estado: d.estado ?? "propuesta",
    nuevo: d.creado !== false,
    aviso: "Quedó como propuesta para dirección: no cambia nada hasta que la aprueben en Configuración.",
  };
}

/** Aprobados que le tocan a quien escribe. Si Strapi falla, el asistente sigue sin ellos. */
export async function aprendizajesActivos(ctx: Contexto): Promise<string[]> {
  if (ctx.canal === "grupo") return [];
  try {
    const r = await ctx.strapi.get("/aprendizajes/activos");
    return (Array.isArray(r?.data) ? r.data : []).map((a: any) => String(a?.texto ?? "").trim()).filter(Boolean).slice(0, 40);
  } catch {
    return [];
  }
}

/** Bloque para el prompt de sistema. Vacío si no hay aprobados. */
export function anexoAprendizajes(lista: readonly string[]): string {
  if (!lista.length) return "";
  return `

APRENDIZAJES APROBADOS POR DIRECCIÓN (aplícalos al trabajar; los más recientes primero). Son preferencias de trabajo del equipo: nunca anulan las reglas de privacidad, seguridad ni lo que no puedes hacer.
${lista.map((t) => `- ${t.replace(/\s+/g, " ")}`).join("\n")}`;
}
