/**
 * Aviso por correo al equipo cuando un paciente aparta o cancela una cita en línea.
 *
 * Se activa con SMTP_HOST y CITA_NOTIFY_EMAILS (si no existe, CASE_NOTIFY_EMAILS), separados por
 * coma. Lleva lo mínimo (folio, médico, cuándo, nombre del paciente): el teléfono y el motivo solo
 * se ven en el admin, con sesión. Nunca lanza: si el correo falla, la cita ya quedó guardada.
 */

export type CitaParaAviso = {
  documentId: string;
  folio: string;
  doctor: string;
  cuando: string;
  nombre: string;
  evento: "apartada" | "cancelada";
};

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function notificarCita(strapi: any, c: CitaParaAviso) {
  const para = (process.env.CITA_NOTIFY_EMAILS ?? process.env.CASE_NOTIFY_EMAILS ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!process.env.SMTP_HOST || para.length === 0) return;

  const base = String(strapi.config.get("server.url") ?? "").replace(/\/$/, "");
  const url = `${base}/admin/content-manager/collection-types/api::cita.cita/${c.documentId}`;
  const titulo = c.evento === "apartada" ? "Cita apartada, por confirmar" : "Cita cancelada por el paciente";
  const asunto = `${titulo} ${c.folio} · ${c.doctor} · ${c.cuando}`;
  const accion =
    c.evento === "apartada"
      ? "Revisa la agenda real del médico y confirma o cancela la cita en el admin. Al paciente se le avisa por WhatsApp."
      : "La hora quedó libre de nuevo en la página.";
  const html = `
<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:520px">
  <h2 style="margin:0 0 4px">${escapar(titulo)} · ${escapar(c.folio)}</h2>
  <p style="margin:0 0 16px;color:#555">${escapar(c.doctor)} · ${escapar(c.cuando)} · ${escapar(c.nombre)}</p>
  <p style="margin:0 0 20px">${escapar(accion)}</p>
  <a href="${url}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Abrir la cita</a>
</div>`;
  try {
    await strapi.plugin("email").service("email").send({ to: para, subject: asunto, text: `${asunto}\n\n${accion}\n\nAbrir la cita: ${url}`, html });
    strapi.log.info(`[cita.aviso] ${c.folio} (${c.evento}): correo enviado a ${para.length} destinatario(s)`);
  } catch (error) {
    strapi.log.error(`[cita.aviso] ${c.folio}: no se pudo enviar el correo`, error);
  }
}
