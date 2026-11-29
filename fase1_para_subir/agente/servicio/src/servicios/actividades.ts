/**
 * Bitácora del caso desde el agente. El modelo solo puede registrar notas
 * (`tipo: nota`); las capturas las registra `aplicarPropuesta` y los cambios de
 * etapa los registra Strapi solo. El autor lo pone Strapi con el JWT.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { obtenerCaso, esquemaReferencia } from "./casos.ts";
import { claveOperacion, diaJuarez } from "./claves.ts";

export const esquemaNota = z
  .object({
    caso: esquemaReferencia,
    texto: z.string().trim().min(1).max(4000),
  })
  .strict();

export async function registrarActividad(ctx: Contexto, entrada: z.input<typeof esquemaNota>) {
  const e = esquemaNota.parse(entrada);
  const caso = await obtenerCaso(ctx, e.caso);
  const opKey = claveOperacion("nota", [ctx.usuario.id, caso.documentId, e.texto, diaJuarez(ctx.ahora())]);
  const r = await ctx.strapi.post("/actividades", {
    data: { caso: caso.documentId, tipo: "nota", texto: e.texto, opKey },
  });
  return {
    actividad: { documentId: r.data.documentId, folio: caso.caseNumber, tipo: r.data.tipo, fecha: r.data.fecha },
    duplicado: Boolean(r.meta?.duplicado),
  };
}
