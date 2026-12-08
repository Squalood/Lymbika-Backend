/**
 * Compromisos del equipo desde /asistente (parte 4 del planeador, dic-2026).
 *
 * Alguien escribe «quedamos en…» o pega el texto de un grupo de WhatsApp. El
 * modelo extrae cada compromiso (qué, quién, para cuándo) y llama a
 * proponer_compromisos con eso, nunca con el texto pegado: el texto no llega
 * a esta herramienta, no se guarda y no va a ninguna nota. Cada compromiso es
 * una propuesta de tarea (botón Aprobar); hasta aprobarla no se crea nada.
 *
 * Sin datos de pacientes: aquí se descarta lo que trae folio, correo o
 * teléfono, y Strapi además rechaza nombres de pacientes (origen
 * "compromiso"). Nunca desde un mensaje entrante ni desde el grupo (C5).
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { diaJuarez } from "./claves.ts";
import { emitirAccion } from "./propuestas.ts";
import { resolverMiembro } from "./tareas.ts";

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.");
export const MAX_COMPROMISOS = 8;

export const esquemaCompromisos = z
  .object({
    compromisos: z
      .array(
        z
          .object({
            que: z.string().trim().min(8).max(200).describe("Qué se comprometió, empezando con verbo y sin datos de pacientes («Enviar la propuesta de convenio al hospital»)."),
            responsable: z.string().trim().min(1).max(80).describe('Nombre de quien quedó en hacerlo (del equipo) o "yo".'),
            fecha: FECHA.describe("Para cuándo (YYYY-MM-DD). Si dijeron «el jueves», la fecha de ese jueves."),
            objetivo: z.string().trim().max(200).optional().describe("Si se liga a un objetivo o compromiso del contexto de empresa, cópialo tal cual."),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_COMPROMISOS),
  })
  .strict();
export type EntradaCompromisos = z.input<typeof esquemaCompromisos>;

/** Lo que nunca va en un compromiso: folio, correo o teléfono (las fechas no cuentan como teléfono). */
export function datoSensible(texto: string): string | null {
  const t = texto.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ");
  if (/\bLYM-[A-Z0-9-]+/i.test(t)) return "trae un folio de caso";
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(t)) return "trae un correo";
  if (/\+?\d[\d\s().-]{6,}\d/.test(t)) return "trae un teléfono";
  return null;
}

export const puedeCapturar = (ctx: Pick<Contexto, "entrante" | "canal">) => !ctx.entrante && ctx.canal !== "grupo";

export async function proponerCompromisos(ctx: Contexto, entrada: EntradaCompromisos) {
  if (!puedeCapturar(ctx)) throw new ErrorDeNegocio("FORBIDDEN", "Los compromisos se capturan desde el asistente, no desde mensajes de contactos ni del grupo.");
  const e = esquemaCompromisos.parse(entrada);
  const hoy = diaJuarez(ctx.ahora());
  const propuestas: string[] = [];
  const descartados: Array<{ que: string; motivo: string; opciones?: string[] }> = [];
  for (const c of e.compromisos) {
    const sensible = datoSensible(`${c.que} ${c.objetivo ?? ""}`);
    if (sensible) {
      // Ni el texto: solo que se descartó y por qué.
      descartados.push({ que: "(omitido)", motivo: `${sensible}; escríbelo sin datos del paciente` });
      continue;
    }
    if (c.fecha < hoy) {
      descartados.push({ que: c.que, motivo: "la fecha ya pasó" });
      continue;
    }
    let quien: { documentId: string; nombre: string };
    try {
      quien = await resolverMiembro(ctx, c.responsable);
    } catch (error) {
      if (error instanceof ErrorDeNegocio && (error.code === "AMBIGUOUS" || error.code === "NOT_FOUND")) {
        descartados.push({ que: c.que, motivo: error.message, opciones: (error.detalle as { opciones?: string[] } | undefined)?.opciones });
        continue;
      }
      throw error;
    }
    const p = emitirAccion(ctx, {
      k: "tarea",
      titulo: "Compromiso",
      casoDocumentId: null,
      folio: null,
      // La nota es fija: el texto pegado nunca se guarda.
      nota: "Compromiso capturado en el asistente.",
      cambios: [
        { campo: "Compromiso", actual: null, propuesto: c.que },
        { campo: "Responsable", actual: null, propuesto: quien.nombre },
        { campo: "Para", actual: null, propuesto: c.fecha },
        ...(c.objetivo ? [{ campo: "Objetivo", actual: null, propuesto: c.objetivo }] : []),
      ],
      datos: { titulo: c.que, responsable: quien.documentId, vencimiento: c.fecha, tipoTrabajo: "administracion_apoyo", origen: "compromiso", ...(c.objetivo ? { objetivo: c.objetivo } : {}) },
    });
    propuestas.push(p.propuestaId);
  }
  return {
    propuestas,
    descartados,
    aviso: "Cada compromiso es una propuesta: se crea como tarea solo con el botón Aprobar. El texto que pegaste no se guarda.",
  };
}
