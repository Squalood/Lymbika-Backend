/**
 * Webhook de Meta: handshake (GET) y firma (POST).
 * - GET ?hub.mode=subscribe&hub.verify_token=…&hub.challenge=… → challenge si el token coincide.
 * - POST con X-Hub-Signature-256: sha256=<HMAC-SHA256(app secret, cuerpo crudo)>.
 *   Se valida sobre los bytes tal como llegaron (antes de JSON.parse) y en tiempo constante.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export function firmaValida(cuerpoCrudo: Buffer, encabezado: string | string[] | undefined, appSecret: string): boolean {
  if (typeof encabezado !== "string" || !encabezado.startsWith("sha256=")) return false;
  const recibida = Buffer.from(encabezado.slice(7), "hex");
  const esperada = createHmac("sha256", appSecret).update(cuerpoCrudo).digest();
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

/** Respuesta al handshake: el challenge si todo coincide; null si no (→ 403). */
export function responderHandshake(url: URL, verifyToken: string): string | null {
  const modo = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge");
  if (modo !== "subscribe" || !challenge || !/^[\w-]{1,200}$/.test(challenge)) return null;
  const a = createHmac("sha256", "hs").update(token).digest();
  const b = createHmac("sha256", "hs").update(verifyToken).digest();
  return timingSafeEqual(a, b) ? challenge : null;
}
