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
 *
 * Menos correos (dic-2026, pedido de dirección: "muchos avisos no tan fáciles
 * de digerir"): por correo solo sale lo que se lee una vez al día — "Tu día"
 * en la mañana (brief), "Así va el equipo" a las 5 (supervisión), el
 * recordatorio si alguien no ha entrado, lo semanal de dirección y las alertas
 * clínicas. Excepciones, preguntas de seguimiento y reporte del día quedan en
 * el panel (`correo: solo_panel`). Cada correo trae máximo 5 puntos y un botón.
 */

import type { Miembro } from "./equipo";
import { correoApagadoEnServidor, leerAjustes } from "./ajustes";
import { aTexto, type Reporte } from "./rutinas";

const UID = "api::entrega.entrega";

export type TipoEntrega = "brief" | "excepciones" | "reporte_dia" | "pregunta" | "supervision" | "planeacion" | "wbr" | "alerta" | "cierre" | "recordatorio" | "vencidos";

/** Lo que se queda solo en el panel: se ve al entrar, no llena la bandeja de correo. */
export const SOLO_PANEL: readonly TipoEntrega[] = ["excepciones", "pregunta", "reporte_dia"];
const MAX_PUNTOS_CORREO = 5;
const urlAsistente = () => `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/asistente`;

/** Saludo corto según el tipo: el correo se entiende en dos segundos. */
function saludo(tipo: TipoEntrega, nombre: string | null) {
  const n = nombre ? `, ${nombre}` : "";
  if (tipo === "brief") return `Buenos días${n}. Esto es lo que te toca hoy:`;
  if (tipo === "supervision") return `Hola${n}. Así va el equipo hoy:`;
  if (tipo === "recordatorio") return `Hola${n}, hoy todavía no registras avances. Entra dos minutos y empieza por aquí:`;
  if (tipo === "vencidos") return `Hola${n}. Estas tareas ya pasaron su fecha:`;
  return null;
}

function escapar(t: unknown) {
  return String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const urlCaso = (documentId: string) => `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/operations/${documentId}`;

export function aHtml(r: Reporte, tipo?: TipoEntrega, nombre: string | null = null) {
  const hola = tipo ? saludo(tipo, nombre) : null;
  const visibles = hola ? r.items.slice(0, MAX_PUNTOS_CORREO) : r.items;
  const resto = r.items.length - visibles.length;
  if (hola) {
    const puntos = visibles
      .map((i) => `<li style="margin:0 0 10px;line-height:1.4">${escapar(i.texto)}${i.siguientePaso ? `<div style="color:#64748b;font-size:13px">→ ${escapar(i.siguientePaso)}</div>` : ""}</li>`)
      .join("");
    return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px"><p style="font-size:17px;margin:0 0 14px">${escapar(hola)}</p><ul style="padding-left:18px;margin:0 0 16px">${puntos}</ul>${resto > 0 ? `<p style="color:#64748b;margin:0 0 16px">Y ${resto} más en el asistente.</p>` : ""}<a href="${urlAsistente()}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Abrir mi día</a></div>`;
  }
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
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:640px"><h2 style="margin:0 0 8px">${escapar(r.titulo)}</h2>${notas}<ol style="padding-left:18px">${items}</ol><p style="color:#888;font-size:12px">También está en el asistente del dashboard.</p></div>`;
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
  /** El mismo reporte calculado "para correo" (modo-correo.ts: folio y conteos, C10). */
  reporteCorreo: Reporte = reporte,
): Promise<{ creada: boolean; correo: string; documentId?: string }> {
  try {
    if (await yaEntregada(strapi, opKey)) return { creada: false, correo: "duplicada" };
    let correo = "sin_smtp";
    if (SOLO_PANEL.includes(tipo)) correo = "solo_panel";
    else if (!correoActivo(tipo, process.env.OPERACION_CORREO, tipo === "alerta" || (await leerAjustes(strapi)).correoRutinas)) correo = "apagado";
    else if (process.env.SMTP_HOST) {
      if (!m?.email) correo = "sin_correo";
      else {
        try {
          const nombre = m.nombre ? m.nombre.trim().split(/\s+/)[0] : null;
          await strapi.plugin("email").service("email").send({ to: [m.email], subject: reporteCorreo.titulo, text: aTexto(reporteCorreo), html: aHtml(reporteCorreo, tipo, nombre) });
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
