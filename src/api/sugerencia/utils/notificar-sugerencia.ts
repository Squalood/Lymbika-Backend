/**
 * Aviso corto por correo cuando alguien deja una sugerencia.
 *
 * Mismas variables que el aviso de casos nuevos: SMTP_HOST (config/plugins.ts)
 * y CASE_NOTIFY_EMAILS. Sin ellas no envía nada.
 *
 * El texto va recortado a 500 caracteres: la lista completa se revisa en el
 * admin. Nunca lanza.
 */

const MAX_EN_CORREO = 500;

const ETIQUETA: Record<string, string> = { idea: "Idea", error: "Algo falla", otro: "Otro" };

function escapar(texto: string) {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type SugerenciaParaAviso = { tipo: string; pagina: string | null; texto: string; autor: string };

export async function notificarSugerencia(strapi, s: SugerenciaParaAviso) {
  try {
    const para = (process.env.CASE_NOTIFY_EMAILS ?? "")
      .split(",")
      .map((correo) => correo.trim())
      .filter(Boolean);
    if (!process.env.SMTP_HOST || para.length === 0) return;

    const etiqueta = ETIQUETA[s.tipo] ?? "Sugerencia";
    const recorte = s.texto.length > MAX_EN_CORREO ? `${s.texto.slice(0, MAX_EN_CORREO)}…` : s.texto;
    const asunto = `Sugerencia del asistente · ${etiqueta} · ${s.autor}`;
    const donde = s.pagina ? ` en ${s.pagina}` : "";

    const html = `
<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:520px">
  <h2 style="margin:0 0 4px">${escapar(etiqueta)}</h2>
  <p style="margin:0 0 16px;color:#555">${escapar(s.autor)}${escapar(donde)}</p>
  <p style="margin:0 0 16px;white-space:pre-wrap">${escapar(recorte)}</p>
  <p style="margin:0;color:#888;font-size:12px">Todas las sugerencias están en el admin de Strapi (Sugerencia).</p>
</div>`;
    const texto = [asunto, "", recorte, "", "Todas las sugerencias están en el admin de Strapi (Sugerencia)."].join("\n");

    await strapi.plugin("email").service("email").send({ to: para, subject: asunto, text: texto, html });
    strapi.log.info(`[sugerencia.aviso] correo enviado a ${para.length} destinatario(s)`);
  } catch (error) {
    strapi.log.error("[sugerencia.aviso] no se pudo enviar el correo", error);
  }
}
