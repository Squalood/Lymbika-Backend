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
  /** Null = precio a mano que autorizó dirección (cirugía sin paquete). */
  serviceRate: string | null;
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
  /**
   * Comparativo (1-ene-2027): varios hospitales en la misma cotización, todos con precio autorizado.
   * Mientras el paciente no elige, `importe` es el menor («desde») y `hospital` junta los nombres;
   * al elegir, los dos pasan a ser los de su opción. Las opciones emitidas nunca cambian.
   */
  opciones?: OpcionCotizada[];
  elegida?: string | null;
};
export type OpcionCotizada = { hospital: string; serviceRate: string | null; importe: number; conceptos: string[]; noIncluye: string[]; precioVersion: number };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function cotizacionesDe(v: unknown): Cotizacion[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && Number.isInteger((x as any).version)) as Cotizacion[]) : [];
}

/** La última versión, y si ya venció (la vigencia la decide quien emite; aquí solo se compara). */
export function cotizacionActual(lista: Cotizacion[], hoy: string): (Cotizacion & { vencida: boolean }) | null {
  const ultima = [...lista].sort((a, b) => b.version - a.version)[0];
  return ultima ? { ...ultima, vencida: ultima.vigenteHasta < hoy } : null;
}

/** ¿Es un comparativo en el que el paciente aún no elige? */
export const sinElegir = (c: Cotizacion | null | undefined) => Boolean(c && (c.opciones?.length ?? 0) > 1 && !c.elegida);

/** El paciente eligió: la cotización vigente queda con el hospital y el importe de esa opción. */
export function elegirOpcion(lista: Cotizacion[], hospital: string, hoy: string): { lista: Cotizacion[]; opcion: OpcionCotizada } | { error: string } {
  const actual = cotizacionActual(lista, hoy);
  const opcion = actual?.opciones?.find((o) => o.hospital === hospital);
  if (!actual || !opcion) return { error: "Esa opción no está en la cotización vigente." };
  if (actual.vencida) return { error: "La cotización ya venció: emite una nueva antes de elegir." };
  return {
    opcion,
    lista: lista.map((c) => (c.version === actual.version ? { ...c, elegida: hospital, hospital, importe: opcion.importe, serviceRate: opcion.serviceRate, conceptos: opcion.conceptos, noIncluye: opcion.noIncluye, precioVersion: opcion.precioVersion } : c)),
  };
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

/** Lo que ve el paciente en «Mi caso»: hospital, total y si es la que eligió. Null si no es comparativo. */
export function opcionesPublicas(v: unknown): Array<{ hospital: string; amount: number; chosen: boolean }> | null {
  const c = cotizacionesDe(v).find((x) => x.estado === "vigente");
  return (c?.opciones?.length ?? 0) > 1 ? c!.opciones!.map((o) => ({ hospital: o.hospital, amount: o.importe, chosen: c!.elegida === o.hospital })) : null;
}
