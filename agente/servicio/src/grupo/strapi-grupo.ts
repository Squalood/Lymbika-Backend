/**
 * Rutas del grupo en Strapi (src/api/operacion/controllers/grupo.ts), servidor
 * a servidor con X-Grupo-Clave. Lo único que se pide sin sesión de usuario es
 * quién es un número y una sesión corta (15 min) de esa persona: todo lo demás
 * (leer casos, crear tareas, alta) va con SU JWT y sus permisos.
 */

import type { Fetch } from "./graph.ts";

export type Miembro = { documentId: string; nombre: string; nivel: string };

export class StrapiGrupo {
  constructor(
    private readonly baseUrl: string,
    private readonly clave: string,
    private readonly f: Fetch = fetch,
  ) {}

  private async pedir(metodo: string, ruta: string, cuerpo?: unknown): Promise<{ estado: number; json: any }> {
    const r = await this.f(`${this.baseUrl}/api/operacion/grupo${ruta}`, {
      method: metodo,
      headers: { "X-Grupo-Clave": this.clave, ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json: any = await r.json().catch(() => null);
    if (!r.ok && r.status !== 404) throw new Error(`[grupo] Strapi ${ruta} respondió ${r.status}`);
    return { estado: r.status, json };
  }

  async identificar(whatsapp: string): Promise<Miembro | null> {
    const r = await this.pedir("POST", "/identificar", { whatsapp });
    return r.estado === 404 ? null : (r.json?.data ?? null);
  }

  async sesion(whatsapp: string): Promise<{ jwt: string; usuario: Miembro } | null> {
    const r = await this.pedir("POST", "/sesion", { whatsapp });
    return r.estado === 404 ? null : (r.json?.data ?? null);
  }

  async equipo(): Promise<{ miembros: Array<{ documentId: string; nombre: string; whatsapp: string }>; sinWhatsapp: string[] }> {
    const r = await this.pedir("GET", "/equipo");
    if (r.estado === 404) throw new Error("[grupo] Strapi no tiene GRUPO_WHATSAPP_CLAVE (rutas del grupo apagadas).");
    return { miembros: r.json?.data ?? [], sinWhatsapp: r.json?.meta?.sinWhatsapp ?? [] };
  }

  async resumen(): Promise<{ fecha: string; yaEnviado: boolean; texto: string | null } | null> {
    const r = await this.pedir("GET", "/resumen");
    return r.estado === 404 ? null : (r.json?.data ?? null);
  }

  async resumenEnviado(): Promise<void> {
    await this.pedir("POST", "/resumen/enviado", {});
  }

  /** PM: texto del momento (manana, mediodia, tarde, cierre) y si ya salió hoy. */
  async pm(momento: string): Promise<{ fecha: string; yaEnviado: boolean; texto: string | null } | null> {
    const r = await this.pedir("GET", `/pm/${encodeURIComponent(momento)}`);
    return r.estado === 404 ? null : (r.json?.data ?? null);
  }

  async pmEnviado(momento: string): Promise<void> {
    await this.pedir("POST", "/pm/enviado", { momento });
  }

  /** «1 hecho» de quien escribió (por su WhatsApp); devuelve el acuse para el grupo. */
  /** «hoy: …»: Strapi crea las tareas de quien escribe y devuelve el acuse. null si la ruta no existe. */
  async pmPlan(whatsapp: string, texto: string): Promise<string | null> {
    const x = await this.pedir("POST", "/pm/plan", { whatsapp, texto });
    return x.estado === 404 ? null : (x.json?.data?.texto ?? null);
  }

  /** «ya envié X»: Strapi cierra lo que coincide y devuelve el acuse (null = nada que decir). */
  async pmDetectar(whatsapp: string, texto: string): Promise<string | null> {
    const x = await this.pedir("POST", "/pm/detectar", { whatsapp, texto });
    return x.estado === 404 ? null : (x.json?.data?.texto ?? null);
  }

  async pmRespuesta(whatsapp: string, r: { numeros: number[]; accion: string; nota: string }): Promise<string | null> {
    const x = await this.pedir("POST", "/pm/respuesta", { whatsapp, ...r });
    return x.estado === 404 ? null : (x.json?.data?.texto ?? null);
  }
}
