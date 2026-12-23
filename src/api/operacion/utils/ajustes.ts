/**
 * Ajustes de la operación (single type `ajuste-operacion`): si las rutinas
 * mandan correo, cuándo corrió cada una por última vez y las funciones y
 * horarios de cada integrante (documento de rutinas individuales, ver
 * funciones.ts). Los cambia dirección desde /dashboard/configuracion; no se
 * duplican en otro lado.
 *
 * OPERACION_CORREO=false (variable del servidor) apaga el correo de las
 * rutinas aunque aquí esté encendido: es el interruptor de emergencia.
 */

import { leerGuardadas, type Guardadas } from "./funciones";

const UID = "api::operacion.ajuste-operacion";

export type Ajustes = { correoRutinas: boolean; ultimasCorridas: Record<string, string>; rutinas?: unknown; proyectos?: unknown; puntos?: unknown; acuerdos?: unknown };

export const correoApagadoEnServidor = (valor = process.env.OPERACION_CORREO) => (valor ?? "true").trim().toLowerCase() === "false";

export async function leerAjustes(strapi: any): Promise<Ajustes> {
  try {
    const a = await strapi.documents(UID).findFirst();
    return { correoRutinas: a?.correoRutinas !== false, ultimasCorridas: (a?.ultimasCorridas as Record<string, string>) ?? {}, rutinas: a?.rutinas ?? null, proyectos: a?.proyectos ?? null, puntos: a?.puntos ?? null, acuerdos: a?.acuerdos ?? null };
  } catch (error: any) {
    strapi.log.error(`[operacion] no se pudieron leer los ajustes: ${error.message}`);
    return { correoRutinas: true, ultimasCorridas: {} };
  }
}

export async function guardarAjustes(strapi: any, cambios: Partial<Ajustes>) {
  const a = await strapi.documents(UID).findFirst();
  if (a) await strapi.documents(UID).update({ documentId: a.documentId, data: cambios as any });
  else await strapi.documents(UID).create({ data: { correoRutinas: true, ultimasCorridas: {}, ...cambios } as any });
}

/** Marca cuándo corrió cada rutina (una escritura por tick). Nunca lanza. */
export async function marcarCorridas(strapi: any, rutinas: string[], ahora: Date) {
  try {
    const { ultimasCorridas } = await leerAjustes(strapi);
    for (const r of rutinas) ultimasCorridas[r] = ahora.toISOString();
    await guardarAjustes(strapi, { ultimasCorridas });
  } catch (error: any) {
    strapi.log.error(`[operacion] no se registró la corrida de ${rutinas.join(", ")}: ${error.message}`);
  }
}

/** Funciones y horarios guardados (null si no se ha cargado el documento). Nunca lanza. */
export async function leerFunciones(strapi: any): Promise<Guardadas | null> {
  return leerGuardadas((await leerAjustes(strapi)).rutinas);
}
