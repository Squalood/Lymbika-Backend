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
}
