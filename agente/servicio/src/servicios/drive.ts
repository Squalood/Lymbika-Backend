/**
 * Google Drive de solo lectura: listas de precios y otros Excel del equipo.
 *
 * Seguridad: una cuenta de servicio de Google con alcance `drive.readonly`. Solo
 * ve lo que se compartió con ella (una carpeta, como "Lector"); esa es la
 * frontera. Nunca escribe, mueve ni comparte nada. Cada lectura deja una línea
 * de auditoría (usuario, archivo, hora) en el log del servicio.
 *
 * Configuración (variable del servicio, nunca en el repositorio ni en el chat):
 *   GOOGLE_CUENTA_SERVICIO_JSON  JSON de la llave de la cuenta de servicio (tal cual o en base64).
 * Sin ella, las herramientas responden UNAVAILABLE y el resto del asistente sigue igual.
 * GOOGLE_TOKEN_URL y GOOGLE_API_URL existen solo para apuntar las pruebas a un simulador local.
 *
 * Las hojas de Google se exportan como .xlsx y pasan por el mismo lector que los
 * .xlsx subidos (xlsx.ts), así basta con el permiso de Drive.
 */

import crypto from "node:crypto";
import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { MAX_BYTES_XLSX, leerXlsx } from "./xlsx.ts";

const ALCANCE = "https://www.googleapis.com/auth/drive.readonly";
const MIME_SHEETS = "application/vnd.google-apps.spreadsheet";
const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_ARCHIVOS = 10;
const MAX_FILAS_RESPUESTA = 40;
const TIEMPO_MS = 20_000;

type Credencial = { client_email: string; private_key: string };

const tokenUrl = () => process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token";
const apiUrl = () => (process.env.GOOGLE_API_URL ?? "https://www.googleapis.com").replace(/\/$/, "");

function credencial(): Credencial {
  const crudo = process.env.GOOGLE_CUENTA_SERVICIO_JSON?.trim();
  if (!crudo) {
    throw new ErrorDeNegocio("UNAVAILABLE", "Drive no está conectado todavía (falta la cuenta de servicio). Lo demás del asistente funciona igual.");
  }
  try {
    const json = JSON.parse(crudo.startsWith("{") ? crudo : Buffer.from(crudo, "base64").toString("utf8"));
    if (typeof json.client_email !== "string" || typeof json.private_key !== "string") throw new Error();
    return { client_email: json.client_email, private_key: json.private_key };
  } catch {
    throw new ErrorDeNegocio("UNAVAILABLE", "La llave de la cuenta de servicio de Google no es válida.");
  }
}

let cache: { clave: string; token: string; vence: number } | null = null;

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

async function token(): Promise<string> {
  const c = credencial();
  const clave = `${c.client_email}|${tokenUrl()}`;
  if (cache && cache.clave === clave && cache.vence > Date.now() + 60_000) return cache.token;
  const ahora = Math.floor(Date.now() / 1000);
  const cuerpo = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(
    JSON.stringify({ iss: c.client_email, scope: ALCANCE, aud: tokenUrl(), iat: ahora, exp: ahora + 3600 }),
  )}`;
  const firma = crypto.createSign("RSA-SHA256").update(cuerpo).sign(c.private_key, "base64url");
  let r: Response;
  try {
    r = await fetch(tokenUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${cuerpo}.${firma}` }),
      signal: AbortSignal.timeout(TIEMPO_MS),
    });
  } catch {
    throw new ErrorDeNegocio("UNAVAILABLE", "No se pudo conectar con Google Drive.");
  }
  const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!r.ok || !j?.access_token) throw new ErrorDeNegocio("UNAVAILABLE", "Google rechazó la cuenta de servicio de Drive.");
  cache = { clave, token: j.access_token, vence: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

async function pedir(ruta: string, params: Record<string, string>, binario = false): Promise<any> {
  const url = `${apiUrl()}${ruta}?${new URLSearchParams(params)}`;
  let r: Response;
  try {
    r = await fetch(url, { headers: { Authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(TIEMPO_MS) });
  } catch (e) {
    if (e instanceof ErrorDeNegocio) throw e;
    throw new ErrorDeNegocio("UNAVAILABLE", "No se pudo conectar con Google Drive.");
  }
  if (r.status === 404) throw new ErrorDeNegocio("NOT_FOUND", "Ese archivo no existe o no está compartido con el asistente.");
  if (!r.ok) throw new ErrorDeNegocio("UNAVAILABLE", `Google Drive respondió ${r.status}.`);
  if (!binario) return r.json();
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES_XLSX) throw new ErrorDeNegocio("VALIDATION", "El archivo es demasiado grande para leerlo (máximo 5 MB).");
  return buf;
}

const normalizar = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const palabras = (q: string) =>
  normalizar(q)
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length > 1);

/** Escapa un valor para la sintaxis de búsqueda de Drive ('...'). */
const literal = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

function auditar(ctx: Contexto, evento: string, detalle: Record<string, unknown>) {
  console.info(JSON.stringify({ evento, usuario: ctx.usuario.id, ...detalle, en: ctx.ahora().toISOString() }));
}

// ── Buscar archivos ─────────────────────────────────────────────────────────

export const esquemaBuscarDrive = z.object({ consulta: z.string().trim().min(2).max(120) }).strict();

export async function buscarEnDrive(ctx: Contexto, entrada: z.input<typeof esquemaBuscarDrive>) {
  const e = esquemaBuscarDrive.parse(entrada);
  const ps = palabras(e.consulta).slice(0, 6);
  if (!ps.length) throw new ErrorDeNegocio("VALIDATION", "Escribe qué buscar (por ejemplo: precios hernia).");
  // Cada palabra debe aparecer en el nombre o en el contenido.
  const q = ["trashed = false", ...ps.map((p) => `(name contains ${literal(p)} or fullText contains ${literal(p)})`)].join(" and ");
  const r = await pedir("/drive/v3/files", {
    q,
    pageSize: String(MAX_ARCHIVOS),
    fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
    includeItemsFromAllDrives: "true",
    supportsAllDrives: "true",
  });
  auditar(ctx, "busqueda_drive", { palabras: ps.length });
  const archivos = (r?.files ?? []).map((f: any) => ({
    archivo: f.id,
    nombre: f.name,
    esHojaDeCalculo: f.mimeType === MIME_SHEETS || f.mimeType === MIME_XLSX,
    actualizado: f.modifiedTime ?? null,
    enlace: f.webViewLink ?? null,
  }));
  return {
    archivos,
    fuente: "Google Drive (solo lo compartido con el asistente).",
    ...(archivos.length ? {} : { sugerencia: "No encontré archivos. Prueba con otras palabras o pregunta en qué carpeta está." }),
  };
}

// ── Leer una hoja ───────────────────────────────────────────────────────────

export const esquemaLeerHoja = z
  .object({
    archivo: z.string().trim().regex(/^[A-Za-z0-9_-]{10,200}$/, "Usa el id que devolvió buscar_en_drive."),
    buscar: z.string().trim().min(1).max(120).optional(),
    hoja: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export async function leerHoja(ctx: Contexto, entrada: z.input<typeof esquemaLeerHoja>) {
  const e = esquemaLeerHoja.parse(entrada);
  const meta = await pedir(`/drive/v3/files/${e.archivo}`, { fields: "id,name,mimeType,modifiedTime,webViewLink", supportsAllDrives: "true" });
  let buf: Buffer;
  if (meta.mimeType === MIME_SHEETS) {
    buf = await pedir(`/drive/v3/files/${e.archivo}/export`, { mimeType: MIME_XLSX }, true);
  } else if (meta.mimeType === MIME_XLSX) {
    buf = await pedir(`/drive/v3/files/${e.archivo}`, { alt: "media", supportsAllDrives: "true" }, true);
  } else {
    throw new ErrorDeNegocio("VALIDATION", "Ese archivo no es una hoja de cálculo (Excel o Google Sheets).");
  }
  let hojas;
  try {
    hojas = leerXlsx(buf);
  } catch {
    throw new ErrorDeNegocio("VALIDATION", "No pude leer ese Excel.");
  }
  if (e.hoja) hojas = hojas.filter((h) => normalizar(h.nombre).includes(normalizar(e.hoja)));
  const buscadas = e.buscar ? palabras(e.buscar) : [];
  auditar(ctx, "lectura_drive", { archivo: e.archivo });

  return {
    archivo: { nombre: meta.name, actualizado: meta.modifiedTime ?? null, enlace: meta.webViewLink ?? null },
    hojas: hojas.map((h) => {
      const conDatos = h.filas.filter((f) => f.some((v) => v !== ""));
      const [encabezados = [], ...resto] = conDatos;
      const coinciden = buscadas.length
        ? resto.filter((f) => {
            const texto = normalizar(f.join(" "));
            return buscadas.every((p) => texto.includes(p));
          })
        : resto;
      return {
        nombre: h.nombre,
        encabezados,
        filas: coinciden.slice(0, MAX_FILAS_RESPUESTA),
        coincidencias: coinciden.length,
        totalFilas: resto.length,
      };
    }),
    aviso: "Valores tal como están en el archivo. Menciona el archivo y su fecha de actualización; no calcules ni autorices precios.",
  };
}
