/**
 * Fechas de operación en la zona de la clínica.
 *
 * Los resúmenes, vencimientos y "para hoy" se cuentan con el día de Ciudad
 * Juárez, no con el del servidor (Render corre en UTC: a las 18:00 locales ya
 * es "mañana" en UTC). Las fechas sin hora (`date` de Strapi) ya vienen como
 * YYYY-MM-DD y se comparan como texto; las `datetime` se convierten a día local.
 */

export const ZONA_OPERACION = "America/Ciudad_Juarez";

const formatoDia = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA_OPERACION,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Día local (YYYY-MM-DD) de un instante. */
export function diaLocal(instante: Date | string | number): string {
  return formatoDia.format(new Date(instante));
}

export function hoyLocal(ahora: Date = new Date()): string {
  return diaLocal(ahora);
}

/** Suma días a una fecha YYYY-MM-DD (aritmética de calendario, sin zona). */
export function sumarDias(dia: string, dias: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Lunes (YYYY-MM-DD) de la semana ISO que contiene el día. */
export function lunesDe(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  const desdeLunes = (d.getUTCDay() + 6) % 7;
  return sumarDias(dia, -desdeLunes);
}

/** Semana ISO como "2026-W48". */
export function semanaIso(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  const jueves = new Date(d);
  jueves.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const anio = jueves.getUTCFullYear();
  const primerJueves = new Date(Date.UTC(anio, 0, 4, 12));
  primerJueves.setUTCDate(primerJueves.getUTCDate() + 3 - ((primerJueves.getUTCDay() + 6) % 7));
  const semana = 1 + Math.round((jueves.getTime() - primerJueves.getTime()) / (7 * 86400000));
  return `${anio}-W${String(semana).padStart(2, "0")}`;
}
