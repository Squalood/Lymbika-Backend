/**
 * Google Calendar de los médicos generales: qué está ocupado y crear la cita.
 *
 * Cada médico comparte su calendario con la cuenta de servicio con permiso
 * "Hacer cambios en eventos" (ver google.ts). El asistente solo lee
 * libre/ocupado (no ve títulos ni detalles de otras citas) y crea un evento
 * cuando una persona aprueba la cita. El evento lleva nombre de pila, folio y
 * los últimos 4 dígitos del teléfono; nada clínico.
 *
 * El id del evento sale del id de la propuesta: aprobar dos veces no duplica
 * (Google responde 409 y se toma como ya creado).
 */

import { ErrorDeNegocio } from "../errores.ts";
import { TIEMPO_GOOGLE_MS, apiUrl, tokenGoogle } from "./google.ts";
import { ZONA, type Intervalo } from "./horarios.ts";

const ALCANCE = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy";
const SERVICIO = "Google Calendar";

async function pedir(metodo: "GET" | "POST", ruta: string, cuerpo?: unknown): Promise<{ estado: number; json: any }> {
  let r: Response;
  try {
    r = await fetch(`${apiUrl()}${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${await tokenGoogle(ALCANCE, SERVICIO)}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(TIEMPO_GOOGLE_MS),
    });
  } catch (e) {
    if (e instanceof ErrorDeNegocio) throw e;
    throw new ErrorDeNegocio("UNAVAILABLE", "No se pudo conectar con Google Calendar.");
  }
  return { estado: r.status, json: await r.json().catch(() => null) };
}

/** Intervalos ocupados del calendario entre `desde` y `hasta`. */
export async function ocupados(calendarioId: string, desde: Date, hasta: Date): Promise<Intervalo[]> {
  const { estado, json } = await pedir("POST", "/calendar/v3/freeBusy", {
    timeMin: desde.toISOString(),
    timeMax: hasta.toISOString(),
    timeZone: ZONA,
    items: [{ id: calendarioId }],
  });
  if (estado !== 200) throw new ErrorDeNegocio("UNAVAILABLE", `Google Calendar respondió ${estado}.`);
  const cal = json?.calendars?.[calendarioId];
  if (!cal || (Array.isArray(cal.errors) && cal.errors.length)) {
    throw new ErrorDeNegocio("NOT_FOUND", "Ese calendario no está compartido con el asistente (o no existe). Revisa la agenda del médico en el admin.");
  }
  return (cal.busy ?? []).map((b: any) => ({ inicio: new Date(b.start), fin: new Date(b.end) }));
}

/** ¿Ya existe (y no está cancelado) el evento con ese id? Sirve para reintentos. */
export async function existeEvento(calendarioId: string, id: string): Promise<boolean> {
  const { estado, json } = await pedir("GET", `/calendar/v3/calendars/${encodeURIComponent(calendarioId)}/events/${encodeURIComponent(id)}`);
  if (estado === 404 || estado === 410) return false;
  if (estado !== 200) throw new ErrorDeNegocio("UNAVAILABLE", `Google Calendar respondió ${estado}.`);
  return json?.status !== "cancelled";
}

/** Crea la cita. Devuelve `duplicado: true` si ya existía (mismo id). */
export async function crearEvento(
  calendarioId: string,
  e: { id: string; inicio: Date; fin: Date; titulo: string; descripcion: string },
): Promise<{ duplicado: boolean }> {
  const { estado } = await pedir("POST", `/calendar/v3/calendars/${encodeURIComponent(calendarioId)}/events`, {
    id: e.id,
    summary: e.titulo,
    description: e.descripcion,
    start: { dateTime: e.inicio.toISOString(), timeZone: ZONA },
    end: { dateTime: e.fin.toISOString(), timeZone: ZONA },
  });
  if (estado === 200 || estado === 201) return { duplicado: false };
  if (estado === 409) return { duplicado: true };
  if (estado === 403 || estado === 404) {
    throw new ErrorDeNegocio("FORBIDDEN", "El asistente no puede escribir en ese calendario: el médico debe compartirlo con la cuenta de servicio con permiso para hacer cambios.");
  }
  throw new ErrorDeNegocio("UNKNOWN_EFFECT", `Google Calendar respondió ${estado} al crear la cita. Revisa el calendario antes de repetir.`);
}
