/**
 * Datos clínicos que confirma el cirujano (fase 1 del agente proactivo, 28-dic-2026, Dr. Parra:
 * «el médico no llena, confirma»). Reglas fijas, sin modelo: de lo que escribió o dictó se leen
 * lado, nivel, alergias e «igual que la última vez». Nada se supone: lo leído queda «por confirmar»
 * hasta que él toca «Confirmar»; lo que no está queda «Falta».
 *
 * Dónde vive cada valor (un solo lugar, sin copias):
 *  - alergias → `consulta.alergias` del caso (la fuente de siempre);
 *  - medicamentos y dosis → las indicaciones médicas de la cirugía (`consulta.documentos`);
 *  - lado y nivel → `case.confirmacionesClinicas.valores` (no había campo para ellos).
 * Las confirmaciones guardan solo qué, quién, cuándo y una huella del valor (`avisos-medico.ts`).
 */

import { estadoCritico, huella, normalizar, type Confirmacion, type Critico } from "./avisos-medico";

export type Lado = "izquierdo" | "derecho" | "bilateral" | "no_aplica";
export type Lectura = { lado: Lado | null; nivel: string | null; alergias: string | null; alergiasDuda: boolean; fraseAlergias: string | null; igual: boolean; avisos: string[] };

const sin = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** «L4-L5», «l4 l5», «L5/S1», «C5 a C6» → «L4-L5». Varios niveles se juntan con « y ». */
export function leerNivel(texto: string): string | null {
  const re = /\b([ctls])\s?(\d{1,2})\s*(?:-|–|\/|a|y)?\s*([ctls])?\s?(\d{1,2})\b/gi;
  const vistos: string[] = [];
  for (const m of texto.matchAll(re)) {
    const a = m[1].toUpperCase();
    const b = (m[3] ?? m[1]).toUpperCase();
    const n1 = Number(m[2]);
    const n2 = Number(m[4]);
    // Solo vértebras contiguas o el paso L5-S1: así «T3 4» de otra cosa no se toma por nivel.
    const contiguo = (a === b && n2 === n1 + 1) || (a === "L" && b === "S" && n1 === 5 && n2 === 1) || (a === "C" && b === "T" && n1 === 7 && n2 === 1) || (a === "T" && b === "L" && n1 === 12 && n2 === 1);
    if (!contiguo) continue;
    const v = `${a}${n1}-${b}${n2}`;
    if (!vistos.includes(v)) vistos.push(v);
  }
  return vistos.length ? vistos.join(" y ") : null;
}

/** Palabras que cierran lo que se dijo de una alergia: lo que sigue ya es otra cosa. */
const CORTE = /[.;\n]|\b(?:pero|aunque|sin embargo|niega|niegan|no|alergi\w*|tambien|igual que|como (?:la )?ultima|lo (?:mismo )?de siempre)\b/;
const NEGACION = /\b(?:no|niega|niegan|sin|nunca|negativ[oa]s?)\b/;
/** Lo que no puede ser el nombre de una alergia (lado, nivel, números, negaciones, verbos, frases largas). */
const NO_ES_ALERGENO = /\d|\b(?:izquierd\w*|derech\w*|bilateral|igual|ultima|hernia|cirugia|dolor|no|niega|sin|tiene|es|nivel|lado|negad\w*|negativ\w*|solo|excepto|salvo|le|causa|hizo|sabe|recuerda|ningun[oa]s?|nada)\b/;
/** Todo lo que habla de alergias o reacciones: si aparece y no hay valor seguro, se avisa. */
const TEMA = /\b(?:alergi\w*|alergic\w*|reaccion\w*|hipersensib\w*|anafilax\w*|intoleran\w*)\b/;
/** Frases que nunca se leen solas: las escribe él (reacciones, dudas, excepciones, familiares). */
const DUDA = [
  /\b(?:reaccion\w*|hipersensib\w*|anafilax\w*|intoleran\w*)\b/,
  /\b(?:no sabe|no recuerda|desconoce|no se sabe|ignora|no esta segur\w*|tal vez|quiza\w*|posibl\w*|probabl\w*|sospecha)\b/,
  /\b(?:excepto|salvo|solo|solamente|menos|aparte de|fuera de)\b/,
  /\b(?:mama|papa|madre|padre|herman[oa]s?|hij[oa]s?|abuel[oa]s?|familiar\w*|espos[oa]|tio|tia|prim[oa]s?)\b/,
  /\bnegad[oa]s?\b/,
];
/** «Ninguna» solo con una negación simple, dicha sola. */
const NEGACION_SIMPLE = /^(?:(?:el|la) paciente |paciente )?(?:niega(?:n)? (?:tener )?alergias?(?: conocidas)?|sin alergias?(?: conocidas)?|no (?:tiene|refiere|presenta|reporta) alergias?(?: conocidas)?|alergias?:? ?(?:negadas?|ninguna)|no (?:es )?alergic[oa])$/;
/** Lo demás que puede venir en el mismo dictado sin tocar las alergias (lado, nivel, «igual que la última vez»). */
function soloDatosDeCirugia(seg: string) {
  const resto = seg
    .replace(/\b[ctls]\s?\d{1,2}\s*(?:-|–|\/|a|y)?\s*[ctls]?\s?\d{1,2}\b/g, " ")
    .replace(/\b(?:igual que (?:la )?ultima vez|como (?:la )?ultima vez|lo (?:mismo )?de siempre|como siempre|igual que siempre)\b/g, " ")
    .replace(/\b(?:lado|izquierd[oa]s?|derech[oa]s?|bilateral(?:es)?|ambos lados|nivel(?:es)?|y|de|del|el|la|lo)\b/g, " ")
    .trim();
  return resto === "";
}

export type LecturaAlergias = { valor: string | null; duda: boolean; frase: string | null };

/**
 * Alergias del texto (28-dic-2026, Dr. Parra). Nada se supone:
 *  - «Ninguna» solo si lo único que dice de alergias es una negación simple («niega alergias», «sin
 *    alergias», «sin alergias conocidas», «alergias negadas») y lo demás es lado, nivel o «igual que la
 *    última vez». Cualquier otra cosa: sin valor y se le pide que lo escriba.
 *  - Reacciones, dudas («no sabe si…»), excepciones («salvo…»), familiares («mamá alérgica…») o una
 *    alergia «negada»: sin valor y aviso.
 *  - Una lista se lee completa («penicilina, sulfas, látex», «… También a sulfas») o no se lee.
 * `frase` es lo que dijo, tal cual, para mostrarlo junto al valor. Lo leído nunca queda confirmado.
 */
export function leerAlergias(texto: string): LecturaAlergias {
  const orig = String(texto ?? "").normalize("NFC");
  const t = sin(orig);
  // Mismo largo: los índices del texto sin acentos sirven para recortar el original (con acentos).
  const fuente = t.length === orig.length ? orig : t;
  if (!TEMA.test(t)) return { valor: null, duda: false, frase: null };
  // La frase original: cada oración que habla de alergias (o la continúa con «también»).
  const oraciones = fuente.split(/(?<=[.;\n])/).map((x) => x.trim()).filter(Boolean);
  const frase = oraciones.filter((o) => TEMA.test(sin(o)) || /^tambien\b/.test(sin(o))).join(" ").slice(0, 300) || null;

  // 1) «Ninguna»: una sola negación simple y nada más que hable de alergias.
  const segs = t.split(/[,.;\n]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const simples = segs.filter((x) => NEGACION_SIMPLE.test(x));
  if (simples.length === 1 && segs.every((x) => NEGACION_SIMPLE.test(x) || soloDatosDeCirugia(x))) return { valor: "Ninguna", duda: false, frase };
  // 2) Lo que nunca se lee solo.
  if (DUDA.some((re) => re.test(t))) return { valor: null, duda: true, frase };

  // 3) Alergias dichas: «alérgica a…», «alergia a…», «alergias: …», «también a…».
  const positivas: string[] = [];
  let duda = false;
  let negoTodo = false;
  for (const m of t.matchAll(/\balergi(?:a|as|co|ca|cos|cas)\b|\btambien\b/g)) {
    const i = m.index ?? 0;
    let fin = i + m[0].length;
    const antes = t.slice(0, i);
    let desde = 0;
    for (const b of antes.matchAll(/[,.;\n]|\b(?:pero|aunque)\b/g)) desde = (b.index ?? 0) + b[0].length;
    const negada = NEGACION.test(antes.slice(desde));
    if (m[0] === "tambien") {
      // Solo continúa una alergia ya dicha: «También a sulfas», «también es alérgica a sulfas».
      if (!positivas.length) continue;
      const salto = t.slice(fin).match(/^\s+(?:es\s+)?(?:alergic[oa]s?\s+)?/);
      fin += salto ? salto[0].length - 1 : 0;
    }
    const resto = t.slice(fin);
    const prep = resto.match(/^\s*(?::|a\s+las|a\s+los|a\s+la|a\s+el|al|a)\s+/);
    if (!prep) {
      // «es alérgica» sin decir a qué: duda. «niega alergias» (en general) se anota: con otra alergia
      // dicha se contradice y tampoco se lee.
      if (m[0] !== "tambien") {
        if (negada) negoTodo = true;
        else duda = true;
      }
      continue;
    }
    const ini = fin + prep[0].length;
    // «Alergias: ninguna / negadas / no / niega»: es negar todo, no el nombre de una alergia.
    if (/^(?:ningun[oa]s?|nada|negad[oa]s?|negativ[oa]s?|niega|no)\b/.test(t.slice(ini))) {
      negoTodo = true;
      continue;
    }
    const tramo = t.slice(ini);
    const c = tramo.search(CORTE);
    const largo = c >= 0 ? c : tramo.length;
    if (negada) continue; // «no tiene alergia a penicilina»: no es alergia (y tampoco es «Ninguna»)
    // Lista: cada parte separada por coma, «y» o «e» que parezca un nombre de alergia; la primera que
    // no lo parezca cierra la lista (ya es otro dato, p. ej. «L4-L5 izquierda»).
    const partes = fuente
      .slice(ini, ini + largo)
      .split(/,|\s+(?:y|e)\s+/i)
      .map((x) => x.replace(/^\s*(?:a\s+)?(?:la|el|los|las|al)\s+/i, "").trim())
      .filter(Boolean);
    if (!partes.length) {
      duda = true;
      continue;
    }
    for (const [j, it] of partes.entries()) {
      const malo = it.split(/\s+/).length > 4 || NO_ES_ALERGENO.test(sin(it));
      if (malo) {
        if (j === 0) duda = true; // ni la primera se entiende
        break;
      }
      if (!positivas.some((p) => sin(p) === sin(it))) positivas.push(it);
    }
  }
  if (duda || negoTodo || !positivas.length) return { valor: null, duda: true, frase };
  return { valor: positivas.join(", ").slice(0, 200), duda: false, frase };
}

export function leerClinico(texto: string): Lectura {
  const t = sin(texto ?? "");
  const avisos: string[] = [];
  const izq = /\bizquierd[oa]s?\b/.test(t);
  const der = /\bderech[oa]s?\b/.test(t);
  let lado: Lado | null = null;
  if (/\bbilateral(es)?\b|\bambos lados\b/.test(t)) lado = "bilateral";
  else if (izq && der) avisos.push("Dijiste izquierdo y derecho: elige el lado.");
  else if (izq) lado = "izquierdo";
  else if (der) lado = "derecho";

  const al = leerAlergias(texto ?? "");
  if (al.duda) avisos.push("No entendí bien las alergias: escríbelas tú o elige «Ninguna».");
  const igual = /\b(igual que (la )?ultima vez|como la ultima vez|lo (mismo )?de siempre|como siempre|igual que siempre)\b/.test(t);
  return { lado, nivel: leerNivel(texto ?? ""), alergias: al.valor, alergiasDuda: al.duda, fraseAlergias: al.frase, igual, avisos };
}

export const NOMBRES: Record<Critico, string> = { lado: "Lado", nivel: "Nivel", alergias: "Alergias", medicamentos: "Medicamentos", dosis: "Dosis" };
export const LADOS: Record<Lado, string> = { izquierdo: "Izquierdo", derecho: "Derecho", bilateral: "Bilateral", no_aplica: "No aplica" };

export type Medicamento = { nombre: string; dosis: string };
export type Valores = { lado: string | null; nivel: string | null; alergias: string | null; medicamentos: Medicamento[] };

/** Texto de cada dato crítico, que es lo que se huella y se confirma. */
export function textos(v: Valores): Record<Critico, string> {
  const meds = v.medicamentos.filter((m) => m.nombre);
  return {
    lado: v.lado ? (LADOS[v.lado as Lado] ?? v.lado) : "",
    nivel: v.nivel ?? "",
    alergias: v.alergias ?? "",
    medicamentos: meds.map((m) => m.nombre).join(", "),
    // Sin medicamentos no hay dosis que confirmar; con alguno sin dosis, falta.
    dosis: meds.length && meds.every((m) => normalizar(m.dosis)) ? meds.map((m) => `${m.nombre} ${m.dosis}`).join(", ") : "",
  };
}

export type Campo = { clave: Critico; nombre: string; valor: string; estado: "falta" | "por_confirmar" | "confirmado"; confirmadoPor: string | null; confirmadoEn: string | null };

/**
 * ¿Es cirugía de columna? Solo entonces se pide el nivel (L4-L5…). Por el nombre del paquete o del
 * procedimiento; si no se sabe, no se pregunta (una hernia inguinal no tiene nivel).
 */
const COLUMNA_SEGURO =
  /\b(?:columna|lumbar\w*|vertebr\w*|discectomi\w*|microdiscectomi\w*|hernia (?:de disco|discal)|discal|laminectomi\w*|laminotomi\w*|foraminotomi\w*|espondil\w*|raquid\w*|canal (?:lumbar )?estrecho|estenosis (?:de canal|lumbar|espinal)|cifoplasti\w*|vertebroplasti\w*|sacroiliac\w*|coccigectomi\w*|fusion (?:espinal|vertebral|intersomatica|lumbar\w*|lumbosacra|cervical\w*|toracic\w*|dorsal))\b/;
/** «Cervical» y «artrodesis» solos no bastan: también son del cuello uterino, de un ganglio o del tobillo. */
const COLUMNA_DEBIL = /\b(?:cervical\w*|artrodesis)\b/;
const NO_COLUMNA =
  /\b(?:tobillo|rodilla|cadera|hombro|codo|muneca|mano|pie|dedo\w*|cerclaje|conizacion|cono|cuello uterino|cervix|cervicouterin\w*|utero|uterin\w*|ganglio\w*|ganglionar|linfadenectomi\w*|tiroid\w*|parotid\w*)\b/;
export function esColumna(nombres: Array<string | null | undefined>): boolean {
  return nombres.some((n) => {
    const t = sin(String(n ?? ""));
    return COLUMNA_SEGURO.test(t) || (COLUMNA_DEBIL.test(t) && !NO_COLUMNA.test(t));
  });
}

export function campos(v: Valores, conf: Record<string, Confirmacion>, aplicaLado: boolean, aplicaNivel = true): Campo[] {
  const tx = textos(v);
  const claves: Critico[] = ["lado", "nivel", "alergias", "medicamentos", "dosis"];
  return claves
    .filter((k) => (k !== "dosis" || v.medicamentos.length > 0) && (k !== "nivel" || aplicaNivel))
    .map((k) => {
      const valor = k === "lado" && !aplicaLado && !tx.lado ? "" : tx[k];
      const estado = estadoCritico(valor, conf[k]);
      return { clave: k, nombre: NOMBRES[k], valor, estado, confirmadoPor: estado === "confirmado" ? conf[k].nombre : null, confirmadoEn: estado === "confirmado" ? conf[k].en : null };
    });
}

export type Pregunta = { clave: Critico; texto: string; opciones: Array<{ valor: string; texto: string }>; escribir: boolean };

/**
 * Lo que falta, una cosa a la vez y con botones; máximo 3 seguidas (lo demás queda «Falta» y se
 * puede retomar). Medicamentos y dosis no se escriben aquí: van en sus indicaciones.
 */
export function preguntas(cs: Campo[], max = 3): Pregunta[] {
  const out: Pregunta[] = [];
  for (const c of cs) {
    if (c.estado !== "falta") continue;
    if (c.clave === "lado") out.push({ clave: "lado", texto: "¿De qué lado?", opciones: (Object.keys(LADOS) as Lado[]).map((l) => ({ valor: l, texto: LADOS[l] })), escribir: false });
    if (c.clave === "nivel") out.push({ clave: "nivel", texto: "¿Qué nivel?", opciones: ["L4-L5", "L5-S1", "L3-L4", "C5-C6", "C6-C7"].map((n) => ({ valor: n, texto: n })), escribir: true });
    if (c.clave === "alergias") out.push({ clave: "alergias", texto: "¿Alergias?", opciones: [{ valor: "Ninguna", texto: "Ninguna" }], escribir: true });
    if (c.clave === "medicamentos" || c.clave === "dosis")
      out.push({ clave: c.clave, texto: c.clave === "dosis" ? "Faltan dosis en las indicaciones." : "Faltan los medicamentos de las indicaciones.", opciones: [], escribir: false });
    if (out.length >= max) break;
  }
  return out;
}

/** Confirma los datos pedidos con su valor actual; los vacíos no se confirman (quedan «Falta»). */
export function confirmar(conf: Record<string, Confirmacion>, v: Valores, claves: Critico[], quien: { id: number; nombre: string }, ahora = new Date()) {
  const tx = textos(v);
  const out = { ...conf };
  const hechos: Critico[] = [];
  for (const k of claves) {
    if (!normalizar(tx[k])) continue;
    out[k] = { huella: huella(tx[k]), por: quien.id, nombre: quien.nombre, en: ahora.toISOString() };
    hechos.push(k);
  }
  return { confirmaciones: out, hechos };
}

/** Lado y nivel aceptados: lado de la lista; nivel en el formato que lee `leerNivel` o «No aplica». */
export function validarLado(v: unknown): Lado | null | undefined {
  if (v === null) return null;
  return typeof v === "string" && v in LADOS ? (v as Lado) : undefined;
}
export function validarNivel(v: unknown): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  if (normalizar(v) === "no aplica") return "No aplica";
  return leerNivel(v) ?? undefined;
}
export function validarAlergias(v: unknown): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.replace(/\s+/g, " ").trim().slice(0, 300);
  return t || null;
}
