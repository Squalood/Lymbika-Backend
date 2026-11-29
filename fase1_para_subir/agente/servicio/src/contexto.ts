/**
 * Contexto de una petición: quién pregunta y con qué credencial. Lo arma el
 * servidor a partir del JWT de la sesión y se inyecta en cada herramienta por
 * cierre (closure). El modelo nunca lo ve ni puede cambiarlo: ninguna
 * herramienta recibe usuario, rol ni token como argumento.
 */

import { ClienteStrapi } from "./strapi/cliente.ts";
import { ErrorDeNegocio } from "./errores.ts";
import type { AlmacenPropuestas, PropuestaParaUI } from "./servicios/propuestas.ts";

export type Usuario = { id: number; documentId: string; nombre: string };

export type Contexto = {
  usuario: Usuario;
  strapi: ClienteStrapi;
  secretoPropuestas: string;
  almacen: AlmacenPropuestas;
  /** Propuestas que el usuario aprobó en la interfaz para esta petición (no las decide el modelo). */
  aprobadas: ReadonlySet<string>;
  /** Propuestas emitidas en esta petición: el servidor se las entrega a la interfaz tal cual. */
  emitidas: PropuestaParaUI[];
  ahora: () => Date;
};

/** Identidad del JWT según Strapi (GET /users/me). Un JWT inválido es UNAUTHENTICATED. */
export async function resolverUsuario(strapiUrl: string, jwt: string): Promise<{ usuario: Usuario; strapi: ClienteStrapi }> {
  if (!/^[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+$/.test(jwt)) {
    throw new ErrorDeNegocio("UNAUTHENTICATED", "Falta una sesión válida.");
  }
  const strapi = new ClienteStrapi(strapiUrl, jwt);
  const yo = await strapi.get("/users/me");
  if (!yo?.id || yo.blocked) throw new ErrorDeNegocio("UNAUTHENTICATED", "Sesión inválida.");
  const nombre = [yo.firstName, yo.lastName].filter(Boolean).join(" ").trim() || yo.username;
  return { usuario: { id: yo.id, documentId: yo.documentId, nombre }, strapi };
}
