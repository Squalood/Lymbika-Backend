/**
 * Cuenta de servicio de Google, compartida por Drive (solo lectura) y Calendar
 * (agendas de médicos generales). Cada uso pide su propio alcance y solo ve lo
 * que se compartió con la cuenta de servicio (una carpeta de Drive como
 * "Lector"; el calendario de cada médico con "Hacer cambios en eventos").
 *
 * Configuración (variable del servicio, nunca en el repositorio ni en el chat):
 *   GOOGLE_CUENTA_SERVICIO_JSON  JSON de la llave (tal cual o en base64).
 * GOOGLE_TOKEN_URL y GOOGLE_API_URL existen solo para apuntar las pruebas a un simulador local.
 */

import crypto from "node:crypto";
import { ErrorDeNegocio } from "../errores.ts";

export const TIEMPO_GOOGLE_MS = 20_000;

type Credencial = { client_email: string; private_key: string };

export const tokenUrl = () => process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token";
export const apiUrl = () => (process.env.GOOGLE_API_URL ?? "https://www.googleapis.com").replace(/\/$/, "");

/** `servicio` va en los mensajes: "Drive", "Google Calendar". */
export function credencial(servicio: string): Credencial {
  const crudo = process.env.GOOGLE_CUENTA_SERVICIO_JSON?.trim();
  if (!crudo) {
    throw new ErrorDeNegocio("UNAVAILABLE", `${servicio} no está conectado todavía (falta la cuenta de servicio). Lo demás del asistente funciona igual.`);
  }
  try {
    const json = JSON.parse(crudo.startsWith("{") ? crudo : Buffer.from(crudo, "base64").toString("utf8"));
    if (typeof json.client_email !== "string" || typeof json.private_key !== "string") throw new Error();
    return { client_email: json.client_email, private_key: json.private_key };
  } catch {
    throw new ErrorDeNegocio("UNAVAILABLE", "La llave de la cuenta de servicio de Google no es válida.");
  }
}

/** ¿Hay cuenta de servicio configurada? (sin validarla). */
export const googleConfigurado = () => Boolean(process.env.GOOGLE_CUENTA_SERVICIO_JSON?.trim());

const cache = new Map<string, { token: string; vence: number }>();
const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** Token de acceso para `alcance` (uno o varios, separados por espacio), con caché hasta 1 min antes de vencer. */
export async function tokenGoogle(alcance: string, servicio: string): Promise<string> {
  const c = credencial(servicio);
  const clave = `${c.client_email}|${tokenUrl()}|${alcance}`;
  const guardado = cache.get(clave);
  if (guardado && guardado.vence > Date.now() + 60_000) return guardado.token;
  const ahora = Math.floor(Date.now() / 1000);
  const cuerpo = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(
    JSON.stringify({ iss: c.client_email, scope: alcance, aud: tokenUrl(), iat: ahora, exp: ahora + 3600 }),
  )}`;
  const firma = crypto.createSign("RSA-SHA256").update(cuerpo).sign(c.private_key, "base64url");
  let r: Response;
  try {
    r = await fetch(tokenUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${cuerpo}.${firma}` }),
      signal: AbortSignal.timeout(TIEMPO_GOOGLE_MS),
    });
  } catch {
    throw new ErrorDeNegocio("UNAVAILABLE", `No se pudo conectar con ${servicio}.`);
  }
  const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!r.ok || !j?.access_token) throw new ErrorDeNegocio("UNAVAILABLE", `Google rechazó la cuenta de servicio (${servicio}).`);
  cache.set(clave, { token: j.access_token, vence: Date.now() + (j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}
