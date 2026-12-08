/**
 * Contexto de empresa: lo que la empresa está construyendo y por qué.
 *
 * Cuatro secciones de texto (rumbo con objetivos y meta, compromisos con
 * proyecto/responsable/fecha, quién hace qué y reglas de la casa), cada una
 * marcada confidencial o no. Confidencial = solo quien ve lo confidencial
 * (`veConfidencial`). Una fila por versión; la vigente es la única que se usa.
 * Sustituye al documento organizacional V3 como fuente (el V3 queda de
 * respaldo mientras no haya contexto vigente).
 *
 * Su contenido vive solo en la base de datos: nunca en el repositorio, ni en
 * semillas, ni en pruebas (las pruebas usan textos sintéticos).
 */

export const SECCIONES = ["rumbo", "compromisos", "quien", "reglas"] as const;
export type ClaveSeccion = (typeof SECCIONES)[number];

export const TITULO_SECCION: Record<ClaveSeccion, string> = {
  rumbo: "Rumbo (objetivos con meta)",
  compromisos: "Compromisos (proyecto, responsable, fecha)",
  quien: "Quién hace qué",
  reglas: "Reglas de la casa",
};

export const MAX_SECCION = 10_000;
export type Seccion = { clave: ClaveSeccion; texto: string; confidencial: boolean };

const UID = "api::contexto-empresa.contexto-empresa";

/** Normaliza lo que manda Configuración: las cuatro secciones, en orden, texto recortado. Lanza con el motivo si algo no cuadra. */
export function validarSecciones(entrada: unknown): Seccion[] {
  if (!Array.isArray(entrada)) throw new Error("Faltan las secciones.");
  const porClave = new Map<string, any>();
  for (const s of entrada) {
    if (!s || typeof s !== "object") throw new Error("Sección inválida.");
    if (!(SECCIONES as readonly string[]).includes((s as any).clave)) throw new Error(`Sección desconocida: ${String((s as any).clave)}.`);
    porClave.set((s as any).clave, s);
  }
  return SECCIONES.map((clave) => {
    const s = porClave.get(clave) ?? {};
    const texto = typeof s.texto === "string" ? s.texto.replace(/\r\n/g, "\n").trim() : "";
    if (texto.length > MAX_SECCION) throw new Error(`«${TITULO_SECCION[clave]}» pasa de ${MAX_SECCION} caracteres.`);
    return { clave, texto, confidencial: s.confidencial === true };
  });
}

/** Lo que una persona puede ver: sin las secciones confidenciales si no ve lo confidencial, y sin secciones vacías. */
export function seccionesPara(secciones: readonly Seccion[], veConfidencial: boolean): Seccion[] {
  return secciones.filter((s) => s.texto && (veConfidencial || !s.confidencial));
}

/** Texto plano para el modelo, con un encabezado por sección. */
export function textoContexto(secciones: readonly Seccion[]): string {
  return secciones.map((s) => `## ${TITULO_SECCION[s.clave]}\n${s.texto}`).join("\n\n");
}

/**
 * Objetivos y compromisos a los que se liga una tarea del planeador: cada
 * renglón con viñeta (-, •, *, 1.) de «rumbo» y «compromisos» que la persona
 * puede ver. El planeador debe devolver uno de estos textos tal cual.
 */
export function objetivosDe(secciones: readonly Seccion[]): Array<{ seccion: "rumbo" | "compromisos"; texto: string }> {
  const out: Array<{ seccion: "rumbo" | "compromisos"; texto: string }> = [];
  for (const s of secciones) {
    if (s.clave !== "rumbo" && s.clave !== "compromisos") continue;
    for (const linea of s.texto.split("\n")) {
      const m = /^\s*(?:[-•*]|\d+[.)])\s+(.+?)\s*$/.exec(linea);
      if (m && m[1].length >= 4) out.push({ seccion: s.clave, texto: m[1].slice(0, 200) });
    }
  }
  return out;
}

/** La versión vigente (o null si dirección aún no captura nada). */
export async function contextoVigente(strapi: any): Promise<{ version: number; secciones: Seccion[]; actualizado: string | null } | null> {
  const fila = await strapi.db.query(UID).findOne({ where: { estado: "vigente" }, orderBy: [{ version: "desc" }], select: ["version", "secciones", "updatedAt"] });
  if (!fila) return null;
  let secciones: Seccion[];
  try {
    secciones = validarSecciones(fila.secciones);
  } catch {
    return null;
  }
  return { version: fila.version, secciones, actualizado: fila.updatedAt ? new Date(fila.updatedAt).toISOString() : null };
}
