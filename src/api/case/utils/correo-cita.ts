/**
 * Comprobante por correo al paciente que apartó cita en la página de una farmacia y dejó su
 * correo (opcional). La confirmación de la cita va por WhatsApp; esto solo le deja por escrito
 * folio, día, hora y doctor.
 *
 * El endpoint es público, así que el correo no lleva nada que escriba quien llena el formulario
 * (ni su nombre): solo datos que arma el backend. Así no sirve para mandar texto o ligas ajenas
 * a cualquier dirección. Nunca lanza: si el correo falla, la cita ya quedó guardada.
 */

export type ComprobanteCita = { correo: string; caseNumber: string; cuando: string; doctor: string };

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

export function armarComprobante(c: ComprobanteCita) {
  const asunto = `Tu cita quedó apartada · ${c.cuando}`;
  const confirma = `Confirmo mi cita ${c.caseNumber}`;
  const texto = [
    `Tu cita con ${c.doctor} quedó apartada para el ${c.cuando}.`,
    `Folio: ${c.caseNumber}`,
    "",
    `Para confirmarla, manda por WhatsApp a la farmacia el mensaje: «${confirma}».`,
    "Si no puedes ir, avísanos por el mismo WhatsApp para dar el lugar a alguien más.",
  ].join("\n");
  const html = `
<div style="font-family:Arial,sans-serif;font-size:15px;color:#0b1a33;max-width:520px">
  <h2 style="margin:0 0 6px">Tu cita quedó apartada</h2>
  <p style="margin:0 0 4px"><strong>${esc(c.cuando)}</strong></p>
  <p style="margin:0 0 16px;color:#4a5a75">${esc(c.doctor)} · Folio ${esc(c.caseNumber)}</p>
  <p style="margin:0 0 8px">Para confirmarla, manda por WhatsApp a la farmacia el mensaje:</p>
  <p style="margin:0 0 16px;padding:10px 12px;background:#f3f6fb;border-radius:8px"><strong>${esc(confirma)}</strong></p>
  <p style="margin:0;color:#4a5a75;font-size:13px">Si no puedes ir, avísanos por el mismo WhatsApp para dar el lugar a alguien más.</p>
</div>`;
  return { asunto, texto, html };
}

export async function mandarComprobanteCita(strapi: any, c: ComprobanteCita) {
  if (!process.env.SMTP_HOST) return;
  const { asunto, texto, html } = armarComprobante(c);
  try {
    await strapi.plugin("email").service("email").send({ to: c.correo, subject: asunto, text: texto, html });
    strapi.log.info(`[case.comprobanteCita] ${c.caseNumber}: comprobante enviado`);
  } catch (error) {
    strapi.log.error(`[case.comprobanteCita] ${c.caseNumber}: no se pudo enviar el comprobante`, error);
  }
}
