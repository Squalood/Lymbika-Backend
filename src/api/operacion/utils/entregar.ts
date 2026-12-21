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
import { recibeCorreoManana, type MetaSemana } from "./manana";

const UID = "api::entrega.entrega";

export type TipoEntrega = "manana" | "brief" | "excepciones" | "reporte_dia" | "pregunta" | "supervision" | "planeacion" | "wbr" | "alerta" | "cierre" | "recordatorio" | "vencidos" | "mejoras" | "plan" | "reparto" | "propuestas" | "resumen_dia" | "vigia" | "tablero" | "semana";

/** Lo que se queda solo en el panel: se ve al entrar, no llena la bandeja de correo. */
// Las propuestas del viernes van dentro del WBR de dirección.
export const SOLO_PANEL: readonly TipoEntrega[] = ["excepciones", "pregunta", "reporte_dia", "plan", "propuestas", "vigia"];
const MAX_PUNTOS_CORREO = 5;
const urlAsistente = () => `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/asistente`;
/** «Empezar»: abre Lymbika IA y el asistente arranca el día solo (el front quita el parámetro para no repetirlo). */
const urlEmpezar = () => `${urlAsistente()}?ia=1&empezar=1`;

/** Saludo corto según el tipo: el correo se entiende en dos segundos. */
function saludo(tipo: TipoEntrega, nombre: string | null) {
  const n = nombre ? `, ${nombre}` : "";
  if (tipo === "brief") return `Buenos días${n}. Esto es lo que te toca hoy:`;
  if (tipo === "supervision") return `Hola${n}. Así va el equipo hoy:`;
  if (tipo === "recordatorio") return `Hola${n}, hoy todavía no registras avances. Entra dos minutos y empieza por aquí:`;
  if (tipo === "vencidos") return `Hola${n}. Estas tareas ya pasaron su fecha:`;
  if (tipo === "resumen_dia") return `Buenas noches${n}. Así fue el día en Lymbika:`;
  if (tipo === "plan") return `Buenos días${n}. Tu plan de hoy para construir empresa:`;
  if (tipo === "reparto") return `Hola${n}. Esta es la propuesta de reparto de la semana; apruébala, edítala o recházala en Configuración → Semana:`;
  if (tipo === "mejoras") return `Hola${n}. Esto le enseñó o le pidió el equipo al asistente esta semana; los 3 cambios que más ayudarían:`;
  return null;
}

function escapar(t: unknown) {
  return String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const urlCaso = (documentId: string) => `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/operations/${documentId}`;

/**
 * Correo de las 8:00: sus 5 tareas (folio y botón cada una), cómo le fue ayer
 * y la meta de la semana con una barra. Tablas y estilos en línea: es lo que
 * respetan Gmail y Outlook.
 */
export function htmlManana(r: Reporte, nombre: string | null = null) {
  const n = nombre ? `, ${escapar(nombre)}` : "";
  const boton = (href: string, texto: string) =>
    `<a href="${href}" style="display:inline-block;background:#eff6ff;color:#1d4ed8;text-decoration:none;font-weight:bold;font-size:13px;padding:6px 14px;border-radius:999px;border:1px solid #bfdbfe">${texto}</a>`;
  const filas = r.items
    .slice(0, MAX_PUNTOS_CORREO)
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e2e8f0;font-size:15px;line-height:1.4">${escapar(i.texto)}</td><td style="padding:8px 0 8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;white-space:nowrap">${boton(i.caso ? urlCaso(i.caso) : urlAsistente(), "Abrir")}</td></tr>`,
    )
    .join("");
  const notas = r.notas ?? [];
  const ayer = notas.find((x) => x.startsWith("Ayer")) ?? "";
  const sinTareas = notas.find((x) => x.startsWith("Hoy no tienes")) ?? "";
  const lider = (r.datos?.lider as string[] | undefined) ?? [];
  const plan = r.datos?.plan as { linea: string; tareas: Array<{ titulo: string; criterio: string }> } | undefined;
  const metas = ((r.datos?.metas as MetaSemana[] | undefined) ?? [])
    .map((x) => {
      const pct = Math.min(100, Math.round((x.llevas / Math.max(1, x.meta)) * 100));
      return `<tr><td style="padding:6px 0;font-size:14px">${escapar(x.nombre)}</td><td style="padding:6px 0 6px 12px;font-size:14px;text-align:right;white-space:nowrap"><b>${x.llevas}</b> de ${x.meta}</td></tr><tr><td colspan="2" style="padding:0 0 8px"><div style="background:#e2e8f0;border-radius:999px;height:8px"><div style="background:#2563eb;border-radius:999px;height:8px;width:${pct}%"></div></div><div style="color:#64748b;font-size:12px;margin-top:3px">La semana pasada: ${x.semanaPasada}</div></td></tr>`;
    })
    .join("");
  return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
<p style="font-size:17px;margin:0 0 14px">Buenos días${n}.</p>
${lider.length ? `<div style="background:#f4f8ff;border:1px solid #dce6fa;border-radius:14px;padding:12px 14px;margin:0 0 18px">${lider.map((x) => `<p style="margin:0 0 4px;line-height:1.4;font-weight:bold;color:#0b1f4d">${escapar(x)}</p>`).join("")}</div>` : ""}
<p style="margin:0 0 18px"><a href="${urlEmpezar()}" style="display:inline-block;background:#2f6bff;color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:12px 26px;border-radius:999px">Empezar</a></p>
<p style="font-size:13px;font-weight:bold;color:#475569;text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px">Tus tareas de hoy</p>
${filas ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 18px">${filas}</table>` : `<p style="margin:0 0 18px">${escapar(sinTareas || "Hoy no tienes tareas abiertas.")}</p>`}
<p style="font-size:13px;font-weight:bold;color:#475569;text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px">Ayer</p>
<p style="margin:0 0 18px;line-height:1.4">${escapar(ayer)}</p>
${plan ? `<p style="font-size:13px;font-weight:bold;color:#475569;text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px">Construir empresa</p><p style="margin:0 0 8px;line-height:1.4">${escapar(plan.linea)}</p>${plan.tareas.length ? `<ul style="padding-left:18px;margin:0 0 18px">${plan.tareas.map((t) => `<li style="margin:0 0 8px;line-height:1.4">${escapar(t.titulo)}<div style="color:#64748b;font-size:13px">Terminado cuando: ${escapar(t.criterio)}</div></li>`).join("")}</ul>` : `<div style="margin:0 0 18px"></div>`}` : ""}
${metas ? `<p style="font-size:13px;font-weight:bold;color:#475569;text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px">Tu meta de la semana</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 18px">${metas}</table>` : ""}
<a href="${urlEmpezar()}" style="display:inline-block;background:#2f6bff;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Empezar</a>
</div>`;
}

/**
 * La semana de dirección (domingo.ts): la frase, las 3 prioridades con su
 * porqué, cómo cerró la semana y lo que viene, y «Planear mi semana».
 */
export function htmlSemana(r: Reporte, nombre: string | null = null) {
  const n = nombre ? `, ${escapar(nombre)}` : "";
  const titulo = (t: string) => `<p style="font-size:13px;font-weight:bold;color:#475569;text-transform:uppercase;letter-spacing:.04em;margin:0 0 4px">${t}</p>`;
  const lista = (xs: string[]) => (xs.length ? `<ul style="padding-left:18px;margin:0 0 18px">${xs.map((x) => `<li style="margin:0 0 6px;line-height:1.4">${escapar(x)}</li>`).join("")}</ul>` : "");
  const prioridades = r.items
    .map((i, k) => `<tr><td style="vertical-align:top;padding:8px 10px 8px 0;font-weight:bold;color:#2f6bff;font-size:18px">${k + 1}</td><td style="padding:8px 0;border-bottom:1px solid #e2e8f0;line-height:1.4">${escapar(i.texto)}${i.siguientePaso ? `<div style="color:#64748b;font-size:13px">Por qué: ${escapar(i.siguientePaso)}</div>` : ""}</td></tr>`)
    .join("");
  return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
<p style="font-size:17px;margin:0 0 10px">Buenas tardes${n}. Tu semana:</p>
<p style="background:#f4f8ff;border:1px solid #dce6fa;border-radius:14px;padding:12px 14px;margin:0 0 18px;line-height:1.45;font-weight:bold;color:#0b1f4d">${escapar((r.datos?.frase as string) ?? r.notas?.[0] ?? "")}</p>
${titulo("Lo que te recomiendo esta semana")}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 18px">${prioridades}</table>
${titulo("Cómo cerró la semana")}${lista((r.datos?.cierre as string[]) ?? [])}
${titulo("Lo que viene")}${lista((r.datos?.viene as string[]) ?? [])}
<a href="${urlAsistente()}?ia=1&empezar=semana" style="display:inline-block;background:#2f6bff;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Planear mi semana</a>
</div>`;
}

export function aHtml(r: Reporte, tipo?: TipoEntrega, nombre: string | null = null) {
  if (tipo === "manana") return htmlManana(r, nombre);
  if (tipo === "semana") return htmlSemana(r, nombre);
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
    // El plan va dentro del correo de las 7:30; dirección general no lo recibe, así que su plan sale solo.
    if (SOLO_PANEL.includes(tipo) && !(tipo === "plan" && m?.nivel === "direccion")) correo = "solo_panel";
    else if (!correoActivo(tipo, process.env.OPERACION_CORREO, tipo === "alerta" || (await leerAjustes(strapi)).correoRutinas)) correo = "apagado";
    // Quien recibe el correo de las 7:30 ve su brief en el panel: un correo en la mañana, no dos.
    else if (tipo === "brief" && m && recibeCorreoManana(m)) correo = "solo_panel";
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
