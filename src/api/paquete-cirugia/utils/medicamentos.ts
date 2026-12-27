/**
 * Sustancias y marcas que reconocen los avisos de las indicaciones médicas (26-dic-2026, Dr. Parra:
 * «Dynastat + Ketorolaco no avisa»). Solo sirve para avisar: nunca cambia lo escrito ni sugiere
 * tratamiento.
 *
 * LISTA PENDIENTE DE REVISIÓN DE DIRECCIÓN MÉDICA: marcas de uso común en México, armadas sin
 * fuente oficial. Mientras `REVISADA` sea false, la pantalla lo dice junto a los avisos. Lo que no
 * esté aquí sale como «No pude revisar: …», nunca como si estuviera bien.
 */

export type Grupo = "aine" | "antibiotico" | "otro";
export type Sustancia = { sustancia: string; grupo: Grupo; marcas: string[] };

export const REVISADA = false;

export const SUSTANCIAS: Sustancia[] = [
  // ── Antiinflamatorios no esteroideos ──
  { sustancia: "ketorolaco", grupo: "aine", marcas: ["Dolac", "Supradol"] },
  { sustancia: "parecoxib", grupo: "aine", marcas: ["Dynastat"] },
  { sustancia: "diclofenaco", grupo: "aine", marcas: ["Voltaren", "Cataflam"] },
  { sustancia: "ibuprofeno", grupo: "aine", marcas: ["Advil", "Motrin"] },
  { sustancia: "naproxeno", grupo: "aine", marcas: ["Flanax", "Naxen"] },
  { sustancia: "meloxicam", grupo: "aine", marcas: ["Mobicox"] },
  { sustancia: "celecoxib", grupo: "aine", marcas: ["Celebrex"] },
  { sustancia: "etoricoxib", grupo: "aine", marcas: ["Arcoxia"] },
  { sustancia: "ketoprofeno", grupo: "aine", marcas: ["Profenid"] },
  { sustancia: "dexketoprofeno", grupo: "aine", marcas: ["Enantyum"] },
  { sustancia: "indometacina", grupo: "aine", marcas: ["Indocid"] },
  { sustancia: "piroxicam", grupo: "aine", marcas: ["Feldene"] },
  { sustancia: "nimesulida", grupo: "aine", marcas: ["Mesulid"] },
  { sustancia: "lornoxicam", grupo: "aine", marcas: ["Xefo"] },
  { sustancia: "ácido acetilsalicílico", grupo: "aine", marcas: ["Aspirina"] },
  // ── Antibióticos ──
  { sustancia: "cefalotina", grupo: "antibiotico", marcas: ["Keflin"] },
  { sustancia: "cefazolina", grupo: "antibiotico", marcas: [] },
  { sustancia: "ceftriaxona", grupo: "antibiotico", marcas: ["Rocephin"] },
  { sustancia: "cefuroxima", grupo: "antibiotico", marcas: ["Zinnat"] },
  { sustancia: "cefalexina", grupo: "antibiotico", marcas: ["Keflex"] },
  { sustancia: "cefotaxima", grupo: "antibiotico", marcas: ["Claforan"] },
  { sustancia: "cefepima", grupo: "antibiotico", marcas: ["Maxipime"] },
  { sustancia: "amoxicilina con ácido clavulánico", grupo: "antibiotico", marcas: ["Augmentin", "Clavulin"] },
  { sustancia: "amoxicilina", grupo: "antibiotico", marcas: ["Amoxil"] },
  { sustancia: "ampicilina", grupo: "antibiotico", marcas: [] },
  { sustancia: "dicloxacilina", grupo: "antibiotico", marcas: [] },
  { sustancia: "penicilina", grupo: "antibiotico", marcas: [] },
  { sustancia: "clindamicina", grupo: "antibiotico", marcas: ["Dalacin"] },
  { sustancia: "ciprofloxacino", grupo: "antibiotico", marcas: ["Ciproxina"] },
  { sustancia: "levofloxacino", grupo: "antibiotico", marcas: ["Tavanic", "Elequine"] },
  { sustancia: "moxifloxacino", grupo: "antibiotico", marcas: ["Avelox"] },
  { sustancia: "metronidazol", grupo: "antibiotico", marcas: ["Flagyl"] },
  { sustancia: "vancomicina", grupo: "antibiotico", marcas: ["Vancocin"] },
  { sustancia: "gentamicina", grupo: "antibiotico", marcas: ["Garamicina"] },
  { sustancia: "amikacina", grupo: "antibiotico", marcas: ["Amikin"] },
  { sustancia: "azitromicina", grupo: "antibiotico", marcas: [] },
  { sustancia: "claritromicina", grupo: "antibiotico", marcas: ["Klaricid"] },
  { sustancia: "doxiciclina", grupo: "antibiotico", marcas: ["Vibramicina"] },
  { sustancia: "trimetoprim con sulfametoxazol", grupo: "antibiotico", marcas: ["Bactrim"] },
  { sustancia: "meropenem", grupo: "antibiotico", marcas: ["Merrem"] },
  { sustancia: "imipenem", grupo: "antibiotico", marcas: ["Tienam"] },
  { sustancia: "ertapenem", grupo: "antibiotico", marcas: ["Invanz"] },
  { sustancia: "piperacilina con tazobactam", grupo: "antibiotico", marcas: ["Tazocin"] },
  { sustancia: "linezolid", grupo: "antibiotico", marcas: ["Zyvox"] },
  { sustancia: "nitrofurantoína", grupo: "antibiotico", marcas: ["Macrodantina"] },
  // ── Otros de uso frecuente después de operar (se reconocen; no son AINE ni antibióticos) ──
  { sustancia: "paracetamol", grupo: "otro", marcas: ["Tempra", "Tylenol"] },
  { sustancia: "metamizol", grupo: "otro", marcas: ["Neo-Melubrina"] },
  { sustancia: "tramadol", grupo: "otro", marcas: ["Tradol"] },
  { sustancia: "buprenorfina", grupo: "otro", marcas: ["Temgesic"] },
  { sustancia: "morfina", grupo: "otro", marcas: [] },
  { sustancia: "nalbufina", grupo: "otro", marcas: ["Nubain"] },
  { sustancia: "omeprazol", grupo: "otro", marcas: ["Losec"] },
  { sustancia: "pantoprazol", grupo: "otro", marcas: ["Pantozol"] },
  { sustancia: "esomeprazol", grupo: "otro", marcas: ["Nexium"] },
  { sustancia: "ondansetrón", grupo: "otro", marcas: ["Zofran"] },
  { sustancia: "metoclopramida", grupo: "otro", marcas: ["Plasil"] },
  { sustancia: "dexametasona", grupo: "otro", marcas: ["Decadron"] },
  { sustancia: "enoxaparina", grupo: "otro", marcas: ["Clexane"] },
  { sustancia: "pregabalina", grupo: "otro", marcas: ["Lyrica"] },
  { sustancia: "gabapentina", grupo: "otro", marcas: ["Neurontin"] },
  { sustancia: "complejo B", grupo: "otro", marcas: [] },
];

const sin = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

// Más largas primero: «amoxicilina con ácido clavulánico» antes que «amoxicilina».
const CLAVES: Array<{ clave: string; s: Sustancia; esMarca: boolean }> = SUSTANCIAS.flatMap((s) => [
  { clave: sin(s.sustancia), s, esMarca: false },
  ...s.marcas.map((m) => ({ clave: sin(m), s, esMarca: true })),
]).sort((a, b) => b.clave.length - a.clave.length);

/** Qué sustancia es lo escrito (genérico o marca). null = no se reconoce: «No pude revisar». */
export function reconocer(nombre: string): { sustancia: string; grupo: Grupo; marca: string | null } | null {
  const x = ` ${sin(nombre)} `;
  for (const c of CLAVES) if (x.includes(` ${c.clave} `)) return { sustancia: c.s.sustancia, grupo: c.s.grupo, marca: c.esMarca ? c.s.marcas.find((m) => sin(m) === c.clave) ?? null : null };
  return null;
}
