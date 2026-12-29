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
const limpio = (t: string) => sin(t).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

type Familia = { clave: string; nombre: string; dice: RegExp; sustancias: string[] };
/** Posible reacción cruzada: alergia a la familia de la izquierda → aviso (con motivo) en la de la derecha. */
export const CRUCES: Record<string, string[]> = { penicilinas: ["cefalosporinas"] };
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

/** Palabras que acompañan una alergia y no cambian qué es (verbos, conectores, «no confirmado»…). */
const RELLENO = new Set(
  ("a al la el los las lo de del y e o u con por para que se le les su sus es son fue tiene tuvo refiere presenta conocida conocidas conocido paciente " +
    "medicamento medicamentos farmaco farmacos alergia alergias alergico alergica alergicos alergicas reaccion reacciones reacciono hizo da dio causa causo " +
    "solo salvo excepto menos tambien ademas ninguna ninguno ningun niega niegan sin no nunca jamas puede pueden debe deben tomar dar darle volver usar usarle " +
    "tolera toleran recuerda recuerdo sabe confirmado confirmada confirmar sospecha posible probable aparente aparentemente tipo cual cuales familia grupo " +
    "mama papa madre padre hermano hermana anafilaxia anafilactica ronchas urticaria rash edema hinchazon comezon vomito dolor severa grave leve").split(" "),
);
/** Alergias que no son de medicamentos: se entienden y no chocan con la receta. */
const NO_MEDICAMENTO = /\b(?:latex|mariscos?|camaron\w*|pescados?|huevos?|leche|lactosa|gluten|trigo|nueces|nuez|cacahuates?|mani|polen|polvo|acaros?|gatos?|perros?|animales|picaduras?|abejas?|avispas?|niquel|metales|cinta|adhesivos?|esparadrapo|fresas?|chocolate|soya|picante)\b/g;
/** Negación clara de alergia: «sin alergia(s) a X», «niega alergia(s) a X», «no es alérgico a X». Solo esto apaga. */
const NIEGA_ALERGIA = /\b(?:sin|niega|niegan|negativ[oa]s?)\s+(?:tener\s+)?alergi\w*|\bno\s+(?:es|era|tiene|tenia|refiere|presenta|reporta|hay)\s+(?:alergi\w*|alergic\w*)|\balergi\w*\s+(?:a\s+(?:la\s+|el\s+|los\s+|las\s+)?\w+(?:\s+\w+)?\s+)?(?:negad[oa]s?|negativ[oa]s?)\b/;
/** Lo que reactiva tras una negación: «niega alergias salvo penicilina», «ninguna excepto sulfas». */
const ACTIVA = /\b(?:salvo|excepto|solo|solamente|menos|pero|aunque)\b/;
const NEGACION_TOTAL = /^\s*(?:(?:el |la )?paciente )?(?:niega(?:n)?(?: tener)? alergias?(?: conocidas)?(?: a medicamentos)?|sin alergias?(?: conocidas)?(?: a medicamentos)?|no (?:tiene |refiere |presenta )?alergias?(?: conocidas)?|alergias?:? ?(?:negadas?|ninguna)|ningun[oa]s?|negadas?|niega|nada)\s*\.?\s*$/;

export type Alergenos = { familias: Familia[]; terminos: string[]; hayAlergia: boolean };

/**
 * Lo que dice el campo de alergias, por partes (28-dic-2026, segunda vuelta). Solo una negación clara
 * de alergia apaga lo que nombra; cualquier otro «no» la conserva («No puede tomar sulfas», «No dar
 * penicilina», «Alérgico a sulfas no confirmado»). «Salvo», «excepto», «solo» activan lo que sigue.
 * Nombrar una sustancia de una familia cuenta como toda la familia («diclofenaco» → AINEs).
 * `terminos` = lo que quedó sin reconocer (marca, sigla, mal escrito): el controller lo busca en el
 * catálogo y, si no lo encuentra, la receta queda «No pude comprobarlo».
 */
export function leerAlergenos(texto: string | null | undefined): Alergenos {
  const t = sin(texto).replace(/\s+/g, " ").trim();
  if (!t || NEGACION_TOTAL.test(t)) return { familias: [], terminos: [], hayAlergia: false };
  const familias = new Map<string, Familia>();
  const terminos = new Set<string>();
  let hayAlergia = false;
  // Partes por punto, coma, punto y coma o salto; paréntesis y «/» se quedan dentro (TMP/SMX es una sigla).
  for (let p of t.split(/[,;.\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const act = p.match(ACTIVA);
    if (NIEGA_ALERGIA.test(p) || /^(?:ningun[oa]s?|nada|niega)\b/.test(p)) {
      // Negación clara: solo cuenta lo que viene después de «salvo / excepto / solo».
      if (!act) continue;
      p = p.slice((act.index ?? 0) + act[0].length);
    }
    p = p.replace(NO_MEDICAMENTO, " ");
    let resto = ` ${p} `;
    let algo = false;
    for (const f of FAMILIAS) {
      const porNombre = f.dice.test(p);
      const porSustancia = f.sustancias.some((x) => ` ${limpio(p)} `.includes(` ${limpio(x)} `));
      if (porNombre || porSustancia) {
        familias.set(f.clave, f);
        algo = true;
        resto = resto.replace(new RegExp(f.dice.source, "g"), " ");
        for (const x of f.sustancias) resto = ` ${limpio(resto)} `.replace(` ${limpio(x)} `, " ");
      }
    }
    const quedan = limpio(resto).split(" ").filter((w) => w && !RELLENO.has(w) && !/^\d/.test(w));
    if (quedan.length) {
      terminos.add(quedan.join(" "));
      algo = true;
    }
    if (algo) hayAlergia = true;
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
  // «N/A», «no aplica», «-» o «sin dato» no son sustancias: cuentan como sin capturar.
  if (/^\s*(?:n\s*\/\s*a|na|no aplica|ninguna?|sin dato|sin datos|-+|\.+|\?+|pendiente)\s*$/.test(sin(sal))) return [];
  return sin(sal)
    .split(/[,/+;]|\s+y\s+|\s+con\s+/)
    .map((x) => x.replace(/\d[\d.,]*\s*(?:mg|g|mcg|ui|ml|%)\b/g, "").trim())
    .filter((x) => x.length >= 3 && !/^(?:n\/a|no aplica|sin dato)$/.test(x));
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
  // Lo anotado que se reconoce por el catálogo (una marca) cuenta con sus sustancias y, si alguna es de
  // una familia, con toda la familia. Lo que no se reconoce deja la receta en «No pude comprobarlo».
  const familias = new Map(a.familias.map((f) => [f.clave, { f, por: null as string | null }]));
  const sueltas: Array<{ sustancia: string; por: string }> = [];
  const noEntendidos: string[] = [];
  for (const term of a.terminos) {
    const extra = extraPorTermino[term] ?? [];
    if (!extra.length) {
      noEntendidos.push(term);
      continue;
    }
    for (const x of extra) {
      const f = FAMILIAS.find((g) => g.sustancias.some((y) => contiene(x, y)));
      if (f && !familias.has(f.clave)) familias.set(f.clave, { f, por: term });
      else if (!f) sueltas.push({ sustancia: x, por: term });
    }
  }
  const cruces = [...familias.values()].flatMap(({ f }) => (CRUCES[f.clave] ?? []).map((c) => ({ de: f, a: FAMILIAS.find((g) => g.clave === c)! }))).filter((c) => c.a && !familias.has(c.a.clave));

  return lineas.map((l, indice) => {
    const base = { indice, nombre: l.nombre, huella: null, confirmado: null };
    if (!a.hayAlergia) return { ...base, estado: "ok", motivo: null };
    const capturadas = l.producto ? sustanciasDe(l.producto) : [];
    // Escrito a mano o sin ficha: se intenta con el nombre; si no se reconoce nada, «No pude comprobarlo».
    const sustancias = capturadas.length ? capturadas : [sin(l.nombre)];
    const choques: string[] = [];
    for (const s of sustancias) {
      for (const { f, por } of familias.values()) {
        const hit = f.sustancias.find((x) => contiene(s, x));
        if (hit) choques.push(`${hit} (${f.nombre}${por ? `, como ${por}` : ""})`);
      }
      for (const x of sueltas) if (contiene(s, x.sustancia)) choques.push(`${x.sustancia} (como ${x.por})`);
      for (const term of noEntendidos) if (contiene(s, term)) choques.push(term);
      for (const c of cruces) {
        const hit = c.a.sustancias.find((x) => contiene(s, x));
        if (hit) choques.push(`${hit}: posible reacción cruzada con ${c.de.nombre}`);
      }
    }
    const unicos = [...new Set(choques)];
    if (unicos.length) {
      const huella = createHash("sha256").update(`${sin(alergias)}|${sustancias.map(sin).sort().join(",")}`).digest("hex").slice(0, 16);
      const confirmado = l.alergia && l.alergia.huella === huella && l.alergia.motivo?.trim() ? { motivo: l.alergia.motivo } : null;
      return { ...base, estado: "conflicto", motivo: `Contiene ${unicos.join(", ")}`, huella, confirmado };
    }
    // Nunca verde ante la duda.
    if (noEntendidos.length) return { ...base, estado: "no_pude", motivo: `No entendí «${noEntendidos.join("», «")}» en las alergias.` };
    if (!capturadas.length) return { ...base, estado: "no_pude", motivo: l.producto ? "El catálogo no tiene su sustancia capturada." : "Escrito a mano: no sé qué sustancia es." };
    return { ...base, estado: "ok", motivo: null };
  });
}

/** Conflictos que aún no tienen motivo confirmado (bloquean el envío al POS). */
export const sinConfirmar = (c: Conflicto[]) => c.filter((x) => x.estado === "conflicto" && !x.confirmado);
