/**
 * Reporte de origen: lo calcula Strapi (GET /reportes/origen, sin IA) con el
 * alcance del usuario. Aquí solo se valida el rango y se pasa la respuesta,
 * que son conteos sin datos de pacientes.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.");

export const esquemaReporteOrigen = z
  .object({ desde: FECHA.optional(), hasta: FECHA.optional() })
  .strict();

export async function reporteOrigen(ctx: Contexto, entrada: z.input<typeof esquemaReporteOrigen>) {
  const e = esquemaReporteOrigen.parse(entrada);
  const r = await ctx.strapi.get("/reportes/origen", { desde: e.desde, hasta: e.hasta });
  return r.data;
}
