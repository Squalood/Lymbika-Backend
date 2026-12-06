/**
 * Cliente mínimo de la Graph API de WhatsApp (Cloud API + Groups API).
 * `fetch` inyectable para las pruebas: ninguna prueba habla con Meta.
 *
 * Referencia (consultada 06-12-2026, Graph v27.0):
 * - POST /{PNID}/groups {messaging_product, subject, description, join_approval_mode}
 *   → { id }. El enlace de invitación llega por el webhook group_lifecycle_update;
 *   también GET /{GROUP_ID}/invite_link.
 * - Mensajes al grupo: POST /{PNID}/messages con recipient_type "group" y to = GROUP_ID.
 *   Solo texto, media y plantillas: sin botones ni listas (por eso "confirmo N").
 * - Invitación: plantilla de utilidad "group invite link" con el parámetro
 *   {"type":"group_id","group_id":…}, enviada 1:1 a cada persona.
 * - Media: GET /{MEDIA_ID} → { url, mime_type, file_size }; la url caduca en 5 min
 *   y se descarga con el mismo Bearer.
 */

import type { ConfigGrupo } from "./config.ts";

export type Fetch = typeof fetch;

export class ErrorGraph extends Error {
  constructor(
    public readonly estado: number,
    public readonly codigo: number | null,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

/** Fotos: tope de Meta para imagen (5 MB). Documentos: solo se leen PDF hasta 10 MB. */
export const MAX_MEDIA = 10 * 1024 * 1024;

export class ClienteGraph {
  private readonly base: string;
  constructor(
    private readonly c: Pick<ConfigGrupo, "token" | "phoneNumberId" | "versionGraph">,
    private readonly f: Fetch = fetch,
  ) {
    this.base = `https://graph.facebook.com/${c.versionGraph}`;
  }

  private async pedir(metodo: string, ruta: string, cuerpo?: unknown): Promise<any> {
    const r = await this.f(`${this.base}${ruta}`, {
      method: metodo,
      headers: { Authorization: `Bearer ${this.c.token}`, ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json: any = await r.json().catch(() => null);
    if (!r.ok) throw new ErrorGraph(r.status, json?.error?.code ?? null, json?.error?.message ?? `Graph respondió ${r.status}`);
    return json;
  }

  crearGrupo(asunto: string, descripcion: string) {
    return this.pedir("POST", `/${this.c.phoneNumberId}/groups`, {
      messaging_product: "whatsapp",
      subject: asunto.slice(0, 128),
      description: descripcion.slice(0, 2048),
      // Quien tenga el enlace no entra solo: el admin (el número del negocio) aprueba.
      join_approval_mode: "approval_required",
    }) as Promise<{ id: string }>;
  }

  async enlaceInvitacion(grupoId: string): Promise<string | null> {
    const r = await this.pedir("GET", `/${encodeURIComponent(grupoId)}/invite_link`);
    return r?.invite_link ?? null;
  }

  infoGrupo(grupoId: string) {
    return this.pedir("GET", `/${encodeURIComponent(grupoId)}?fields=subject,total_participant_count,participants`);
  }

  async enviarTextoAlGrupo(grupoId: string, texto: string): Promise<string | null> {
    const r = await this.pedir("POST", `/${this.c.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "group",
      to: grupoId,
      type: "text",
      text: { body: texto.slice(0, 4096), preview_url: false },
    });
    return r?.messages?.[0]?.id ?? null;
  }

  enviarInvitacion(telefono: string, plantilla: string, idioma: string, grupoId: string) {
    return this.pedir("POST", `/${this.c.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: telefono,
      type: "template",
      template: {
        name: plantilla,
        language: { code: idioma },
        components: [{ type: "body", parameters: [{ type: "group_id", group_id: grupoId }] }],
      },
    });
  }

  /** Descarga a memoria (nunca a disco). null si pasa del tope. */
  async descargarMedia(mediaId: string): Promise<{ bytes: Buffer; mime: string } | null> {
    const info = await this.pedir("GET", `/${encodeURIComponent(mediaId)}`);
    if (!info?.url || (info.file_size && info.file_size > MAX_MEDIA)) return null;
    const r = await this.f(info.url, { headers: { Authorization: `Bearer ${this.c.token}` }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new ErrorGraph(r.status, null, "No se pudo descargar el archivo.");
    const bytes = Buffer.from(await r.arrayBuffer());
    if (bytes.length > MAX_MEDIA) return null;
    return { bytes, mime: String(info.mime_type ?? r.headers.get("content-type") ?? "").split(";")[0].trim() };
  }
}
