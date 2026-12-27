/**
 * Indicaciones médicas de la cirugía (26-dic-2026, Dr. Parra): dieta, soluciones, cuidados y
 * medicamentos con dosis, vía, frecuencia y duración. Los avisos solo señalan; nunca cambian lo
 * escrito. Decide el médico.
 */

import { reconocer } from "./medicamentos";

export type Medicamento = { nombre: string; dosis: string; via: string; frecuencia: string; duracion: string };
export type Indicaciones = { dieta: string; soluciones: string[]; cuidados: string[]; medicamentos: Medicamento[] };

const t = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const lista = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => t(x, max)).filter(Boolean).slice(0, 30) : []);

export function limpiarIndicaciones(v: unknown): Indicaciones {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const meds = Array.isArray(o.medicamentos) ? o.medicamentos : [];
  return {
    dieta: t(o.dieta, 400),
    soluciones: lista(o.soluciones, 300),
    cuidados: lista(o.cuidados, 300),
    medicamentos: meds
      .slice(0, 30)
      .map((m: any) => ({ nombre: t(m?.nombre, 120), dosis: t(m?.dosis, 60), via: t(m?.via, 40), frecuencia: t(m?.frecuencia, 60), duracion: t(m?.duracion, 60) }))
      .filter((m) => m.nombre),
  };
}

/** Texto plano para la hoja (mientras no hay formato autorizado del hospital, solo vista previa). */
export function textoIndicaciones(i: Indicaciones): string {
  const partes: string[] = [];
  if (i.dieta) partes.push(`Dieta: ${i.dieta}`);
  if (i.soluciones.length) partes.push(`Soluciones:\n${i.soluciones.map((s) => `- ${s}`).join("\n")}`);
  if (i.cuidados.length) partes.push(`Cuidados:\n${i.cuidados.map((s) => `- ${s}`).join("\n")}`);
  if (i.medicamentos.length)
    partes.push(`Medicamentos:\n${i.medicamentos.map((m) => `- ${m.nombre} ${m.dosis} ${m.via} ${m.frecuencia}${m.duracion ? ` por ${m.duracion}` : ""}`.replace(/\s+/g, " ")).join("\n")}`);
  return partes.join("\n\n").slice(0, 6000);
}

const sin = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const UNIDADES = /^(mg|g|gr|mcg|µg|ug|ml|mL|l|ui|u|meq|mg\/kg|mcg\/kg|gotas?|tabletas?|tab|capsulas?|cap|ampolletas?|amp|sobres?|puff|disparos?|%|aplicaci[oó]n(es)?|unidades?)$/i;


/** ¿Termina como si se hubiera cortado? («cada», «por», «de», guion o paréntesis abierto). */
function cortado(s: string): boolean {
  const x = sin(s).trim();
  if (!x) return false;
  if (/[-–(,/]$/.test(x)) return true;
  if ((x.match(/\(/g) ?? []).length > (x.match(/\)/g) ?? []).length) return true;
  return /\s(de|del|cada|por|con|y|en|a|para|al|o|hasta|via)$/.test(x);
}

/** Unidades que no son las de siempre (o número sin unidad). */
function unidadRara(dosis: string): string | null {
  const d = dosis.trim();
  if (!d) return null;
  const m = d.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!m) return null;
  const unidad = m[2].trim();
  if (!unidad) return `«${d}» sin unidad`;
  return UNIDADES.test(unidad) ? null : `unidad «${unidad}»`;
}

export type Aviso = { tipo: "alergias" | "aine_doble" | "antibiotico_sin_duracion" | "unidad" | "cortado" | "no_revisado"; texto: string };

/** «Ketorolaco» o «Dynastat (parecoxib)»: así se nombra cada uno en el aviso. */
const nombrar = (escrito: string, r: { sustancia: string; marca: string | null }) => (r.marca ? `${escrito.trim()} (${r.sustancia})` : escrito.trim());

export function avisosIndicaciones(i: Indicaciones, alergias: string | null | undefined): Aviso[] {
  const avisos: Aviso[] = [];
  if (!alergias || !alergias.trim()) avisos.push({ tipo: "alergias", texto: "Alergias sin capturar." });
  const leidos = i.medicamentos.map((m) => ({ m, r: reconocer(m.nombre) }));
  // Marca + genérico, marca + marca o el mismo dos veces: cuenta cada renglón que sea antiinflamatorio.
  const aines = leidos.filter((x) => x.r?.grupo === "aine");
  if (aines.length >= 2) {
    const mismo = new Set(aines.map((x) => x.r!.sustancia)).size === 1;
    const nombres = aines.map((x) => nombrar(x.m.nombre, x.r!));
    const lista = nombres.length === 2 ? nombres.join(" y ") : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
    const cuantos = aines.length === 2 ? "Dos" : String(aines.length);
    avisos.push({ tipo: "aine_doble", texto: `${mismo ? `El mismo antiinflamatorio ${aines.length === 2 ? "dos" : cuantos} veces` : `${cuantos} antiinflamatorios juntos`}: ${lista}.` });
  }
  for (const { m, r } of leidos) {
    if (!r) avisos.push({ tipo: "no_revisado", texto: `No pude revisar: ${m.nombre}. No está en la lista de medicamentos que reconozco; revísalo tú.` });
    else if (r.grupo === "antibiotico" && !m.duracion) avisos.push({ tipo: "antibiotico_sin_duracion", texto: `${nombrar(m.nombre, r)}: antibiótico sin duración.` });
    const u = unidadRara(m.dosis);
    if (u) avisos.push({ tipo: "unidad", texto: `${m.nombre}: ${u}.` });
  }
  const textos: Array<[string, string]> = [
    ["Dieta", i.dieta],
    ...i.soluciones.map((s): [string, string] => ["Soluciones", s]),
    ...i.cuidados.map((s): [string, string] => ["Cuidados", s]),
    ...i.medicamentos.flatMap((m): Array<[string, string]> => [[m.nombre, m.dosis], [m.nombre, m.frecuencia], [m.nombre, m.duracion]]),
  ];
  for (const [donde, s] of textos) if (cortado(s)) avisos.push({ tipo: "cortado", texto: `${donde}: el texto parece cortado («${s.slice(-40)}»).` });
  return avisos;
}
