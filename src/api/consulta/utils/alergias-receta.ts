/**
 * Alergias contra la receta, por SUSTANCIA (28-dic-2026, Dr. Parra: «chocaConAlergia compara nombres y
 * no reconoce marcas»). Cada línea se compara por lo que contiene según el catálogo (sal, composición y
 * principios activos), no por el nombre comercial: Bactrim → sulfametoxazol, Voltaren → diclofenaco.
 *
 *  - Las alergias anotadas se leen por partes; lo negado («sin alergias a X») no cuenta y no apaga lo
 *    demás («…, alérgico a Y»). Una familia («sulfas», «AINEs», «penicilina») cubre sus sustancias.
 *  - Combinados: se revisan todos sus componentes.
 *  - Sin sustancia capturada o escrito a mano (y sin reconocer el nombre): «No pude comprobarlo».
 *  - Se devuelven todos los conflictos. Dejar uno pide motivo (`alergia` en la línea), ligado a la
 *    huella de las alergias y sustancias: si cambian, vuelve a ser conflicto.
 * Pura: sin base de datos. El controller junta las sustancias del catálogo.
 */
import { createHash } from "node:crypto";

export const sin = (t: unknown) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

type Familia = { clave: string; nombre: string; dice: RegExp; sustancias: string[] };
/** Familias: lo que el médico escribe → las sustancias que cubre. Solo sustancias, nunca marcas. */
export const FAMILIAS: Familia[] = [
  {
    clave: "sulfas",
    nombre: "sulfas",
    dice: /\bsulf(?:a|as|onamidas?)\b|\bsulfametoxazol\b/,
    sustancias: ["sulfametoxazol", "sulfadiazina", "sulfasalazina", "sulfacetamida", "sulfisoxazol", "sulfadoxina", "sulfametoxipiridazina", "sulfanilamida"],
  },
  {
    clave: "aines",
    nombre: "AINEs",
    dice: /\baines?\b|\bnsaids?\b|\banti ?inflamatorios? no esteroide\w*|\bantiinflamatorios?\b/,
    sustancias: [
      "ibuprofeno", "dexibuprofeno", "diclofenaco", "aceclofenaco", "ketorolaco", "naproxeno", "ketoprofeno", "dexketoprofeno", "piroxicam", "meloxicam",
      "tenoxicam", "lornoxicam", "celecoxib", "etoricoxib", "parecoxib", "indometacina", "acido acetilsalicilico", "aspirina", "nimesulida", "clonixinato de lisina",
      "clonixina", "flurbiprofeno", "fenilbutazona", "sulindaco", "acido mefenamico", "metamizol", "dipirona", "etofenamato", "acemetacina",
    ],
  },
  {
    clave: "penicilinas",
    nombre: "penicilina",
    dice: /\bpenicilin\w*|\bbetalactam\w*/,
    sustancias: ["penicilina", "bencilpenicilina", "fenoximetilpenicilina", "penicilina g", "penicilina benzatinica", "penicilina procainica", "amoxicilina", "ampicilina", "dicloxacilina", "flucloxacilina", "oxacilina", "piperacilina", "carbenicilina", "ticarcilina", "sultamicilina"],
  },
  {
    clave: "cefalosporinas",
    nombre: "cefalosporinas",
    dice: /\bcefalosporin\w*/,
    sustancias: ["cefalexina", "cefadroxilo", "cefaclor", "cefuroxima", "cefixima", "ceftriaxona", "cefotaxima", "ceftazidima", "cefepima", "cefepime", "cefazolina", "cefprozilo", "cefpodoxima", "ceftarolina"],
  },
  { clave: "aspirina", nombre: "aspirina", dice: /\baspirina\b|\bacido acetilsalicilico\b|\basa\b/, sustancias: ["acido acetilsalicilico", "aspirina"] },
  { clave: "quinolonas", nombre: "quinolonas", dice: /\b(?:fluoro)?quinolon\w*/, sustancias: ["ciprofloxacino", "levofloxacino", "moxifloxacino", "norfloxacino", "ofloxacino"] },
  { clave: "macrolidos", nombre: "macrólidos", dice: /\bmacrolid\w*/, sustancias: ["azitromicina", "claritromicina", "eritromicina"] },
  { clave: "opioides", nombre: "opioides", dice: /\bopio\w*|\bopiaceo\w*/, sustancias: ["morfina", "tramadol", "codeina", "oxicodona", "buprenorfina", "fentanilo", "hidromorfona", "nalbufina", "tapentadol"] },
];

const VACIAS = new Set(["a", "al", "la", "el", "los", "las", "de", "del", "y", "e", "o", "con", "por", "medicamento", "medicamentos", "farmaco", "farmacos", "alergia", "alergias", "alergico", "alergica", "alergicos", "alergicas", "es", "tiene", "refiere", "presenta", "conocida", "conocidas", "paciente", "solo", "tambien", "reaccion", "le", "da", "causa"]);
const NEGADO = /\b(?:sin|niega|niegan|no|nunca|negad[oa]s?|negativ[oa]s?|ningun[oa]?)\b/;
const NEGACION_TOTAL = /^\s*(?:(?:el |la )?paciente )?(?:niega(?:n)?(?: tener)? alergias?(?: conocidas)?|sin alergias?(?: conocidas)?|no (?:tiene |refiere |presenta )?alergias?(?: conocidas)?|alergias?:? ?(?:negadas?|ninguna)|ningun[oa]s?|negadas?|niega|no|nada)\s*\.?\s*$/;

export type Alergenos = { familias: Familia[]; terminos: string[]; hayAlergia: boolean };

/**
 * Lo que dice el campo de alergias, por partes. «Sin alergias a X» se ignora; el resto cuenta.
 * `terminos` son palabras sueltas que no son una familia (p. ej. «metamizol», «Voltaren»): se buscan
 * como sustancia o, si el controller los encuentra en el catálogo, por las sustancias de ese producto.
 */
export function leerAlergenos(texto: string | null | undefined): Alergenos {
  const t = sin(texto).trim();
  if (!t || NEGACION_TOTAL.test(t)) return { familias: [], terminos: [], hayAlergia: false };
  const partes = t.split(/[,;.\n/]|\s+y\s+|\s+e\s+|\s+pero\s+|\s+aunque\s+/).map((x) => x.trim()).filter(Boolean);
  const familias = new Map<string, Familia>();
  const terminos = new Set<string>();
  let hayAlergia = false;
  for (const p of partes) {
    if (NEGADO.test(p)) continue; // «sin alergias a X», «niega alergias», «no a sulfas»
    hayAlergia = true;
    let resto = ` ${p} `;
    for (const f of FAMILIAS) {
      if (f.dice.test(p)) {
        familias.set(f.clave, f);
        resto = resto.replace(new RegExp(f.dice.source, "g"), " ");
      }
    }
    const palabras = resto.split(/\s+/).filter((w) => w.length >= 4 && !VACIAS.has(w) && !/\d/.test(w));
    if (palabras.length) terminos.add(palabras.join(" "));
  }
  return { familias: [...familias.values()], terminos: [...terminos], hayAlergia };
}

export type LineaParaRevisar = { nombre: string; producto: string | null; alergia?: { motivo: string; huella: string } | null };
export type Conflicto = { indice: number; nombre: string; estado: "conflicto" | "no_pude" | "ok"; motivo: string | null; huella: string | null; confirmado: { motivo: string } | null };

/** Sales y palabras que no cambian la sustancia («diclofenaco sódico» = diclofenaco). */
const SAL = new Set(["sodico", "sodica", "sodio", "potasico", "potasica", "potasio", "calcico", "magnesico", "clorhidrato", "hidrocloruro", "trometamina", "trihidrato", "monohidrato", "dihidratado", "sulfato", "maleato", "fumarato", "succinato", "besilato", "tartrato", "mesilato", "acetato", "fosfato", "citrato", "de", "del", "la", "el", "mg", "g", "mcg", "ml", "ui", "tabletas", "tableta", "capsulas", "capsula", "jarabe", "suspension", "ampolleta", "solucion", "inyectable", "gotas", "crema", "gel"]);
const palabras = (t: string) => sin(t).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !/^\d/.test(w));
const nucleo = (t: string) => palabras(t).filter((w) => w.length >= 4 && !SAL.has(w));
/**
 * ¿Es la misma sustancia? Todas las palabras clave de una están en la otra, sin contar la sal ni la
 * dosis: «Diclofenaco 100 mg» ↔ «Diclofenaco sódico», «Ácido acetilsalicílico» ↔ «acido acetilsalicilico».
 */
const contiene = (sustancia: string, buscado: string) => {
  const s = nucleo(sustancia);
  const b = nucleo(buscado);
  if (!s.length || !b.length) return false;
  return b.every((w) => s.includes(w)) || s.every((w) => b.includes(w));
};

/** Sustancias del texto de `sal` («Sulfametoxazol / Trimetoprima», «Paracetamol + cafeína»). */
export function sustanciasDeSal(sal: string | null | undefined): string[] {
  return sin(sal).split(/[,/+;]|\s+y\s+|\s+con\s+/).map((x) => x.replace(/\d[\d.,]*\s*(?:mg|g|mcg|ui|ml|%)\b/g, "").trim()).filter((x) => x.length >= 3);
}

/**
 * Revisa cada línea. `sustanciasDe(producto)` = sustancias del catálogo (vacío = sin capturar).
 * `extraPorTermino` = sustancias de productos del catálogo que se llaman como un término anotado
 * (alergia a una marca: «Voltaren» → diclofenaco).
 */
export function revisarAlergias(
  alergias: string | null | undefined,
  lineas: LineaParaRevisar[],
  sustanciasDe: (producto: string) => string[],
  extraPorTermino: Record<string, string[]> = {},
): Conflicto[] {
  const a = leerAlergenos(alergias);
  return lineas.map((l, indice) => {
    const base = { indice, nombre: l.nombre, huella: null, confirmado: null };
    if (!a.hayAlergia) return { ...base, estado: "ok", motivo: null };
    const capturadas = l.producto ? sustanciasDe(l.producto) : [];
    // Escrito a mano o sin ficha: se intenta con el nombre; si no se reconoce nada, «No pude comprobarlo».
    const sustancias = capturadas.length ? capturadas : [sin(l.nombre)];
    const choques: string[] = [];
    for (const s of sustancias) {
      for (const f of a.familias) {
        const hit = f.sustancias.find((x) => contiene(s, x));
        if (hit) choques.push(`${hit} (${f.nombre})`);
      }
      for (const term of a.terminos) {
        if (contiene(s, term)) choques.push(term);
        for (const x of extraPorTermino[term] ?? []) if (contiene(s, x)) choques.push(`${x} (como ${term})`);
      }
    }
    const unicos = [...new Set(choques)];
    if (unicos.length) {
      const huella = createHash("sha256").update(`${sin(alergias)}|${sustancias.map(sin).sort().join(",")}`).digest("hex").slice(0, 16);
      const confirmado = l.alergia && l.alergia.huella === huella && l.alergia.motivo ? { motivo: l.alergia.motivo } : null;
      return { ...base, estado: "conflicto", motivo: `Contiene ${unicos.join(", ")}`, huella, confirmado };
    }
    if (!capturadas.length) return { ...base, estado: "no_pude", motivo: l.producto ? "El catálogo no tiene su sustancia capturada." : "Escrito a mano: no sé qué sustancia es." };
    return { ...base, estado: "ok", motivo: null };
  });
}

/** Conflictos que aún no tienen motivo confirmado (bloquean el envío al POS). */
export const sinConfirmar = (c: Conflicto[]) => c.filter((x) => x.estado === "conflicto" && !x.confirmado);
