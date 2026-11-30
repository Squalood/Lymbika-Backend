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

export type Config = {
  strapiUrl: string;
  secretoPropuestas: string;
  /** 127.0.0.1 en local; 0.0.0.0 en Render (el proxy de Render entra por la red). */
  host: string;
  puerto: number;
  modelo: string;
  maxTurnos: number;
  maxCostoUsd: number;
  dirDatos: string;
  origenesPermitidos: string[];
  /**
   * Clave entre servidores (AGENTE_CLAVE_SERVIDOR). Si existe, toda ruta salvo
   * /salud exige el encabezado X-Agente-Clave con este valor: así solo el
   * servidor del sitio (Amplify) puede llamar al servicio, aunque su URL sea
   * pública. Sin ella (local) no se exige.
   */
  claveServidor?: string | null;
};

export function leerConfig(): Config {
  const strapiUrl = requerida("STRAPI_URL").replace(/\/$/, "");
  const secretoPropuestas = requerida("AGENTE_SECRETO_PROPUESTAS");
  if (secretoPropuestas.length < 32) throw new Error("[config] AGENTE_SECRETO_PROPUESTAS debe tener al menos 32 caracteres.");
  const claveServidor = process.env.AGENTE_CLAVE_SERVIDOR?.trim() || null;
  if (claveServidor && claveServidor.length < 32) throw new Error("[config] AGENTE_CLAVE_SERVIDOR debe tener al menos 32 caracteres.");
  return {
    strapiUrl,
    secretoPropuestas,
    host: process.env.AGENTE_HOST?.trim() || "127.0.0.1",
    // Render inyecta PORT; en local, 8787.
    puerto: Number(process.env.PORT ?? 8787),
    modelo: process.env.AGENTE_MODELO ?? "claude-opus-5-5",
    maxTurnos: Number(process.env.AGENTE_MAX_TURNOS ?? 12),
    maxCostoUsd: Number(process.env.AGENTE_MAX_COSTO_USD ?? 0.5),
    dirDatos: process.env.AGENTE_DIR_DATOS ?? ".datos",
    claveServidor,
    origenesPermitidos: (process.env.AGENTE_ORIGENES ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean),
  };
}
