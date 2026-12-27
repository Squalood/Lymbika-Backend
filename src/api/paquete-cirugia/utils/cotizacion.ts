/**
 * Cotizaciones de un caso (26-dic-2026, Dr. Parra): cada emisión es una versión congelada con sus
 * condiciones (hospital, conceptos, importe, vigencia, versión del precio). Cambiar después el
 * precio publicado no la toca. Emitir otra vez crea la versión siguiente y la anterior queda
 * «reemplazada»: nunca se edita una emitida. Reglas puras, sin Strapi.
 */

export type Cotizacion = {
  version: number;
  estado: "vigente" | "reemplazada";
  emitidaEn: string;
  emitidaPor: string;
  serviceRate: string;
  paquete: string | null;
  cirugia: string | null;
  cirujano: string | null;
  hospital: string;
  conceptos: string[];
  noIncluye: string[];
  importe: number;
  moneda: "MXN";
  vigenteHasta: string;
  /** Versión del precio publicado de ese hospital al emitirla (1 = el primero que conoce Lymbika). */
  precioVersion: number;
  motivo: string | null;
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function cotizacionesDe(v: unknown): Cotizacion[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && Number.isInteger((x as any).version)) as Cotizacion[]) : [];
}

/** La última versión, y si ya venció (la vigencia la decide quien emite; aquí solo se compara). */
export function cotizacionActual(lista: Cotizacion[], hoy: string): (Cotizacion & { vencida: boolean }) | null {
  const ultima = [...lista].sort((a, b) => b.version - a.version)[0];
  return ultima ? { ...ultima, vencida: ultima.vigenteHasta < hoy } : null;
}

export function emitirCotizacion(
  previas: Cotizacion[],
  datos: Omit<Cotizacion, "version" | "estado" | "moneda" | "motivo">,
  motivo: string | null,
  hoy: string,
): { lista: Cotizacion[]; nueva: Cotizacion } | { error: string } {
  if (!FECHA.test(datos.vigenteHasta) || datos.vigenteHasta < hoy) return { error: "Escribe hasta cuándo vale la cotización (hoy o después)." };
  if (!(datos.importe > 0)) return { error: "El hospital no tiene precio autorizado: no hay qué cotizar." };
  const hayVigente = previas.some((c) => c.estado === "vigente");
  if (hayVigente && (!motivo || motivo.trim().length < 5)) return { error: "Ya hay una cotización emitida: escribe el motivo de la nueva versión." };
  const version = previas.reduce((m, c) => Math.max(m, c.version), 0) + 1;
  const nueva: Cotizacion = { ...datos, version, estado: "vigente", moneda: "MXN", motivo: hayVigente ? motivo!.trim().slice(0, 500) : null };
  return { lista: [...previas.map((c) => (c.estado === "vigente" ? { ...c, estado: "reemplazada" as const } : c)), nueva], nueva };
}

// ── Versiones del precio publicado por hospital ───────────────────────────────────────────

export type VersionPrecio = { version: number; precio: number; desde: string; por: string; motivo: string | null };

export function versionesDe(v: unknown): VersionPrecio[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && Number.isInteger((x as any).version)) as VersionPrecio[]) : [];
}

/** Versión vigente del precio de un hospital: la última registrada; un precio anterior a esto es la 1. */
export const versionActual = (lista: VersionPrecio[]) => lista.reduce((m, x) => Math.max(m, x.version), 0) || 1;

/** Agrega una versión. Si no había historial y ya existía un precio, ese queda como la 1. */
export function nuevaVersion(lista: VersionPrecio[], anterior: number | null, precio: number, por: string, motivo: string | null, ahora: string): VersionPrecio[] {
  const base: VersionPrecio[] = lista.length ? lista : anterior != null ? [{ version: 1, precio: anterior, desde: "antes del historial", por: "precio ya publicado", motivo: null }] : [];
  const version = base.reduce((m, x) => Math.max(m, x.version), 0) + 1;
  return [...base, { version, precio, desde: ahora, por, motivo }];
}
