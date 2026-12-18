/**
 * Configuración del servicio. Todo por variables de entorno; las obligatorias
 * revientan el arranque si faltan (mismo criterio que config/database.ts de
 * Strapi: nada de valores por defecto que apunten a algo inesperado).
 */

function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`[config] Falta la variable de entorno ${nombre}.`);
  return valor;
}

export const ESFUERZOS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Esfuerzo = (typeof ESFUERZOS)[number];

/**
 * Número de una variable de entorno. Vacía, ausente o inválida → valor por
 * defecto. Antes `Number(process.env.X ?? 12)` convertía una variable vacía en
 * 0 (cero turnos): en un panel como el de Render basta con dejar el campo en
 * blanco para que pase.
 */
function numero(nombre: string, porDefecto: number): number {
  const valor = process.env[nombre]?.trim();
  if (!valor) return porDefecto;
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
}

export type Config = {
  strapiUrl: string;
  secretoPropuestas: string;
  /** 127.0.0.1 en local; 0.0.0.0 en Render (el proxy de Render entra por la red). */
  host: string;
  puerto: number;
  modelo: string;
  maxTurnos: number;
  maxCostoUsd: number;
  /** Cuánto razona el modelo antes de responder (pensamiento adaptativo). */
  esfuerzo: Esfuerzo;
  dirDatos: string;
  origenesPermitidos: string[];
  /**
   * Clave entre servidores (AGENTE_CLAVE_SERVIDOR). Si existe, toda ruta salvo
   * /salud exige el encabezado X-Agente-Clave con este valor: así solo el
   * servidor del sitio (Amplify) puede llamar al servicio, aunque su URL sea
   * pública. En producción es obligatoria: sin ella el servicio rechaza todo
   * (C3). Solo en local se puede trabajar sin ella.
   */
  claveServidor?: string | null;
  /**
   * ¿Despliegue alcanzable desde fuera? NODE_ENV=production, Render (que
   * define RENDER) o escuchar fuera de loopback. Si no se indica, se deduce de
   * `host`: solo 127.x / ::1 / localhost cuentan como local.
   */
  produccion?: boolean;
};

/** 127.x, ::1 y localhost: nadie de fuera de la máquina puede conectarse. */
export function esLoopback(host: string) {
  const h = host.trim().toLowerCase();
  return h === "localhost" || h === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/**
 * Producción para efectos de la clave entre servidores. Ante la duda cuenta
 * como producción: basta una señal (NODE_ENV, RENDER o un host que no sea
 * loopback) para exigir la clave.
 */
export function esProduccion(host: string, env: NodeJS.ProcessEnv = process.env) {
  return env.NODE_ENV?.trim() === "production" || Boolean(env.RENDER?.trim()) || !esLoopback(host);
}

export function leerConfig(): Config {
  const strapiUrl = requerida("STRAPI_URL").replace(/\/$/, "");
  const secretoPropuestas = requerida("AGENTE_SECRETO_PROPUESTAS");
  if (secretoPropuestas.length < 32) throw new Error("[config] AGENTE_SECRETO_PROPUESTAS debe tener al menos 32 caracteres.");
  const claveServidor = process.env.AGENTE_CLAVE_SERVIDOR?.trim() || null;
  if (claveServidor && claveServidor.length < 32) throw new Error("[config] AGENTE_CLAVE_SERVIDOR debe tener al menos 32 caracteres.");
  const host = process.env.AGENTE_HOST?.trim() || "127.0.0.1";
  return {
    strapiUrl,
    secretoPropuestas,
    host,
    produccion: esProduccion(host),
    // Render inyecta PORT; en local, 8787.
    puerto: Number(process.env.PORT ?? 8787),
    // `||` y no `??`: una variable vacía también cae al modelo por defecto.
    modelo: process.env.AGENTE_MODELO?.trim() || "claude-opus-5-5",
    // Cruzar fuentes (caso, bitácora, catálogo, Excel) lleva más pasos que una consulta suelta.
    maxTurnos: numero("AGENTE_MAX_TURNOS", 20),
    maxCostoUsd: numero("AGENTE_MAX_COSTO_USD", 1),
    esfuerzo: (ESFUERZOS as readonly string[]).includes(process.env.AGENTE_ESFUERZO?.trim() ?? "")
      ? (process.env.AGENTE_ESFUERZO!.trim() as Esfuerzo)
      : // «medium» (dic-2026): con "high" las respuestas de dirección tardaban mucho; el panorama
        // ya llega armado en una sola lectura, así que razonar en medio alcanza. AGENTE_ESFUERZO lo sube.
        "medium",
    dirDatos: process.env.AGENTE_DIR_DATOS?.trim() || ".datos",
    claveServidor,
    origenesPermitidos: (process.env.AGENTE_ORIGENES ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean),
  };
}
