/**
 * Cliente HTTP de Strapi con el JWT del usuario que pregunta.
 *
 * El agente nunca usa un token de servicio ni uno de administrador: cada
 * llamada lleva el JWT de la sesión, así que Strapi aplica sus permisos por rol
 * y el filtro del especialista (controllers/case.ts) sin reescribirlos aquí.
 */

import { ErrorDeNegocio } from "../errores.ts";

type Consulta = Record<string, string | number | boolean | undefined>;

export class ClienteStrapi {
  constructor(
    private readonly baseUrl: string,
    private readonly jwt: string,
    private readonly tiempoMaxMs = 15_000,
  ) {}

  get(ruta: string, consulta?: Consulta) {
    return this.pedir("GET", ruta, consulta);
  }
  /**
   * Lectura sin sesión, igual que la hace lymbika.com: solo para el catálogo
   * público (servicios médicos, precios publicados, doctores, hospitales,
   * clínicas, productos). Con el JWT, Strapi aplicaría los permisos del rol del
   * equipo, que no incluyen esas colecciones.
   */
  publico(ruta: string, consulta?: Consulta) {
    return this.pedir("GET", ruta, consulta, undefined, false);
  }
  post(ruta: string, cuerpo: unknown) {
    return this.pedir("POST", ruta, undefined, cuerpo);
  }
  put(ruta: string, cuerpo: unknown) {
    return this.pedir("PUT", ruta, undefined, cuerpo);
  }

  private async pedir(metodo: string, ruta: string, consulta?: Consulta, cuerpo?: unknown, conSesion = true) {
    const url = new URL(`${this.baseUrl}/api${ruta}`);
    for (const [k, v] of Object.entries(consulta ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));

    let respuesta: Response;
    try {
      respuesta = await fetch(url, {
        method: metodo,
        headers: {
          ...(conSesion ? { Authorization: `Bearer ${this.jwt}` } : {}),
          ...(cuerpo !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
        signal: AbortSignal.timeout(this.tiempoMaxMs),
      });
    } catch {
      // En una escritura no se sabe si Strapi alcanzó a guardar: no se afirma
      // éxito ni fracaso; quien llama reintenta con la misma opKey.
      throw new ErrorDeNegocio(
        metodo === "GET" ? "UNAVAILABLE" : "UNKNOWN_EFFECT",
        metodo === "GET" ? "Strapi no respondió." : "Strapi no respondió; el resultado de la escritura es desconocido.",
      );
    }

    const texto = await respuesta.text();
    let json: any = null;
    try {
      json = texto ? JSON.parse(texto) : null;
    } catch {
      json = null;
    }
    if (respuesta.ok) return json;

    const mensaje = json?.error?.message ?? `Strapi respondió ${respuesta.status}.`;
    switch (respuesta.status) {
      case 400:
        throw new ErrorDeNegocio("VALIDATION", mensaje);
      case 401:
        throw new ErrorDeNegocio("UNAUTHENTICATED", "Sesión inválida o vencida.");
      case 403:
        // El mensaje de Strapi dice por qué ("Solo control…", "Tarea confidencial"…);
        // el genérico "Forbidden" del router de permisos se traduce.
        throw new ErrorDeNegocio(
          "FORBIDDEN",
          json?.error?.message && json.error.message !== "Forbidden" ? json.error.message : "Tu rol no tiene permiso para esta acción.",
        );
      case 404:
        throw new ErrorDeNegocio("NOT_FOUND", "No encontrado.");
      case 409:
        throw new ErrorDeNegocio("CONFLICT", mensaje);
      default:
        throw new ErrorDeNegocio(metodo === "GET" ? "UNAVAILABLE" : "UNKNOWN_EFFECT", mensaje);
    }
  }
}
