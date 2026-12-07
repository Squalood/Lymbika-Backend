/**
 * C10 (revisión de Adrián): en el correo, folio y conteos; el detalle, en el
 * dashboard. Las rutinas se calculan una vez para el panel (con títulos,
 * próximas acciones y estudios, que se ven con sesión) y otra "para correo",
 * donde esos textos libres se cambian por folio y tipo.
 *
 * `paraCorreo` envuelve un cálculo síncrono: mientras corre, `enCorreo()` es
 * true. Como el cálculo no tiene await, ninguna otra petición se intercala.
 */

import type { TareaOp } from "./snapshot";

let activo = false;

export const enCorreo = () => activo;

export function paraCorreo<T>(calculo: () => T): T {
  const antes = activo;
  activo = true;
  try {
    return calculo();
  } finally {
    activo = antes;
  }
}

/** Una tarea en un correo: folio y tipo, nunca su título libre. */
export function tareaEnCorreo(t: Pick<TareaOp, "folio" | "tipo" | "confidencial">): string {
  if (t.confidencial) return "Tarea confidencial";
  const tipo = (t.tipo || "tarea").replace(/_/g, " ");
  return t.folio ? `${t.folio} (${tipo})` : `Tarea de ${tipo}`;
}
