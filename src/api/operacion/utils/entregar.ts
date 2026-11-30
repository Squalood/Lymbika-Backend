/**
 * Entrega de rutinas y alertas (encargo LOS, punto 13): cada entrega queda en
 * `entrega` (visible en el dashboard) y, si hay SMTP y la persona tiene
 * correo, sale por correo. Una sola vez por opKey `<rutina>:<persona>:<día>`,
 * aunque el reloj corra varias veces o el servidor se reinicie.
 *
 * Nunca lanza: un correo fallido queda como `correo: fallido` y el resto sigue.
 *
 * Correo de las rutinas: se apaga con OPERACION_CORREO=false (servidor) o desde
 * /dashboard/configuracion (ajustes). Apagado, las rutinas (brief, seguimiento,
 * supervisión…) se generan y quedan en el panel "Hoy", pero no salen por correo
 * (`correo: apagado`). Las alertas de urgencia clínica sí salen: no son rutinas
 * y no se silencian.
 * Contenido con folios, sin nombres de pacientes ni datos clínicos (regla 12).
 */

import type { Miembro } from "./equipo";
import { correoApagadoEnServidor, leerAjustes } from "./ajustes";
import { aTexto, type Reporte } from "./rutinas";

const UID = "api::entrega.entrega";

export type TipoEntrega = "brief" | "excepciones" | "reporte_dia" | "pregunta" | "supervision" | "planeacion" | "wbr" | "alerta" | "cierre";

function escapar(t: unknown) {
  return String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const urlCaso = (documentId: string) => `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/operations/${documentId}`;

export function aHtml(r: Reporte) {
  const items = r.items
    .map((i) => {
      const texto = i.caso ? `<a href="${urlCaso(i.caso)}">${escapar(i.texto)}</a>` : escapar(i.texto);
      const extra = [
        i.siguientePaso ? `<div style="color:#555">Siguiente paso: ${escapar(i.siguientePaso)}</div>` : "",
        i.pregunta ? `<div style="color:#555">Pregunta sugerida: ${escapar(i.pregunta)}</div>` : "",
      ].join("");
      return `<li style="margin-bottom:6px">${texto}${extra}</li>`;
    })
    .join("");
  const notas = (r.notas ?? []).map((n) => `<p>${escapar(n)}</p>`).join("");
  const datos = r.datos ? `<pre style="font-size:12px;background:#f5f5f5;padding:8px">${escapar(JSON.stringify(r.datos, null, 2))}</pre>` : "";
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:640px"><h2 style="margin:0 0 8px">${escapar(r.titulo)}</h2>${notas}<ol style="padding-left:18px">${items}</ol>${datos}<p style="color:#888;font-size:12px">También está en el asistente del dashboard.</p></div>`;
}

/** ¿Se manda por correo esta entrega? Pura, para probarla sin SMTP. */
export function correoActivo(tipo: TipoEntrega, servidor = process.env.OPERACION_CORREO, ajuste = true): boolean {
  if (tipo === "alerta") return true;
  return !correoApagadoEnServidor(servidor) && ajuste;
}

export async function yaEntregada(strapi: any, opKey: string) {
  return (await strapi.db.query(UID).count({ where: { opKey } })) > 0;
}

export async function entregar(
  strapi: any,
  m: Miembro | null,
  tipo: TipoEntrega,
  fecha: string,
  reporte: Reporte,
  opKey: string,
): Promise<{ creada: boolean; correo: string; documentId?: string }> {
  try {
    if (await yaEntregada(strapi, opKey)) return { creada: false, correo: "duplicada" };
    let correo = "sin_smtp";
    if (!correoActivo(tipo, process.env.OPERACION_CORREO, tipo === "alerta" || (await leerAjustes(strapi)).correoRutinas)) correo = "apagado";
    else if (process.env.SMTP_HOST) {
      if (!m?.email) correo = "sin_correo";
      else {
        try {
          await strapi.plugin("email").service("email").send({ to: [m.email], subject: reporte.titulo, text: aTexto(reporte), html: aHtml(reporte) });
          correo = "enviado";
        } catch (error: any) {
          correo = "fallido";
          strapi.log.error(`[operacion] correo de ${tipo} no enviado: ${error.message}`);
        }
      }
    }
    const creada = await strapi.documents(UID).create({
      data: {
        tipo,
        destinatario: m?.id ?? null,
        fecha,
        titulo: reporte.titulo.slice(0, 200),
        contenido: reporte as any,
        texto: aTexto(reporte),
        correo,
        opKey,
      } as any,
    });
    return { creada: true, correo, documentId: creada.documentId };
  } catch (error: any) {
    // Carrera entre dos ticks: el índice único deja pasar a uno.
    if (await yaEntregada(strapi, opKey).catch(() => false)) return { creada: false, correo: "duplicada" };
    strapi.log.error(`[operacion] entrega ${opKey}: ${error.message}`);
    return { creada: false, correo: "error" };
  }
}
