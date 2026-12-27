/** Etapas antes de la cirugía: si se captura que ya se operó, el caso pasa a seguimiento. */
export const ANTES_DE_OPERAR = ["new", "in_coordination", "in_assessment", "in_decision", "scheduled", "in_surgery"];

/** Hoy en Ciudad Juárez, YYYY-MM-DD. */
export const hoyJuarez = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez" }).format(new Date());

/**
 * Decide la etapa nueva cuando se captura `cirugiaRealizadaEn` (25-dic-2026). Antes eran dos
 * capturas para un solo hecho (la fecha y la etapa): si se olvidaba la etapa, el caso seguía
 * «en decisión» y los seguimientos de la cotización seguían saliendo. Solo avanza cuando la
 * fecha pasa de vacía a una fecha que no es futura, la petición no trae `estado` (lo que el
 * equipo elija a mano manda) y el caso está antes de operar; cerrado o en seguimiento no cambia.
 */
export function etapaPorCirugiaRealizada(o: { nueva: unknown; anterior: string | null | undefined; estado: string | null | undefined; trajoEstado: boolean; hoy: string }): string | null {
  if (o.trajoEstado || typeof o.nueva !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(o.nueva)) return null;
  if (o.anterior) return null;
  if (o.nueva.slice(0, 10) > o.hoy) return null;
  return o.estado && ANTES_DE_OPERAR.includes(o.estado) ? "in_follow_up" : null;
}
