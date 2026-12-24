/**
 * Servicios, horario y tarifas que el médico edita desde «Mi práctica» (23-dic-2026: «Editarlos
 * desde aquí es lo siguiente que conectamos»). Lógica pura, sin Strapi, para probarla sola.
 *
 * Qué se publica al guardar y qué no:
 * - Texto de su perfil (sobre mí, idiomas, días y horas de consulta, redes) y la duración de cada
 *   servicio: son del médico y se publican al guardar.
 * - Precios (consulta `priceCon` y el `price` de cada tarifa): NO se escriben. Alimentan las páginas
 *   de R+C, Juárez, los paquetes y el cobro del POS (y `priceCon` va ligado al precio con IVA de su
 *   tarifa de consulta, ver `lib/doctor-perfil.ts` del front). Se vuelven una solicitud para
 *   coordinación con el antes y el después; coordinación la aplica en el admin.
 */

export const CAMPOS_PERFIL = {
  about: 2000,
  languagesSpoken: 120,
  dayAvailable: 200,
  facebook: 200,
  instagram: 200,
  web: 200,
  tiktok: 200,
} as const;
const REDES = new Set(["facebook", "instagram", "web", "tiktok"]);
const HORA = /^([01]\d|2[0-3]):([0-5]\d)(:\d\d(\.\d{1,3})?)?$/;
const ID = /^[a-z0-9]{20,32}$/;

export const PRECIO_MAX = 500_000;
export const DURACION_MIN = 5;
export const DURACION_MAX = 480;

export type PerfilEditable = Partial<Record<keyof typeof CAMPOS_PERFIL | "startAvailability" | "closedAvailability", string | null>>;

/** HH:MM → formato `time` de Strapi; vacío = borrar; inválido = undefined (error). */
function hora(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const m = HORA.exec(v.trim());
  return m ? `${m[1]}:${m[2]}:00.000` : undefined;
}

/**
 * Solo los campos permitidos y presentes en el cuerpo. Cadena vacía = borrar (null). Las redes
 * deben ser una dirección https o un usuario sin espacios. Devuelve un texto si algo no sirve.
 */
export function limpiarPerfil(v: unknown): PerfilEditable | string {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  const fuera: PerfilEditable = {};
  for (const [k, max] of Object.entries(CAMPOS_PERFIL) as [keyof typeof CAMPOS_PERFIL, number][]) {
    if (!(k in o)) continue;
    const x = o[k];
    if (x === null || (typeof x === "string" && !x.trim())) {
      fuera[k] = null;
      continue;
    }
    if (typeof x !== "string") return `«${k}» debe ser texto.`;
    const t = x.trim();
    if (t.length > max) return `«${k}» admite hasta ${max} caracteres.`;
    if (REDES.has(k) && (/\s/.test(t) || (/^[a-z]+:/i.test(t) && !/^https:\/\//i.test(t)))) return `«${k}» debe ser una dirección https o tu usuario.`;
    fuera[k] = t;
  }
  for (const k of ["startAvailability", "closedAvailability"] as const) {
    if (!(k in o)) continue;
    const h = hora(o[k]);
    if (h === undefined) return "La hora debe ir como HH:MM (24 h).";
    fuera[k] = h;
  }
  if (fuera.startAvailability && fuera.closedAvailability && fuera.startAvailability >= fuera.closedAvailability) {
    return "La hora de cierre debe ser después de la de inicio.";
  }
  return fuera;
}

export type TarifaPropia = { documentId: string; nombre: string; precio: number | null; duracion: number | null };
export type CambioTarifa = { documentId: string; precio?: number; duracion?: number | null };

function numero(x: unknown): number | undefined {
  const n = typeof x === "string" && x.trim() ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Cambios a sus tarifas. Solo las del médico (`propias`): un documentId ajeno es error, no se
 * ignora en silencio. Precio entre 1 y 500 000; duración entre 5 y 480 min (null = sin dato).
 */
export function limpiarTarifas(v: unknown, propias: TarifaPropia[]): CambioTarifa[] | string {
  if (v == null) return [];
  if (!Array.isArray(v)) return "Las tarifas deben ir como lista.";
  if (v.length > 40) return "Demasiadas tarifas a la vez.";
  const ids = new Set(propias.map((p) => p.documentId));
  const fuera: CambioTarifa[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") return "Tarifa inválida.";
    const { documentId, precio, duracion } = x as Record<string, unknown>;
    if (typeof documentId !== "string" || !ID.test(documentId) || !ids.has(documentId)) return "Esa tarifa no es tuya.";
    const c: CambioTarifa = { documentId };
    if (precio !== undefined && precio !== null && precio !== "") {
      const p = numero(precio);
      if (p === undefined || p < 1 || p > PRECIO_MAX) return `El precio debe estar entre $1 y $${PRECIO_MAX.toLocaleString("es-MX")}.`;
      c.precio = Math.round(p * 100) / 100;
    }
    if (duracion !== undefined) {
      if (duracion === null || duracion === "") c.duracion = null;
      else {
        const d = numero(duracion);
        if (d === undefined || !Number.isInteger(d) || d < DURACION_MIN || d > DURACION_MAX) return `La duración va de ${DURACION_MIN} a ${DURACION_MAX} minutos.`;
        c.duracion = d;
      }
    }
    fuera.push(c);
  }
  return fuera;
}

/** Precio de consulta pedido (`priceCon`): número válido o undefined si no viene. */
export function limpiarPrecioConsulta(v: unknown): number | undefined | string {
  if (v === undefined || v === null || v === "") return undefined;
  const p = numero(v);
  if (p === undefined || p < 1 || p > PRECIO_MAX) return `El precio de consulta debe estar entre $1 y $${PRECIO_MAX.toLocaleString("es-MX")}.`;
  return Math.round(p * 100) / 100;
}

const pesos = (n: number | null) => (n == null ? "sin precio" : `$${n.toLocaleString("es-MX", { maximumFractionDigits: 2 })}`);

export type SolicitudPrecio = { clave: string; texto: string };

/**
 * Lo que de verdad cambia de precio, en líneas para la tarea de coordinación. Igual al actual = no
 * es solicitud. Duraciones aparte: esas sí se guardan.
 */
export function solicitudesDePrecio(
  actualConsulta: number | null,
  pedidoConsulta: number | undefined,
  propias: TarifaPropia[],
  cambios: CambioTarifa[],
): SolicitudPrecio[] {
  const fuera: SolicitudPrecio[] = [];
  if (pedidoConsulta !== undefined && pedidoConsulta !== (actualConsulta == null ? null : Number(actualConsulta))) {
    fuera.push({ clave: `consulta=${pedidoConsulta}`, texto: `Precio de consulta en su perfil: ${pesos(actualConsulta)} → ${pesos(pedidoConsulta)}` });
  }
  for (const c of cambios) {
    if (c.precio === undefined) continue;
    const t = propias.find((p) => p.documentId === c.documentId)!;
    if (t.precio != null && Number(t.precio) === c.precio) continue;
    fuera.push({ clave: `${c.documentId}=${c.precio}`, texto: `${t.nombre}: ${pesos(t.precio)} → ${pesos(c.precio)}` });
  }
  return fuera;
}

/** Duraciones que cambian de verdad (las que se escriben). */
export function duracionesQueCambian(propias: TarifaPropia[], cambios: CambioTarifa[]): { documentId: string; duracion: number | null }[] {
  return cambios
    .filter((c) => c.duracion !== undefined)
    .filter((c) => (propias.find((p) => p.documentId === c.documentId)?.duracion ?? null) !== c.duracion)
    .map((c) => ({ documentId: c.documentId, duracion: c.duracion ?? null }));
}
