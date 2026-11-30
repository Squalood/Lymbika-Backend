/**
 * Huecos libres de un médico: su horario de consulta (por día de la semana, en
 * hora de Ciudad Juárez) menos lo ocupado en su calendario. Función pura: la
 * prueban las unitarias sin Google.
 *
 * Reglas:
 * - Solo horarios con al menos `anticipacionMin` desde ahora (por defecto 2 h):
 *   no se ofrece algo que el paciente no alcanza a confirmar.
 * - Se reparten en días distintos (el primero libre de cada día) antes de
 *   repetir día, para dar opciones reales; luego en orden cronológico.
 */

export const ZONA = "America/Ciudad_Juarez";
export const DIAS = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"] as const;
export type Dia = (typeof DIAS)[number];
export type Horario = Partial<Record<Dia, Array<[string, string]>>>;
export type Intervalo = { inicio: Date; fin: Date };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const aMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Valida el JSON de horario que viene de Strapi; ignora lo mal formado. */
export function leerHorario(crudo: unknown): Horario {
  const h: Horario = {};
  if (!crudo || typeof crudo !== "object") return h;
  for (const dia of DIAS) {
    const tramos = (crudo as any)[dia];
    if (!Array.isArray(tramos)) continue;
    const validos = tramos.filter(
      (t: unknown): t is [string, string] =>
        Array.isArray(t) && t.length === 2 && HHMM.test(String(t[0])) && HHMM.test(String(t[1])) && aMin(String(t[0])) < aMin(String(t[1])),
    );
    if (validos.length) h[dia] = validos;
  }
  return h;
}

const partesLocales = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "YYYY-MM-DD" en Juárez. */
export function fechaLocal(d: Date): string {
  const p = Object.fromEntries(partesLocales.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Minutos que Juárez va detrás (o delante) de UTC en ese instante. */
function desfaseMin(d: Date): number {
  const p = Object.fromEntries(partesLocales.formatToParts(d).map((x) => [x.type, x.value]));
  const comoUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return Math.round((comoUtc - Math.floor(d.getTime() / 60_000) * 60_000) / 60_000);
}

/** Instante de "fecha HH:MM" en hora de Juárez (con horario de verano si aplica). */
export function instanteLocal(fecha: string, hhmm: string): Date {
  const [y, m, d] = fecha.split("-").map(Number);
  const comoUtc = Date.UTC(y, m - 1, d, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)));
  let t = comoUtc - desfaseMin(new Date(comoUtc)) * 60_000;
  // Segunda pasada por si el desfase cambia entre la estimación y el resultado (cambio de horario).
  t = comoUtc - desfaseMin(new Date(t)) * 60_000;
  return new Date(t);
}

export function sumarDiasFecha(fecha: string, n: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const diaDeFecha = (fecha: string): Dia => {
  const [y, m, d] = fecha.split("-").map(Number);
  return DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

const seEnciman = (a: Intervalo, b: Intervalo) => a.inicio < b.fin && b.inicio < a.fin;

export function huecosLibres(o: {
  horario: Horario;
  duracionMin: number;
  ocupados: Intervalo[];
  desde: Date;
  dias: number;
  cantidad: number;
  anticipacionMin?: number;
}): Intervalo[] {
  const minimo = new Date(o.desde.getTime() + (o.anticipacionMin ?? 120) * 60_000);
  const porDia: Intervalo[][] = [];
  const hoy = fechaLocal(o.desde);
  for (let n = 0; n < o.dias; n++) {
    const fecha = sumarDiasFecha(hoy, n);
    const libres: Intervalo[] = [];
    for (const [a, b] of o.horario[diaDeFecha(fecha)] ?? []) {
      for (let t = aMin(a); t + o.duracionMin <= aMin(b); t += o.duracionMin) {
        const hh = (x: number) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
        const hueco = { inicio: instanteLocal(fecha, hh(t)), fin: instanteLocal(fecha, hh(t + o.duracionMin)) };
        if (hueco.inicio < minimo) continue;
        if (o.ocupados.some((x) => seEnciman(hueco, x))) continue;
        libres.push(hueco);
      }
    }
    if (libres.length) porDia.push(libres);
  }
  const elegidos: Intervalo[] = [];
  for (const dia of porDia) if (elegidos.length < o.cantidad) elegidos.push(dia[0]);
  for (const dia of porDia) for (const h of dia.slice(1)) if (elegidos.length < o.cantidad) elegidos.push(h);
  return elegidos.sort((x, y) => x.inicio.getTime() - y.inicio.getTime());
}

const formatoTexto = new Intl.DateTimeFormat("es-MX", {
  timeZone: ZONA,
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "martes 1 de diciembre, 10:00" (hora de Juárez). */
export function textoHorario(d: Date): string {
  const p = Object.fromEntries(formatoTexto.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day} de ${p.month}, ${p.hour}:${p.minute}`;
}
