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
export type Lectura = { lado: Lado | null; nivel: string | null; alergias: string | null; igual: boolean; avisos: string[] };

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
const CORTE = /[.;\n]|\b(?:pero|aunque|sin embargo|niega|niegan|no|alergi\w*|igual que|como (?:la )?ultima|lo (?:mismo )?de siempre)\b/;
const NEGACION = /\b(?:no|niega|niegan|sin|nunca|negativ[oa]s?)\b/;
/** Lo que no puede ser el nombre de una alergia (lado, nivel, números, negaciones, frases largas). */
const NO_ES_ALERGENO = /\d|\b(?:izquierd\w*|derech\w*|bilateral|igual|ultima|hernia|cirugia|dolor|no|niega|sin|tiene|es|nivel|lado)\b/;

/**
 * Alergias del texto. Lo que dijo que NO es alergia no cuenta; «Ninguna» solo si negó las alergias
 * en general y no mencionó ninguna. Si algo no se entiende, no hay valor (`duda`): lo escribe él.
 *  - «No tiene alergia a penicilina, pero es alérgica a sulfas» → sulfas
 *  - «Niega alergias a medicamentos, alérgico al látex» → látex
 *  - «Alérgico a penicilina, sulfas y látex» → penicilina, sulfas, látex
 *  - «niega alergias» → Ninguna
 */
export function leerAlergias(texto: string): { valor: string | null; duda: boolean } {
  const orig = String(texto ?? "").normalize("NFC");
  const t = sin(orig);
  // Mismo largo: los índices del texto sin acentos sirven para recortar el original (con acentos).
  const fuente = t.length === orig.length ? orig : t;
  const positivas: string[] = [];
  let negoTodo = false;
  let duda = false;
  for (const m of t.matchAll(/\balergi(?:a|as|co|ca|cos|cas)\b/g)) {
    const i = m.index ?? 0;
    const fin = i + m[0].length;
    // Negación en la misma frase, antes de la palabra: «no tiene alergia», «niega alergias», «sin alergias».
    const antes = t.slice(0, i);
    let desde = 0;
    for (const b of antes.matchAll(/[,.;\n]|\b(?:pero|aunque)\b/g)) desde = (b.index ?? 0) + b[0].length;
    const negada = NEGACION.test(antes.slice(desde));
    const resto = t.slice(fin);
    // «Alergias: ninguna», «alergias negadas».
    if (/^\s*:?\s*(?:ninguna|negadas?|niega|no)\b/.test(resto)) {
      negoTodo = true;
      continue;
    }
    const prep = resto.match(/^\s*(?::|a\s+las|a\s+los|a\s+la|a\s+el|al|a)\s+/);
    if (!prep) {
      // «niega alergias», «sin alergias conocidas», «no es alérgica»: negación general.
      if (negada) negoTodo = true;
      else duda = true; // «es alérgica» sin decir a qué
      continue;
    }
    const ini = fin + prep[0].length;
    const tramo = t.slice(ini);
    const c = tramo.search(CORTE);
    const largo = c >= 0 ? c : tramo.length;
    if (negada) continue; // «no tiene alergia a penicilina»: no es alergia (y tampoco es «Ninguna»)
    // Lista: «A, B y C». Tras la primera coma solo sigue si más adelante hay «y»/«e» que la cierre.
    const segs = fuente.slice(ini, ini + largo).split(",");
    let k = 0;
    segs.forEach((sg, j) => {
      if (/\s(?:y|e)\s/i.test(` ${sg} `) && j > 0) k = j;
    });
    const items = segs
      .slice(0, k + 1)
      .flatMap((sg) => sg.split(/\s+(?:y|e)\s+/i))
      .map((x) => x.replace(/^\s*(?:a\s+)?(?:la|el|los|las|al)\s+/i, "").trim())
      .filter(Boolean);
    if (!items.length) {
      duda = true;
      continue;
    }
    for (const it of items) {
      if (it.split(/\s+/).length > 4 || NO_ES_ALERGENO.test(sin(it))) duda = true;
      else if (!positivas.some((p) => sin(p) === sin(it))) positivas.push(it);
    }
  }
  if (duda) return { valor: null, duda: true };
  if (positivas.length) return { valor: positivas.join(", ").slice(0, 200), duda: false };
  return { valor: negoTodo ? "Ninguna" : null, duda: false };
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
  if (al.duda) avisos.push("No entendí bien las alergias: escríbelas tú.");
  const igual = /\b(igual que (la )?ultima vez|como la ultima vez|lo (mismo )?de siempre|como siempre|igual que siempre)\b/.test(t);
  return { lado, nivel: leerNivel(texto ?? ""), alergias: al.valor, igual, avisos };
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
const COLUMNA = /\b(?:columna|lumbar\w*|cervical\w*|vertebr\w*|discectomi\w*|microdiscectomi\w*|hernia (?:de disco|discal)|discal|laminectomi\w*|laminotomi\w*|artrodesis|foraminotomi\w*|espondil\w*|raquid\w*|canal (?:lumbar )?estrecho|estenosis (?:de canal|lumbar|cervical|espinal)|cifoplasti\w*|vertebroplasti\w*|espinal|sacroiliac\w*|coccigectomi\w*)\b/;
export function esColumna(nombres: Array<string | null | undefined>): boolean {
  return nombres.some((n) => COLUMNA.test(sin(String(n ?? ""))));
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
