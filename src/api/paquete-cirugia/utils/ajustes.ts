/**
 * Lo propio de un paciente (26-dic-2026): estudios, material y equipo que el cirujano o el equipo
 * agregan a SU caso sin tocar la plantilla ni el paquete. Vive en `case.ajustesPaquete`.
 * Los estudios extra se vuelven requisitos del caso (filas de `estudio`, como los demás).
 * Quitar algo del paquete sigue siendo «No aplica» con motivo. Reglas puras, sin Strapi.
 */

import type { Requisito } from "./paquete";

export type TipoAjuste = "estudio" | "material" | "equipo";
export const TIPOS_AJUSTE: TipoAjuste[] = ["estudio", "material", "equipo"];
export type Ajuste = { clave: string; nombre: string; por: string; en: string };
export type AjustesPaquete = Record<TipoAjuste, Ajuste[]>;

const sinAcentos = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const claveDe = (tipo: TipoAjuste, nombre: string) => `extra_${tipo}_${sinAcentos(nombre).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)}`;

export function ajustesDe(v: unknown): AjustesPaquete {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const lista = (x: unknown) => (Array.isArray(x) ? (x.filter((a: any) => a && typeof a.clave === "string" && typeof a.nombre === "string") as Ajuste[]).slice(0, 30) : []);
  return { estudio: lista(o.estudio), material: lista(o.material), equipo: lista(o.equipo) };
}

export function agregarAjuste(aj: AjustesPaquete, tipo: TipoAjuste, nombre: string, por: string, en: string, yaEnPaquete: string[]): { ajustes: AjustesPaquete; ajuste: Ajuste } | { error: string } {
  const limpio = nombre.trim().replace(/\s+/g, " ").slice(0, 120);
  if (limpio.length < 3) return { error: "Escribe qué agregar." };
  const clave = claveDe(tipo, limpio);
  const igual = (x: string) => sinAcentos(x).trim() === sinAcentos(limpio);
  if (aj[tipo].some((a) => a.clave === clave) || yaEnPaquete.some(igual)) return { error: "Eso ya está en este caso." };
  if (aj[tipo].length >= 30) return { error: "Demasiados agregados." };
  const ajuste = { clave, nombre: limpio, por, en };
  return { ajustes: { ...aj, [tipo]: [...aj[tipo], ajuste] }, ajuste };
}

export function quitarAjuste(aj: AjustesPaquete, tipo: TipoAjuste, clave: string): AjustesPaquete | null {
  if (!aj[tipo].some((a) => a.clave === clave)) return null;
  return { ...aj, [tipo]: aj[tipo].filter((a) => a.clave !== clave) };
}

/** Estudios extra del paciente como requisitos del caso: siempre aplican (los pidió alguien). */
export const requisitosExtra = (aj: AjustesPaquete): Requisito[] => aj.estudio.map((a) => ({ clave: a.clave, nombre: a.nombre, tipo: "estudio", regla: { siempre: true } }));
