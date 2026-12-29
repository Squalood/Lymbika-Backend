/**
 * «Mis tratamientos» (28-dic-2026, Dr. Parra): el médico guarda una receta completa con un nombre
 * («Faringitis adulto», «Postoperatorio hernia») y la carga en una consulta con un toque. Vive en su
 * usuario (`user.tratamientosMedico`, privado), como sus datos de receta: es suya y no de un paciente.
 *
 * Seguridad: lo cargado nunca sale solo. Cada línea cargada lleva `tratamiento` (el id de donde vino)
 * y Strapi no manda la receta al POS mientras haya líneas así sin `confirmarReceta: true`; al
 * confirmar se quitan las marcas. Nada clínico se supone: se guarda tal cual lo escribió él.
 */
import { limpiarReceta, texto, type LineaReceta } from "./consulta";

export const MAX_TRATAMIENTOS = 30;
export const ID_TRATAMIENTO = /^t[a-z0-9]{6,24}$/;

export type Tratamiento = {
  id: string;
  nombre: string;
  diagnostico: string | null;
  lineas: LineaReceta[];
  creadoEn: string;
  actualizadoEn: string;
};

const clave = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Lo guardado (puede venir de versiones anteriores o editado a mano): solo lo válido. */
export function leerTratamientos(v: unknown): Tratamiento[] {
  if (!Array.isArray(v)) return [];
  const out: Tratamiento[] = [];
  for (const x of v.slice(0, MAX_TRATAMIENTOS) as any[]) {
    const nombre = texto(x?.nombre, 80);
    const lineas = limpiarReceta(x?.lineas).map(({ tratamiento: _t, ...l }) => l);
    if (!nombre || !lineas.length || typeof x?.id !== "string" || !ID_TRATAMIENTO.test(x.id)) continue;
    out.push({ id: x.id, nombre, diagnostico: texto(x?.diagnostico, 160), lineas, creadoEn: String(x?.creadoEn ?? ""), actualizadoEn: String(x?.actualizadoEn ?? "") });
  }
  return out;
}

export type ResultadoGuardar = { ok: true; lista: Tratamiento[]; tratamiento: Tratamiento } | { ok: false; error: string };

/**
 * Guarda uno: con el mismo nombre (sin acentos ni mayúsculas) lo reemplaza, si no lo agrega. Las
 * marcas `tratamiento` de las líneas no se guardan (una receta cargada y editada se puede volver a guardar).
 */
export function guardarTratamiento(lista: Tratamiento[], body: any, ahora: Date, nuevoId: () => string): ResultadoGuardar {
  const nombre = texto(body?.nombre, 80);
  if (!nombre) return { ok: false, error: "Ponle un nombre al tratamiento." };
  const lineas = limpiarReceta(body?.lineas).map(({ tratamiento: _t, ...l }) => l);
  if (!lineas.length) return { ok: false, error: "La receta está vacía." };
  const igual = lista.find((t) => clave(t.nombre) === clave(nombre));
  if (!igual && lista.length >= MAX_TRATAMIENTOS) return { ok: false, error: `Ya tienes ${MAX_TRATAMIENTOS} tratamientos: borra uno antes de guardar otro.` };
  const iso = ahora.toISOString();
  const t: Tratamiento = { id: igual?.id ?? nuevoId(), nombre, diagnostico: texto(body?.diagnostico, 160), lineas, creadoEn: igual?.creadoEn || iso, actualizadoEn: iso };
  return { ok: true, tratamiento: t, lista: igual ? lista.map((x) => (x.id === igual.id ? t : x)) : [t, ...lista] };
}

/** ¿La receta trae líneas cargadas de un tratamiento que aún no se revisaron? */
export const recetaSinRevisar = (receta: unknown) => Array.isArray(receta) && receta.some((l: any) => typeof l?.tratamiento === "string" && l.tratamiento);
