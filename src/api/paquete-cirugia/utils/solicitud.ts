/**
 * «Cuéntame la cirugía» (30-dic-2026, Dr. Parra): el cirujano dicta, el modelo acomoda SOLO lo dicho
 * en una hoja y él la revisa y la manda. Caso que lo originó: «L5-S1, cinco horas de quirófano, tres
 * días posoperatorio de hospital, microscopio» no coincidía con ningún paquete y no podía avanzar.
 *
 * - Cada dato que devuelve el modelo trae la frase del médico que lo respalda; si esa frase no está
 *   en el texto, el dato se descarta y sale como «Falta». Así un invento no llega a la hoja.
 * - Lo dicho se guarda completo (`texto`), aunque algo no haya entrado en la hoja.
 * - Lógica pura: sin base de datos ni modelo.
 */

import { sumarDias } from "../../case/utils/fechas";

/** Tope técnico del texto. Más largo se rechaza con aviso: nunca se corta en silencio. */
export const MAX_TEXTO = 12_000;

export type OpcionHospital = { documentId: string | null; nombre: string };
/**
 * Hasta 4 hospitales para comparar (1-ene-2027, Dr. Parra: la propuesta de valor es dar varias
 * opciones). Con uno solo, `documentId` y `nombre` son los suyos; con varios, `documentId` es null
 * (el caso no tiene hospital hasta que el paciente elige) y `nombre` los junta.
 */
export type Hospital = { modo: "elegido" | "proponer" | "falta"; documentId: string | null; nombre: string | null; opciones: OpcionHospital[] };
export const MAX_OPCIONES = 4;
export const juntarNombres = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);
export function hospitalDe(opciones: OpcionHospital[]): Hospital {
  return { modo: opciones.length ? "elegido" : "falta", documentId: opciones.length === 1 ? opciones[0].documentId : null, nombre: opciones.length ? juntarNombres(opciones.map((o) => o.nombre)) : null, opciones };
}
export type Hoja = {
  cirugia: string | null;
  nivel: string | null;
  lado: string | null;
  hospital: Hospital;
  fecha: string | null;
  horasQuirofano: number | null;
  diasHospital: number | null;
  equipo: string[];
  implantes: string[];
  equipoQuirurgico: string[];
  estudios: string[];
  notas: string | null;
};

const LISTAS = ["equipo", "implantes", "equipoQuirurgico", "estudios"] as const;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const normal = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// ── Dictado ────────────────────────────────────────────────────────────────────────────────

export const SISTEMA_CIRUGIA = `Eres el asistente de captura de un cirujano en México. Recibes lo que dictó de corrido sobre una cirugía que quiere preparar y lo acomodas en una hoja.
Reglas:
- Usa solo lo que dijo, con sus palabras. No inventes, no completes, no deduzcas la cirugía a partir del nivel, ni implantes, estudios o equipo «habituales». Lo que no dijo queda vacío.
- Cada dato lleva en "frase" las palabras exactas del dictado que lo respaldan, copiadas tal cual. Sin frase, déjalo vacío ("").
- Si dijo que algo NO se usa o no se necesita, no lo pongas en las listas: ponlo en notas (excepción: si dijo que va sin implantes o sin instrumentación, implantes = «Sin implantes»).
- horasQuirofano y diasHospital: solo el número, en cifra. Edad, horas, días y fechas no son niveles.
- fecha: AAAA-MM-DD, solo si dijo un día concreto; usa la fecha de hoy que se te da para completar el año. «La próxima semana» va en notas.
- equipo: aparatos (microscopio, arco en C…). implantes: tornillos, cajas, placas, mallas, prótesis… equipoQuirurgico: personas (ayudantes, anestesiólogo, neurofisiólogo…). estudios: estudios y valoraciones que mencionó.
- notas: lo demás que dijo y no cabe en otro campo (edad, alergias, antecedentes, pendientes).
- Español. No escribas nombres ni teléfonos de personas.`;

const DATO = { type: "object", additionalProperties: false, properties: { valor: { type: "string" }, frase: { type: "string" } }, required: ["valor", "frase"] };
const SUELTOS = ["cirugia", "nivel", "lado", "hospital", "fecha", "horasQuirofano", "diasHospital", "notas"];
export const ESQUEMA_CIRUGIA = {
  type: "object",
  additionalProperties: false,
  properties: { ...Object.fromEntries(SUELTOS.map((k) => [k, DATO])), ...Object.fromEntries(LISTAS.map((k) => [k, { type: "array", items: DATO }])) },
  required: [...SUELTOS, ...LISTAS],
};

/**
 * El modelo recibe el texto sin teléfonos, correos ni el nombre del paciente (los que manda la
 * pantalla en `ocultar` y lo que sigue a «paciente», «se llama», «a nombre de»).
 */
export function sinIdentidad(texto: string, ocultar: unknown): string {
  let t = texto.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[correo]").replace(/(?:\+?\d[\s().-]*){10,13}/g, "[teléfono] ");
  // Nombre propio (con mayúsculas) después de una palabra que lo anuncia.
  t = t.replace(/\b([Pp]aciente|[Ss]e llama|[Nn]ombre(?: de)?|[Ss]eñora?|[Dd]on|[Dd]oña)\s+(?:es\s+)?((?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)(?:\s+(?:de\s+|la\s+|del\s+)*[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)*)/g, "$1 [paciente]");
  const nombres = (Array.isArray(ocultar) ? ocultar : [])
    .filter((n): n is string => typeof n === "string")
    .slice(0, 5)
    .flatMap((n) => n.split(/\s+/))
    .filter((p) => p.length >= 3 && /^[\p{L}]+$/u.test(p));
  for (const p of new Set(nombres)) t = t.replace(new RegExp(`(?<![\\p{L}])${p}(?![\\p{L}])`, "giu"), "[paciente]");
  return t;
}

/** Lo que devolvió el modelo, solo con los datos cuya frase sí está en el texto. */
export function limpiarDictadoCirugia(d: any, texto: string) {
  const dicho = ` ${normal(texto)} `;
  const dato = (x: any, max = 200): { valor: string; frase: string } | null => {
    const valor = typeof x?.valor === "string" ? x.valor.trim().slice(0, max) : "";
    const frase = typeof x?.frase === "string" ? normal(x.frase) : "";
    return valor && frase && dicho.includes(` ${frase} `) ? { valor, frase } : null;
  };
  // Las palabras del valor también deben estar dichas (por raíz): la frase real no avala un dato distinto.
  const dichas = dicho.trim().split(" ");
  const fiel = (v: string) => normal(v).split(" ").filter((p) => p.length >= 4 || /\d/.test(p)).every((p) => dichas.some((x) => (/\d/.test(p) ? x === p : x.startsWith(p.slice(0, Math.max(4, p.length - 3))))));
  const palabras = (x: any, max?: number) => {
    const r = dato(x, max);
    return r && fiel(r.valor) ? r.valor : null;
  };
  const numero = (x: any, max: number) => {
    const r = dato(x);
    const n = r ? Number(r.valor.replace(",", ".")) : NaN;
    return Number.isFinite(n) && n > 0 && n <= max ? n : null;
  };
  const f = dato(d?.fecha);
  return {
    cirugia: palabras(d?.cirugia),
    nivel: palabras(d?.nivel, 80),
    lado: palabras(d?.lado, 40),
    hospital: palabras(d?.hospital, 120),
    fecha: f && fechaValida(f.valor) ? f.valor : null,
    horasQuirofano: numero(d?.horasQuirofano, 24),
    diasHospital: numero(d?.diasHospital, 90),
    ...(Object.fromEntries(LISTAS.map((k) => [k, (Array.isArray(d?.[k]) ? d[k] : []).slice(0, 20).map((x: any) => palabras(x, 120)).filter(Boolean)])) as Record<(typeof LISTAS)[number], string[]>),
    notas: dato(d?.notas, 2000)?.valor ?? null,
  };
}

export function fechaValida(v: unknown): v is string {
  if (typeof v !== "string" || !FECHA.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

// ── La hoja que manda ──────────────────────────────────────────────────────────────────────

const txt = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const lista = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map((x) => txt(x, 160)).filter(Boolean) as string[])].slice(0, 30) : []);
const numero = (v: unknown, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 && n <= max ? n : null;
};

export function limpiarHoja(h: any): Hoja {
  // Sin `opciones` (pantalla anterior o solicitud guardada antes) cuenta el hospital suelto.
  const crudas = Array.isArray(h?.hospital?.opciones) && h.hospital.opciones.length ? h.hospital.opciones : [h?.hospital];
  const opciones: OpcionHospital[] = [];
  if (h?.hospital?.modo === "elegido")
    for (const o of crudas.slice(0, 20)) {
      const x = { documentId: txt(o?.documentId, 40), nombre: txt(o?.nombre, 120) ?? "" };
      if ((x.documentId || x.nombre) && !opciones.some((y) => (x.documentId && y.documentId === x.documentId) || (x.nombre && y.nombre === x.nombre))) opciones.push(x);
    }
  return {
    cirugia: txt(h?.cirugia, 200),
    nivel: txt(h?.nivel, 80),
    lado: txt(h?.lado, 40),
    hospital: h?.hospital?.modo === "proponer" ? { modo: "proponer", documentId: null, nombre: null, opciones: [] } : hospitalDe(opciones),
    fecha: fechaValida(h?.fecha) ? h.fecha : null,
    horasQuirofano: numero(h?.horasQuirofano, 24),
    diasHospital: numero(h?.diasHospital, 90),
    equipo: lista(h?.equipo),
    implantes: lista(h?.implantes),
    equipoQuirurgico: lista(h?.equipoQuirurgico),
    estudios: lista(h?.estudios),
    notas: txt(h?.notas, 4000),
  };
}

/** Lo que no dijo, en sus palabras: el equipo lo pregunta; nada se supone. */
export function faltanDe(h: Hoja): string[] {
  return [
    !h.cirugia && "cirugía",
    !h.nivel && !h.lado && "nivel o lado",
    h.hospital.modo === "falta" && "hospital",
    !h.fecha && "fecha",
    !h.horasQuirofano && "horas de quirófano",
    !h.diasHospital && "días de hospital",
    !h.equipo.length && "equipo",
    !h.implantes.length && "implantes",
    !h.equipoQuirurgico.length && "equipo quirúrgico",
    !h.estudios.length && "estudios",
  ].filter(Boolean) as string[];
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Una línea por dato, para la tarea del equipo (que tiene tope; la hoja completa va en el caso). */
export function textoHoja(h: Hoja): string {
  const partes = [
    [h.cirugia, h.nivel, h.lado].filter(Boolean).join(", ") || null,
    h.hospital.modo === "elegido" ? (h.hospital.opciones.length > 1 ? `Cotizar en ${h.hospital.opciones.length} hospitales: ${h.hospital.nombre}` : h.hospital.nombre) : h.hospital.modo === "proponer" ? "Hospital: que Lymbika proponga varias opciones" : null,
    h.fecha ? `Fecha que propone: ${h.fecha}` : null,
    h.horasQuirofano ? `${plural(h.horasQuirofano, "hora", "horas")} de quirófano` : null,
    h.diasHospital ? `${plural(h.diasHospital, "día", "días")} de hospital` : null,
    h.equipo.length ? `Equipo: ${h.equipo.join(", ")}` : null,
    h.implantes.length ? `Implantes: ${h.implantes.join(", ")}` : null,
    h.equipoQuirurgico.length ? `Equipo quirúrgico: ${h.equipoQuirurgico.join(", ")}` : null,
    h.estudios.length ? `Estudios: ${h.estudios.join(", ")}` : null,
  ].filter(Boolean);
  return partes.join(". ");
}

/** El siguiente día hábil después de hoy (`habiles`: 0 = domingo). */
export function siguienteHabil(hoy: string, habiles: number[]): string {
  let d = sumarDias(hoy, 1);
  for (let i = 0; i < 7 && !habiles.includes(new Date(`${d}T12:00:00Z`).getUTCDay()); i++) d = sumarDias(d, 1);
  return d;
}

/** ¿El nombre capturado puede ser el mismo paciente? Comparten al menos una palabra de 3+ letras. */
export function mismoNombre(a: string | null | undefined, b: string | null | undefined): boolean {
  const pa = normal(a ?? "").split(" ").filter((p) => p.length >= 3);
  const pb = new Set(normal(b ?? "").split(" ").filter((p) => p.length >= 3));
  const comunes = pa.filter((p) => pb.has(p)).length;
  return comunes >= Math.min(2, pa.length, pb.size) && comunes > 0;
}
