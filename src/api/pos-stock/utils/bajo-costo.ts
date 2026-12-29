import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Venta bajo costo: reglas puras (sin Strapi) que comparten la revisión previa al cobro, la
 * autorización del encargado y `sale()`.
 *
 * - El precio que se compara es el de la línea SIN IVA (`unitPrice` lo trae con IVA).
 * - El costo es el del lote que va a salir o, sin lote con costo, el último de compra.
 * - Sin costo → no se bloquea: «sin-costo», para revisar.
 * - Costo más de 3 veces el precio → «costo-dudoso» (posible costo mal capturado): no se pide
 *   subir el precio por un error de captura; se marca para revisar.
 * - Precio menor al costo → «bajo-costo»: pide autorización de un encargado con motivo.
 */

export type EstadoCosto = 'ok' | 'bajo-costo' | 'sin-costo' | 'costo-dudoso';

/** Lo que se guarda en `venta-item.alertaCosto` (null = sin alerta). */
export type AlertaCosto = 'bajo-costo-autorizado' | 'bajo-costo-sin-autorizar' | 'sin-costo' | 'costo-dudoso';

export const FACTOR_DUDOSO = 3;
const TOLERANCIA = 0.005; // medio centavo por pieza

const TASAS: Record<string, number> = { iva0: 0, exento: 0, iva8: 0.08, iva16: 0.16 };

/** Tasa de la línea; una desconocida cuenta como 0 (compara el precio completo, el caso más favorable al cajero). */
export function tasaIva(tax: unknown): number {
  return TASAS[String(tax ?? '')] ?? 0;
}

const centavos = (n: number) => Math.round(n * 100) / 100;

export interface Evaluacion {
  estado: EstadoCosto;
  precioSinIva: number;
  costo: number | null;
  /** Precio mínimo por pieza para no perder (= costo), sin y con el IVA de la línea. */
  minimoSinIva: number | null;
  minimoConIva: number | null;
}

export function evaluarLinea(unitPrice: unknown, tax: unknown, costo: number | null): Evaluacion {
  const tasa = tasaIva(tax);
  const precioSinIva = centavos(Number(unitPrice ?? 0) / (1 + tasa));
  if (costo == null || !(costo > 0)) return { estado: 'sin-costo', precioSinIva, costo: null, minimoSinIva: null, minimoConIva: null };
  const minimoSinIva = centavos(costo);
  const minimoConIva = Math.ceil(costo * (1 + tasa) * 100) / 100;
  if (precioSinIva > 0 && costo > FACTOR_DUDOSO * precioSinIva) return { estado: 'costo-dudoso', precioSinIva, costo, minimoSinIva, minimoConIva };
  if (precioSinIva < costo - TOLERANCIA) return { estado: 'bajo-costo', precioSinIva, costo, minimoSinIva, minimoConIva };
  return { estado: 'ok', precioSinIva, costo, minimoSinIva, minimoConIva };
}

// ── Autorización firmada ────────────────────────────────────────────────────────────────────
// No es un JWT de sesión: va firmada con un propósito propio, así que no sirve para entrar al
// POS ni a la API aunque alguien la copie.

export interface LineaAutorizada {
  productDocumentId: string;
  /** Precio con IVA autorizado por pieza: cobrar igual o más queda cubierto. */
  unitPrice: number;
}

export interface Autorizacion {
  v: 1;
  autorizoId: number;
  autorizoNombre: string;
  /** Usuario de la sesión que pidió la autorización (el cajero). */
  cajeroId: number;
  farmacia: string | null;
  motivo: string;
  /** ISO. */
  fecha: string;
  lineas: LineaAutorizada[];
}

const PROPOSITO = 'pos-bajo-costo:v1';

function hmac(secret: string, cuerpo: string): Buffer {
  return createHmac('sha256', `${PROPOSITO}:${secret}`).update(cuerpo).digest();
}

export function firmarAutorizacion(a: Autorizacion, secret: string): string {
  if (!secret) throw new Error('Sin secreto para firmar');
  const cuerpo = Buffer.from(JSON.stringify(a)).toString('base64url');
  return `${cuerpo}.${hmac(secret, cuerpo).toString('base64url')}`;
}

/** La autorización si la firma es válida; `null` si no (alterada, de otro servidor o basura). */
export function leerAutorizacion(token: unknown, secret: string): Autorizacion | null {
  if (typeof token !== 'string' || !secret) return null;
  const [cuerpo, firma, ...resto] = token.split('.');
  if (!cuerpo || !firma || resto.length) return null;
  const esperada = hmac(secret, cuerpo);
  const recibida = Buffer.from(firma, 'base64url');
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return null;
  try {
    const a = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
    return a && a.v === 1 && Array.isArray(a.lineas) ? (a as Autorizacion) : null;
  } catch {
    return null;
  }
}

/** Vigencia: la venta debe registrarse a más tardar 2 h después de autorizar. */
export const VIGENCIA_MS = 2 * 60 * 60 * 1000;

/**
 * ¿La autorización cubre esta línea bajo costo? Mismo producto y precio cobrado igual o mayor
 * al autorizado (un centavo de holgura por redondeo).
 */
export function cubre(a: Autorizacion, productDocumentId: string, unitPrice: number): boolean {
  return a.lineas.some((l) => l.productDocumentId === productDocumentId && Number(unitPrice) >= Number(l.unitPrice) - 0.01);
}

/** Motivo válido: texto con al menos 5 letras útiles; se recorta a 300. */
export function limpiarMotivo(m: unknown): string | null {
  const t = String(m ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return t.replace(/[^\p{L}\p{N}]/gu, '').length >= 5 ? t : null;
}

/** Alerta que se guarda en la línea, según el estado y si la autorización la cubre. */
export function alertaDe(estado: EstadoCosto, autorizada: boolean): AlertaCosto | null {
  if (estado === 'bajo-costo') return autorizada ? 'bajo-costo-autorizado' : 'bajo-costo-sin-autorizar';
  if (estado === 'sin-costo') return 'sin-costo';
  if (estado === 'costo-dudoso') return 'costo-dudoso';
  return null;
}

/** Freno de intentos fallidos de clave de encargado: 5 en 10 min por cajero. */
export class FrenoIntentos {
  private fallos = new Map<string, number[]>();
  constructor(private max = 5, private ventanaMs = 10 * 60 * 1000) {}
  bloqueado(clave: string, ahora = Date.now()): boolean {
    const f = (this.fallos.get(clave) ?? []).filter((t) => ahora - t < this.ventanaMs);
    this.fallos.set(clave, f);
    return f.length >= this.max;
  }
  fallo(clave: string, ahora = Date.now()) {
    this.fallos.set(clave, [...(this.fallos.get(clave) ?? []), ahora]);
  }
  limpiar(clave: string) {
    this.fallos.delete(clave);
  }
}
