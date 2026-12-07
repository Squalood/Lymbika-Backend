/**
 * Contexto de una petición: quién pregunta y con qué credencial. Lo arma el
 * servidor a partir del JWT de la sesión y se inyecta en cada herramienta por
 * cierre (closure). El modelo nunca lo ve ni puede cambiarlo: ninguna
 * herramienta recibe usuario, rol ni token como argumento.
 */

import { ClienteStrapi } from "./strapi/cliente.ts";
import { ErrorDeNegocio } from "./errores.ts";
import type { AlmacenPropuestas, PropuestaParaUI } from "./servicios/propuestas.ts";
import type { Entrante, Tarjeta } from "./servicios/triage.ts";
import type { Grafica } from "./servicios/graficas.ts";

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
  /** Tarjetas sin aprobación (respuesta para WhatsApp, escalado…) que el servidor entrega a la interfaz. */
  tarjetas?: Tarjeta[];
  /**
   * Gráficas armadas en esta petición con lo que devolvieron las herramientas
   * (graficas.ts). Sin la lista (grupo de WhatsApp: texto plano) no se arman.
   */
  graficas?: Grafica[];
  /** Mensaje de WhatsApp que la persona pegó para atender, ya revisado (triage.ts). */
  entrante?: Entrante;
  /** Horarios verificados en esta petición (id → horario): lo único que se puede ofrecer. */
  /**
   * "grupo": la petición viene del grupo de WhatsApp del equipo (src/grupo/).
   * Solo herramientas de lectura (HERRAMIENTAS_GRUPO) y reglas de privacidad
   * del grupo (lo leen hasta 8 personas). Lo fija el servidor, nunca el modelo.
   */
  canal?: "grupo";
  horarios?: Map<string, { doctor: string; doctorNombre: string; especialidad: string; inicio: string; fin: string; texto: string }>;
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

/**
 * ¿Es del equipo? Misma regla que el dashboard (`verificarAcceso`): entra
 * quien tiene permiso para leer casos. Un cliente de la tienda tiene sesión
 * válida pero Strapi le responde 403, y entonces no se llega al modelo ni a
 * ninguna herramienta. Otros errores (Strapi caído) suben tal cual.
 */
export async function verificarEquipo(strapi: ClienteStrapi): Promise<void> {
  try {
    await strapi.get("/cases", { "pagination[pageSize]": 1, "fields[0]": "caseNumber" });
  } catch (e) {
    if (e instanceof ErrorDeNegocio && e.code === "FORBIDDEN") {
      throw new ErrorDeNegocio("FORBIDDEN", "Tu usuario no tiene acceso al asistente.");
    }
    throw e;
  }
}
