/**
 * Utilidades de prueba. Las de integración necesitan un Strapi local recién
 * sembrado (scripts/probar.sh lo hace): leen .tmp/agente-semilla.json.
 */

import fs from "node:fs";
import path from "node:path";
import { ClienteStrapi } from "../src/strapi/cliente.ts";
import { AlmacenPropuestas } from "../src/servicios/propuestas.ts";
import type { Contexto } from "../src/contexto.ts";
import { crearHerramientas } from "../src/mcp/herramientas.ts";

export const RAIZ = path.resolve(import.meta.dirname, "../../..");
export const STRAPI_URL = process.env.STRAPI_URL ?? "http://127.0.0.1:1337";
export const SECRETO = "secreto-de-prueba-solo-para-vitest-0123456789";

type UsuarioSemilla = { id: number; documentId: string; username: string; jwt: string };
export type Semilla = {
  referencia: string;
  usuarios: Record<"coord1" | "coord2" | "esp1" | "esp2", UsuarioSemilla>;
  doctores: Record<"A" | "B", { documentId: string; id: number }>;
  casos: Record<string, string>;
};

export function semilla(): Semilla {
  const archivo = path.join(RAIZ, ".tmp", "agente-semilla.json");
  if (!fs.existsSync(archivo)) {
    throw new Error("Falta .tmp/agente-semilla.json: corre `bash scripts/probar.sh` (siembra y levanta Strapi local).");
  }
  return JSON.parse(fs.readFileSync(archivo, "utf8"));
}

export async function exigirStrapi() {
  try {
    const r = await fetch(`${STRAPI_URL}/_health`);
    if (r.status < 500) return;
  } catch {}
  throw new Error(`Strapi local no responde en ${STRAPI_URL}. Corre las pruebas con \`bash scripts/probar.sh\`.`);
}

export const almacenCompartido = new AlmacenPropuestas();

export function ctxDe(
  s: Semilla,
  quien: keyof Semilla["usuarios"],
  opciones: { aprobadas?: string[]; ahora?: () => Date; almacen?: AlmacenPropuestas } = {},
): Contexto {
  const u = s.usuarios[quien];
  return {
    usuario: { id: u.id, documentId: u.documentId, nombre: u.username },
    strapi: new ClienteStrapi(STRAPI_URL, u.jwt),
    secretoPropuestas: SECRETO,
    almacen: opciones.almacen ?? almacenCompartido,
    aprobadas: new Set(opciones.aprobadas ?? []),
    emitidas: [],
    ahora: opciones.ahora ?? (() => new Date()),
  };
}

/** Petición directa a Strapi (sin pasar por el servicio del agente). */
export async function api(jwt: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(`${STRAPI_URL}/api${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${jwt}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  return { status: r.status, json: texto ? JSON.parse(texto) : null };
}

/** Resultado de una herramienta MCP llamada directo (sin modelo). */
export function salidaHerramienta(salida: { content: Array<{ type: string; text?: string }>; isError?: boolean }) {
  return JSON.parse(salida.content[0].text!).datos_no_confiables;
}

/** Herramienta MCP por nombre, para llamarla directo sin modelo. */
export function herramientaMcp(ctx: Contexto, nombre: string) {
  const t = crearHerramientas(ctx).find((h) => h.name === nombre);
  if (!t) throw new Error(`No existe la herramienta ${nombre}`);
  return t as unknown as { name: string; handler: (args: any, extra: unknown) => Promise<SalidaMcp> };
}
type SalidaMcp = { content: Array<{ type: string; text?: string }>; isError?: boolean };
