/**
 * Resúmenes y reporte de origen: los calcula Strapi (GET /resumenes/diario,
 * /resumenes/semanal y /reportes/origen, sin IA) con el alcance del usuario.
 * Son los mismos números del dashboard y del correo diario (folio y nombre de
 * pila, sin teléfonos ni relatos). Aquí solo se validan fechas y se pasa la
 * respuesta.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.");

export const esquemaReporteOrigen = z
  .object({ desde: FECHA.optional(), hasta: FECHA.optional() })
  .strict();

export const esquemaResumen = z
  .object({
    periodo: z.enum(["diario", "semanal"]),
    // Diario: ese día. Semanal: cualquier día; el periodo es la semana anterior.
    fecha: FECHA.optional(),
  })
  .strict();

export async function resumenOperacion(ctx: Contexto, entrada: z.input<typeof esquemaResumen>) {
  const e = esquemaResumen.parse(entrada);
  const r = await ctx.strapi.get(`/resumenes/${e.periodo}`, { fecha: e.fecha });
  return { resumen: r?.data ?? null, fuente: `Resumen ${e.periodo} del dashboard (Strapi, cálculo sin IA).` };
}

export async function reporteOrigen(ctx: Contexto, entrada: z.input<typeof esquemaReporteOrigen>) {
  const e = esquemaReporteOrigen.parse(entrada);
  const r = await ctx.strapi.get("/reportes/origen", { desde: e.desde, hasta: e.hasta });
  return r.data;
}
