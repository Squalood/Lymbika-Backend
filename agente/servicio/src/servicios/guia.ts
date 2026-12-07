/**
 * Guía operativa y directorio del equipo: para que cualquier integrante pueda
 * preguntar qué hacer, dónde está la información, a quién acudir y cómo
 * resolver un pendiente. Los procedimientos viven en Strapi (se editan en el
 * admin) y el directorio sale de los perfiles del equipo; aquí solo se
 * consultan, con el JWT del usuario. Lo confidencial lo filtra Strapi.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";

export const AREAS = ["seguimiento", "cotizaciones", "agenda", "administracion", "control", "datos", "direccion_medica", "coordinacion_medica", "direccion"] as const;

export const esquemaGuia = z
  .object({
    pregunta: z.string().trim().min(2).max(300),
    area: z.enum(AREAS).optional(),
  })
  .strict();

export async function guiaOperativa(ctx: Contexto, entrada: z.input<typeof esquemaGuia>) {
  const e = esquemaGuia.parse(entrada);
  const r = await ctx.strapi.get("/procedimientos", { q: e.pregunta, ...(e.area ? { area: e.area } : {}) });
  const procedimientos = r?.data ?? [];
  return {
    procedimientos,
    encontrados: procedimientos.length,
    fuente: r?.meta?.fuente ?? "Guía operativa (Strapi).",
    ...(procedimientos.length ? {} : { sugerencia: "No hay un procedimiento escrito para esto: consulta directorio_equipo para saber a quién acudir." }),
  };
}

export const esquemaDirectorio = z.object({ area: z.enum(AREAS).optional() }).strict();

export async function directorioEquipo(ctx: Contexto, entrada: z.input<typeof esquemaDirectorio>) {
  const e = esquemaDirectorio.parse(entrada);
  const r = await ctx.strapi.get("/operacion/equipo", e.area ? { area: e.area } : {});
  // El identificador interno (lo usa el aviso de WhatsApp) no le sirve al modelo: fuera.
  const equipo = (r?.data ?? []).map(({ documentId: _id, ...resto }: any) => resto);
  return { equipo, fuente: r?.meta?.fuente ?? "Perfiles del equipo (Strapi)." };
}
