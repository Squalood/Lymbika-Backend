/**
 * Identidad corta del paciente para el equipo: nombre y una inicial, nunca el
 * nombre completo. La usan la bandeja (GET /tareas?detalle=caso), el panel Hoy
 * y los avisos para que el pendiente se reconozca sin memorizar el folio.
 */

/** "María Guadalupe Pérez" → "María P." (lo justo para reconocer a la persona). */
export function nombreCorto(n: unknown) {
  const p = String(n ?? "").trim().split(/\s+/).filter(Boolean);
  if (!p.length) return null;
  return p.length > 2 ? `${p[0]} ${p[p.length - 2][0]}.` : p.length === 2 ? `${p[0]} ${p[1][0]}.` : p[0];
}
