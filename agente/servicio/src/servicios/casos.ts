/**
 * Consulta de casos. Todo pasa por GET /cases de Strapi con el JWT del usuario:
 * el especialista recibe solo sus casos y un caso ajeno responde 404, igual que
 * en el dashboard. Aquí solo se arma la consulta y se minimiza la salida.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { CAMPOS_CASO_OPERACION, minimizarCaso, terminacionTelefono } from "./privacidad.ts";

const MAX_RESULTADOS = 10;
const FORMATO_FOLIO = /^LYM-[A-Z0-9]+-[A-Z0-9]+$/i;
const FORMATO_DOCUMENT_ID = /^[a-z0-9]{20,32}$/;

function campos(): Record<string, string> {
  return Object.fromEntries(CAMPOS_CASO_OPERACION.map((c, i) => [`fields[${i}]`, c]));
}

/** Referencia a un caso: folio (LYM-2026-000123) o documentId. */
export const esquemaReferencia = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine((v) => FORMATO_FOLIO.test(v) || FORMATO_DOCUMENT_ID.test(v), "Usa el folio (LYM-…) o el documentId del caso.");

/** Caso completo para uso interno (propuestas, verificación). No se entrega al modelo. */
export async function obtenerCaso(ctx: Contexto, referencia: string): Promise<any> {
  const ref = esquemaReferencia.parse(referencia);
  if (FORMATO_FOLIO.test(ref)) {
    const r = await ctx.strapi.get("/cases", { ...campos(), "filters[caseNumber][$eqi]": ref, "pagination[pageSize]": 2 });
    const caso = r?.data?.[0];
    if (!caso) throw new ErrorDeNegocio("NOT_FOUND", `No encontré el caso ${ref}.`);
    return caso;
  }
  try {
    const r = await ctx.strapi.get(`/cases/${ref}`, campos());
    return r.data;
  } catch (error) {
    if (error instanceof ErrorDeNegocio && error.code === "NOT_FOUND") {
      throw new ErrorDeNegocio("NOT_FOUND", "No encontré ese caso.");
    }
    throw error;
  }
}

/**
 * El nombre completo del paciente llega al modelo solo en /asistente (7-dic-2026):
 * no en el grupo de WhatsApp (lo leen hasta 8 personas) ni al atender un mensaje entrante.
 */
export const conNombreCompleto = (ctx: Pick<Contexto, "canal" | "entrante">) => ctx.canal !== "grupo" && !ctx.entrante;

export async function leerCaso(ctx: Contexto, entrada: { caso: string }) {
  return minimizarCaso(await obtenerCaso(ctx, entrada.caso), { nombreCompleto: conNombreCompleto(ctx) });
}

export const esquemaBusqueda = z
  .object({
    folio: z.string().trim().min(3).max(40).optional(),
    telefono: z.string().trim().min(4).max(30).optional(),
    nombre: z.string().trim().min(2).max(80).optional(),
  })
  .strict()
  .refine((e) => e.folio || e.telefono || e.nombre, "Indica folio, teléfono o nombre.");

/**
 * Busca por folio, teléfono o nombre. Devuelve candidatos minimizados (con la
 * terminación del teléfono para confirmar) y `ambiguo` si hay más de uno: en
 * ese caso el agente debe preguntar antes de escribir nada.
 */
export async function buscarCasos(ctx: Contexto, entrada: z.input<typeof esquemaBusqueda>) {
  const e = esquemaBusqueda.parse(entrada);
  const consulta: Record<string, string | number> = { ...campos(), "pagination[pageSize]": 50, "sort[0]": "updatedAt:desc" };
  let digitos = "";
  if (e.folio) consulta["filters[caseNumber][$containsi]"] = e.folio;
  if (e.nombre) consulta["filters[fullName][$containsi]"] = e.nombre;
  if (e.telefono) {
    digitos = e.telefono.replace(/\D/g, "");
    if (digitos.length < 4) throw new ErrorDeNegocio("VALIDATION", "El teléfono debe tener al menos 4 dígitos.");
    // Strapi no normaliza teléfonos: se filtra por los últimos 4 dígitos
    // contiguos y aquí se confirma comparando solo dígitos.
    consulta["filters[phone][$contains]"] = digitos.slice(-4);
  }
  const r = await ctx.strapi.get("/cases", consulta);
  let filas: any[] = r?.data ?? [];
  if (digitos) {
    filas = filas.filter((c) => {
      const d = String(c.phone ?? "").replace(/\D/g, "");
      return d.endsWith(digitos) || digitos.endsWith(d.slice(-10));
    });
  }
  const resultados = filas.slice(0, MAX_RESULTADOS).map((c) => ({
    ...minimizarCaso(c, { nombreCompleto: conNombreCompleto(ctx) }),
    telefonoTermina: terminacionTelefono(c.phone),
  }));
  return { total: filas.length, ambiguo: filas.length > 1, resultados };
}

/** Casos abiertos con indicación quirúrgica (sí/no sé) o intención de costo/agenda. */
export async function listarProspectos(ctx: Contexto) {
  const r = await ctx.strapi.get("/cases", {
    ...campos(),
    "filters[$and][0][estado][$notIn][0]": "closed_won",
    "filters[$and][0][estado][$notIn][1]": "closed_lost",
    "filters[$and][1][$or][0][surgeryIndicated][$in][0]": "yes",
    "filters[$and][1][$or][0][surgeryIndicated][$in][1]": "unsure",
    "filters[$and][1][$or][1][intent][$in][0]": "cost",
    "filters[$and][1][$or][1][intent][$in][1]": "schedule",
    "sort[0]": "updatedAt:desc",
    "pagination[pageSize]": 100,
  });
  const filas: any[] = r?.data ?? [];
  return { total: r?.meta?.pagination?.total ?? filas.length, prospectos: filas.map((c) => minimizarCaso(c, { nombreCompleto: conNombreCompleto(ctx) })) };
}
