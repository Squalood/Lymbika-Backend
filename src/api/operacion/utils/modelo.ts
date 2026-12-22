/**
 * Una llamada al modelo que devuelve JSON con esquema (structured outputs),
 * para el planeador. Nunca decide nada por sí sola: quien llama valida el JSON
 * contra los datos (objetivos, horas, sin datos de pacientes) antes de usarlo.
 *
 * - Modelo: PLANEADOR_MODELO (por defecto claude-opus-5-5) con esfuerzo
 *   PLANEADOR_ESFUERZO (por defecto "medium").
 * - Clave: PLANEADOR_ANTHROPIC_API_KEY o ANTHROPIC_API_KEY. Sin clave, falla
 *   y quien llama sigue sin plan (el correo sale como hoy).
 * - Tiempo: PLANEADOR_TIMEOUT_MS (por defecto 60 s) y un reintento.
 * - Respaldo del lado del servidor ante un rechazo de seguridad
 *   (`fallbacks: "default"`, beta server-side-fallback-2026-07-01).
 */

import Anthropic from "@anthropic-ai/sdk";

export class ModeloNoDisponible extends Error {}

export type UsoModelo = { modelo: string; entrada: number; salida: number; cacheLeida: number; cacheEscrita: number; ms: number };

let cliente: Anthropic | null = null;
let claveCliente = "";

function clienteAnthropic() {
  const apiKey = process.env.PLANEADOR_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new ModeloNoDisponible("Falta PLANEADOR_ANTHROPIC_API_KEY o ANTHROPIC_API_KEY.");
  if (!cliente || claveCliente !== apiKey) {
    cliente = new Anthropic({ apiKey, timeout: timeoutMs(), maxRetries: 1 });
    claveCliente = apiKey;
  }
  return cliente;
}

export const modeloPlaneador = () => process.env.PLANEADOR_MODELO?.trim() || "claude-opus-5-5";
const esfuerzo = () => {
  const e = process.env.PLANEADOR_ESFUERZO?.trim();
  return (["low", "medium", "high", "xhigh", "max"].includes(e ?? "") ? e : "medium") as "low" | "medium" | "high" | "xhigh" | "max";
};
export const timeoutMs = () => Math.max(5_000, Number(process.env.PLANEADOR_TIMEOUT_MS) || 60_000);

/** Precio por millón de tokens (USD) para estimar el costo que se guarda en cada plan. */
const PRECIOS: Record<string, { entrada: number; salida: number; cacheLeida: number }> = {
  "claude-opus-5-5": { entrada: 4, salida: 20, cacheLeida: 0.2 },
  "claude-sonnet-5-5": { entrada: 2, salida: 10, cacheLeida: 0.1 },
  "claude-haiku-5-5": { entrada: 0.1, salida: 0.5, cacheLeida: 0.01 },
};
export function costoEstimadoUsd(u: UsoModelo): number | null {
  const p = PRECIOS[u.modelo];
  if (!p) return null;
  // La escritura de caché cuesta 1.25× la entrada.
  return Math.round(((u.entrada * p.entrada + u.cacheEscrita * p.entrada * 1.25 + u.cacheLeida * p.cacheLeida + u.salida * p.salida) / 1e6) * 10_000) / 10_000;
}

/**
 * Pide JSON con el esquema dado. `sistema` es igual para todas las personas
 * (se cachea); `usuario` lleva lo de cada quien. Lanza si no hay clave, si
 * tarda, si el modelo rechaza o si no devuelve JSON.
 */
/** Archivo que acompaña la petición (foto o PDF), en memoria: nunca se guarda. */
export type Adjunto = { mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf"; base64: string };

function contenidoUsuario(usuario: string, adjuntos: Adjunto[]) {
  if (!adjuntos.length) return usuario;
  return [
    ...adjuntos.map((a) =>
      a.mime === "application/pdf"
        ? ({ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: a.base64 } })
        : ({ type: "image" as const, source: { type: "base64" as const, media_type: a.mime, data: a.base64 } }),
    ),
    { type: "text" as const, text: usuario },
  ];
}

/**
 * Para lo que el médico espera con la pantalla abierta (consulta, dictado): `interactivo` usa
 * esfuerzo bajo (CONSULTA_ESFUERZO, por omisión "low"), un tope de CONSULTA_TIMEOUT_MS (35 s)
 * sin reintento, y con CONSULTA_RAPIDO=1 el modo rápido (cuesta el doble). 22-dic-2026, Dr. Parra:
 * «tarda más en pensar que lo que yo escribo la nota»: con "medium" y un reintento podía pasar
 * de 90 s y la pantalla se rendía sin llenar nada.
 */
export type OpcionesPedido = { interactivo?: boolean };
const NIVELES = ["low", "medium", "high", "xhigh", "max"];
const esfuerzoConsulta = () => {
  const e = process.env.CONSULTA_ESFUERZO?.trim();
  return (NIVELES.includes(e ?? "") ? e : "low") as "low" | "medium" | "high" | "xhigh" | "max";
};
const timeoutConsulta = () => Math.max(5_000, Number(process.env.CONSULTA_TIMEOUT_MS) || 35_000);

export async function pedirJson(sistema: string, usuario: string, esquema: Record<string, unknown>, adjuntos: Adjunto[] = [], op: OpcionesPedido = {}): Promise<{ datos: unknown; uso: UsoModelo }> {
  const client = clienteAnthropic();
  const modelo = modeloPlaneador();
  const inicio = Date.now();
  const r = await client.beta.messages.create(
    {
      model: modelo,
      max_tokens: 16_000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: sistema, cache_control: { type: "ephemeral" } }],
      output_config: { effort: op.interactivo ? esfuerzoConsulta() : esfuerzo(), format: { type: "json_schema", schema: esquema } },
      messages: [{ role: "user", content: contenidoUsuario(usuario, adjuntos) }],
      ...(op.interactivo && process.env.CONSULTA_RAPIDO === "1" ? { speed: "fast" as const } : {}),
    },
    op.interactivo ? { timeout: timeoutConsulta(), maxRetries: 0 } : undefined,
  );
  const uso: UsoModelo = {
    modelo,
    entrada: r.usage.input_tokens,
    salida: r.usage.output_tokens,
    cacheLeida: r.usage.cache_read_input_tokens ?? 0,
    cacheEscrita: r.usage.cache_creation_input_tokens ?? 0,
    ms: Date.now() - inicio,
  };
  if (r.stop_reason === "refusal") throw new ModeloNoDisponible("El modelo no respondió el plan (rechazo).");
  if (r.stop_reason === "max_tokens") throw new ModeloNoDisponible("El plan quedó cortado.");
  const texto = r.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
  try {
    return { datos: JSON.parse(texto), uso };
  } catch {
    throw new ModeloNoDisponible("El modelo no devolvió JSON.");
  }
}

/** Sin modelo, para pruebas (solo fuera de producción): plan de prueba, falla o demora. */
export type Simulacion = "ok" | "falla" | "lento";

/**
 * `pedirJson` o, fuera de producción y con `simular`, su simulación: "ok"
 * devuelve `simulado()`, "falla" lanza y "lento" espera y lanza como un
 * timeout. Así las pruebas cubren el camino de falla sin llamar al modelo.
 */
export async function pedirJsonOSimular(
  simular: Simulacion | null | undefined,
  simulado: () => unknown,
  sistema: string,
  usuario: string,
  esquema: Record<string, unknown>,
  adjuntos: Adjunto[] = [],
  op: OpcionesPedido = {},
): Promise<{ datos: unknown; uso: UsoModelo | null }> {
  const s = process.env.NODE_ENV === "production" ? null : (simular ?? null);
  if (s === "falla") throw new ModeloNoDisponible("Falla simulada del modelo.");
  if (s === "lento") {
    await new Promise((r) => setTimeout(r, Math.min(timeoutMs(), 6_000)));
    throw new ModeloNoDisponible("El modelo tardó demasiado (simulado).");
  }
  if (s === "ok") return { datos: simulado(), uso: null };
  return pedirJson(sistema, usuario, esquema, adjuntos, op);
}
