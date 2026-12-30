/**
 * Cuenta personal del médico general: reglas puras, sin Strapi (30-dic-2026).
 *
 * - Lugares de Lymbika: las consultas salen del consultorio y el dinero de la caja (POS). Aquí no se
 *   vuelve a capturar nada; sus contadores de procedimientos no son dinero, solo se comparan.
 * - Lugares ajenos y consulta privada: su conteo, con el precio y la comisión que él puso.
 * - Lo que no se sabe (precio, acuerdo) sale null, nunca $0.
 */

export const DIAS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"] as const;
export type Dia = (typeof DIAS)[number];
export type Bloque = { dia: Dia; inicio: string; fin: string };
export type Procedimiento = { nombre: string; precio: number | null };
export type TipoLugar = "ajeno" | "privada" | "lymbika";
export type Lugar = {
  clave: string;
  tipo: TipoLugar;
  nombre: string;
  zona: string;
  horario: Bloque[];
  precio: number | null;
  /** Lo que se queda el lugar por consulta, ya en pesos; null = no se sabe. */
  comision: number | null;
  comisionTipo: "porcentaje" | "fijo";
  comisionValor: number | null;
  /** precio − comisión; null si falta alguno. */
  gana: number | null;
  procedimientos: Procedimiento[];
  /** documentId de la farmacia y de la tarifa de su consulta (solo Lymbika). */
  farmacia: string | null;
  tarifa: string | null;
};
export type Movimiento = { tipo: "consulta" | "procedimiento"; lugar: string; lugarNombre: string | null; nombre: string | null; precio: number | null; comision: number | null; metodo: "efectivo" | "tarjeta"; dia: string };
/** Un cobro suyo en la caja: una línea del POS con su tarifa. */
export type Cobro = { farmacia: string; dia: string; tipo: "consulta" | "procedimiento"; cantidad: number; total: number; metodo: string | null; cuota: number | null };
export type ConsultaSistema = { lugar: string | null; dia: string };

export const PROCEDIMIENTOS_INICIALES: Procedimiento[] = [
  { nombre: "Inyección", precio: null },
  { nombre: "Certificado", precio: null },
];

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const r2 = (n: number) => Math.round(n * 100) / 100;
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const clave = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** null = vacío; undefined = no es un monto válido. */
export function monto(v: unknown, max = 100_000): number | null | undefined {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? r2(n) : undefined;
}

export function limpiarHorario(v: unknown): Bloque[] {
  const out: Bloque[] = [];
  for (const b of Array.isArray(v) ? v.slice(0, 21) : []) {
    const inicio = String(b?.inicio ?? "").slice(0, 5);
    const fin = String(b?.fin ?? "").slice(0, 5);
    if (!DIAS.includes(b?.dia) || !HORA.test(inicio) || !HORA.test(fin) || inicio === fin) continue;
    if (!out.some((x) => x.dia === b.dia && x.inicio === inicio)) out.push({ dia: b.dia, inicio, fin });
  }
  return out;
}

export function limpiarProcedimientos(v: unknown, conPrecio: boolean): Procedimiento[] | { error: string } {
  const out: Procedimiento[] = [];
  for (const p of Array.isArray(v) ? v.slice(0, 20) : []) {
    const nombre = texto(p?.nombre, 60);
    if (!nombre || out.some((x) => clave(x.nombre) === clave(nombre))) continue;
    const precio = conPrecio ? monto(p?.precio) : null;
    if (precio === undefined) return { error: `El precio de «${nombre}» no es válido.` };
    out.push({ nombre, precio });
  }
  return out;
}

export function comisionDe(precio: number | null, tipo: "porcentaje" | "fijo", valor: number | null): number | null {
  if (valor == null) return null;
  if (tipo === "fijo") return precio == null ? valor : Math.min(valor, precio);
  return precio == null ? null : r2((precio * valor) / 100);
}
export const ganaDe = (precio: number | null, comision: number | null) => (precio == null || comision == null ? null : r2(precio - comision));

/** Día y hora de pared en la zona del lugar. */
export function reloj(ahora: Date, zona: string): { dia: string; semana: Dia; hora: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ahora).map((x) => [x.type, x.value]));
  const dia = `${p.year}-${p.month}-${p.day}`;
  return { dia, semana: DIAS[new Date(`${dia}T12:00:00Z`).getUTCDay()], hora: `${p.hour}:${p.minute}` };
}

/** El lugar que le toca a esta hora; un turno puede cruzar la medianoche. Si dos chocan, no se elige solo. */
export function tocaAhora(lugares: Lugar[], ahora: Date): string | null {
  const tocan = lugares.filter((l) => {
    const { semana, hora } = reloj(ahora, l.zona);
    const ayer = DIAS[(DIAS.indexOf(semana) + 6) % 7];
    return l.horario.some((b) => (b.inicio < b.fin ? b.dia === semana && hora >= b.inicio && hora < b.fin : (b.dia === semana && hora >= b.inicio) || (b.dia === ayer && hora < b.fin)));
  });
  return tocan.length === 1 ? tocan[0].clave : null;
}

export type Renglon = {
  dia: string;
  lugar: string;
  nombre: string;
  tipo: TipoLugar;
  consultas: number;
  procedimientos: number;
  efectivo: number;
  tarjeta: number;
  /** Transferencia o pago mixto en caja. */
  otros: number;
  /** null: falta un precio, una comisión o su acuerdo. */
  neta: number | null;
  /** Solo Lymbika: lo que la caja tiene a su nombre, para comparar. */
  caja: { consultas: number; procedimientos: number } | null;
  /** Movimientos sin precio: no suman ingresos. */
  sinPrecio: number;
};

export const SIN_LUGAR = "sin-lugar";

/** Un renglón por día y lugar. */
export function renglones(d: { lugares: Lugar[]; movimientos: Movimiento[]; consultas: ConsultaSistema[]; cobros: Cobro[] }): Renglon[] {
  const por = new Map<string, Renglon>();
  const de = (dia: string, id: string, nombre?: string | null): Renglon => {
    const k = `${dia}|${id}`;
    const l = d.lugares.find((x) => x.clave === id);
    const lymbika = l ? l.tipo === "lymbika" : id === SIN_LUGAR || id.startsWith("lymbika:");
    const r = por.get(k) ?? { dia, lugar: id, nombre: l?.nombre ?? nombre ?? (id === SIN_LUGAR ? "Sin lugar anotado" : "Otro lugar"), tipo: l?.tipo ?? (lymbika ? "lymbika" : id === "privada" ? "privada" : "ajeno"), consultas: 0, procedimientos: 0, efectivo: 0, tarjeta: 0, otros: 0, neta: 0, caja: lymbika && id !== SIN_LUGAR ? { consultas: 0, procedimientos: 0 } : null, sinPrecio: 0 };
    por.set(k, r);
    return r;
  };
  for (const c of d.consultas) {
    // Una consulta del sistema sin farmacia puede ser de cualquier lado: no se le adjudica a ninguno.
    const id = d.lugares.find((l) => l.farmacia && l.farmacia === c.lugar)?.clave ?? SIN_LUGAR;
    de(c.dia, id).consultas += 1;
  }
  for (const m of d.movimientos) {
    const r = de(m.dia, m.lugar, m.lugarNombre);
    if (m.tipo === "consulta") r.consultas += 1;
    else r.procedimientos += 1;
    // En Lymbika el dinero sale de la caja: su conteo no lo suma otra vez.
    if (r.tipo === "lymbika") continue;
    if (m.precio == null) {
      r.sinPrecio += 1;
      r.neta = null;
      continue;
    }
    r[m.metodo] = r2(r[m.metodo] + m.precio);
    r.neta = r.neta == null || m.comision == null ? null : r2(r.neta + m.precio - m.comision);
  }
  for (const c of d.cobros) {
    const r = de(c.dia, `lymbika:${c.farmacia}`);
    r.caja![c.tipo === "consulta" ? "consultas" : "procedimientos"] += c.cantidad;
    const k = c.metodo === "efectivo" ? "efectivo" : c.metodo === "tarjeta" ? "tarjeta" : "otros";
    r[k] = r2(r[k] + c.total);
    r.neta = r.neta == null || c.cuota == null ? null : r2(r.neta + c.total - c.cuota);
  }
  return [...por.values()].sort((a, b) => b.dia.localeCompare(a.dia) || a.nombre.localeCompare(b.nombre, "es"));
}

export type Totales = Pick<Renglon, "consultas" | "procedimientos" | "efectivo" | "tarjeta" | "otros" | "neta" | "sinPrecio">;
export function totales(rs: Renglon[]): Totales {
  const t: Totales = { consultas: 0, procedimientos: 0, efectivo: 0, tarjeta: 0, otros: 0, neta: 0, sinPrecio: 0 };
  for (const r of rs) {
    for (const k of ["consultas", "procedimientos", "efectivo", "tarjeta", "otros", "sinPrecio"] as const) t[k] = r2(t[k] + r[k]);
    t.neta = t.neta == null || r.neta == null ? null : r2(t.neta + r.neta);
  }
  return t;
}
