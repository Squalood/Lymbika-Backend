/**
 * Arma el agente del grupo a partir de las variables de entorno. Sin ellas
 * devuelve null: no hay webhook, ni envíos, ni resumen (apagado por defecto).
 */

import { conversar } from "../agente.ts";
import type { Config } from "../config.ts";
import { leerConfigGrupo, type ConfigGrupo } from "./config.ts";
import { crearLectorArchivo } from "./extraer.ts";
import { ClienteGraph } from "./graph.ts";
import { AgenteGrupo } from "./grupo.ts";
import { StrapiGrupo } from "./strapi-grupo.ts";

export type Grupo = { config: ConfigGrupo; agente: AgenteGrupo; strapi: StrapiGrupo };

export function armarGrupo(servicio: Config, env: NodeJS.ProcessEnv = process.env): Grupo | null {
  const config = leerConfigGrupo(env);
  if (!config) return null;
  const strapi = new StrapiGrupo(servicio.strapiUrl, config.claveStrapi);
  const agente = new AgenteGrupo({
    config,
    servicio,
    graph: new ClienteGraph(config),
    strapi,
    lector: crearLectorArchivo(config.modelo),
    // Sin ANTHROPIC_API_KEY, conversar lanza UNAVAILABLE y el grupo lo dice.
    conversar: async (ctx, mensaje) => (await conversar(ctx, servicio, mensaje)).texto,
  });
  return { config, agente, strapi };
}
