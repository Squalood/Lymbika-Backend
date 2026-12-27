/**
 * Avisos por correo de las citas en línea: al equipo (cuando el paciente aparta o cancela) y al
 * médico (además, cuando la cancela el equipo).
 *
 * Se activan con SMTP_HOST. Equipo: CITA_NOTIFY_EMAILS (si no existe, CASE_NOTIFY_EMAILS), separados
 * por coma. Médico: el correo del usuario ligado a su ficha (`user.doctor`); sin usuario no recibe.
 * Llevan lo mínimo (folio, médico, cuándo, nombre del paciente): el teléfono y el motivo solo se ven
 * en el dashboard, con sesión. Nunca lanzan: si el correo falla, la cita ya quedó guardada.
 */

export type CitaParaAviso = {
  folio: string;
  doctor: string;
  /** documentId de la ficha, para encontrar el correo del médico. */
  doctorId: string | null;
  cuando: string;
  nombre: string;
  evento: "apartada" | "cancelada" | "cancelada_equipo";
  /** Usuario que canceló: si fue el propio médico, no se le avisa. */
  porUsuario?: number;
};

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const TITULO = {
  apartada: "Cita apartada, por confirmar",
  cancelada: "Cita cancelada por el paciente",
  cancelada_equipo: "Cita cancelada por el equipo de Lymbika",
} as const;

const TEXTO = {
  equipo: {
    apartada: "Revisa la agenda real del médico y confirma o cancela la cita en el dashboard. Ahí mismo sale el WhatsApp para avisarle al paciente.",
    cancelada: "La hora quedó libre de nuevo en la página.",
    cancelada_equipo: "",
  },
  medico: {
    apartada: "Un paciente apartó esta hora en tu página. Puedes confirmarla o cancelarla en tu Agenda; si no, lo hace el equipo.",
    cancelada: "La hora quedó libre de nuevo en tu página.",
    cancelada_equipo: "La hora quedó libre de nuevo en tu página. En tu Agenda ya no aparece.",
  },
} as const;

async function enviar(strapi: any, c: CitaParaAviso, quien: "equipo" | "medico", para: string[]) {
  const ruta = quien === "medico" ? "agenda" : `citas${c.evento === "apartada" ? "" : "?vista=anteriores"}`;
  const url = `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/asistente/${ruta}`;
  const titulo = TITULO[c.evento];
  const asunto = `${titulo} ${c.folio}${quien === "equipo" ? ` · ${c.doctor}` : ""} · ${c.cuando}`;
  const accion = TEXTO[quien][c.evento];
  const boton = quien === "medico" ? "Abrir mi agenda" : "Abrir citas";
  const html = `
<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:520px">
  <h2 style="margin:0 0 4px">${escapar(titulo)} · ${escapar(c.folio)}</h2>
  <p style="margin:0 0 16px;color:#555">${escapar(c.doctor)} · ${escapar(c.cuando)} · ${escapar(c.nombre)}</p>
  <p style="margin:0 0 20px">${escapar(accion)}</p>
  <a href="${url}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${boton}</a>
</div>`;
  try {
    await strapi.plugin("email").service("email").send({ to: para, subject: asunto, text: `${asunto}\n${c.nombre}\n\n${accion}\n\n${boton}: ${url}`, html });
    strapi.log.info(`[cita.aviso] ${c.folio} (${c.evento}): correo al ${quien}, ${para.length} destinatario(s)`);
  } catch (error) {
    strapi.log.error(`[cita.aviso] ${c.folio}: no se pudo enviar el correo al ${quien}`, error);
  }
}

/** Correo del usuario ligado a la ficha del médico, si está activo y no fue quien hizo el cambio. */
async function correoDelMedico(strapi: any, c: CitaParaAviso): Promise<string | null> {
  if (!c.doctorId) return null;
  try {
    const u = await strapi.db.query("plugin::users-permissions.user").findOne({
      where: { doctor: { documentId: c.doctorId }, blocked: { $ne: true } },
      select: ["id", "email"],
    });
    return u?.email && u.id !== c.porUsuario ? String(u.email).trim() : null;
  } catch (error) {
    strapi.log.error(`[cita.aviso] ${c.folio}: no se pudo leer el correo del médico`, error);
    return null;
  }
}

export async function notificarCita(strapi: any, c: CitaParaAviso) {
  if (!process.env.SMTP_HOST) return;
  const equipo =
    c.evento === "cancelada_equipo"
      ? []
      : (process.env.CITA_NOTIFY_EMAILS ?? process.env.CASE_NOTIFY_EMAILS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const medico = await correoDelMedico(strapi, c);
  // Si el médico ya está en la lista del equipo, le basta un correo.
  const repetido = medico && equipo.some((e) => e.toLowerCase() === medico.toLowerCase());
  await Promise.all([equipo.length ? enviar(strapi, c, "equipo", equipo) : null, medico && !repetido ? enviar(strapi, c, "medico", [medico]) : null]);
}
