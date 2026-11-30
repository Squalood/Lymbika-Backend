/**
 * Claves de idempotencia (opKey) generadas por el backend, nunca por el modelo:
 * hash de usuario + operación + contenido + día. Si el agente o la red reintentan
 * la misma operación el mismo día, Strapi devuelve el registro existente en vez
 * de duplicarlo. La misma nota otro día es otra operación.
 */

import crypto from "node:crypto";

export function diaJuarez(ahora: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Ciudad_Juarez",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

export function claveOperacion(prefijo: string, partes: Array<string | number | null | undefined>) {
  const hash = crypto.createHash("sha256").update(JSON.stringify(partes)).digest("hex").slice(0, 40);
  return `${prefijo}:${hash}`;
}
