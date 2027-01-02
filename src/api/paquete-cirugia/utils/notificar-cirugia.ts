/**
 * Correos de una cirugía (1-ene-2027, Dr. Parra: «envié la cirugía y no pasó nada, ni correo llegó»):
 *  - solicitada: a quien la lleva y a coordinación (CASE_NOTIFY_EMAILS), y un acuse al médico.
 *  - por_autorizar: a dirección, cuando el equipo propone precios sin paquete.
 *  - cotizada: al médico, cuando el equipo emite la cotización.
 * Solo con SMTP_HOST. Llevan folio, paciente, hospitales y fecha; el dictado, el teléfono y lo
 * clínico se ven con sesión. Nunca lanzan: la cirugía ya quedó guardada.
 */

export type AvisoCirugia = {
  evento: "solicitada" | "cotizada" | "por_autorizar";
  actualizada?: boolean;
  caso: string;
  folio: string | null;
  paciente: string | null;
  doctorId: string | null;
  doctor: string;
  hospitales: string | null;
  responsable: { nombre: string; correo: string | null } | null;
  vence: string | null;
};

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dia = (f: string) => new Date(`${f}T12:00:00Z`).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const unaLinea = (t: string) => t.replace(/[\r\n]+/g, " ").slice(0, 180);

/** Asunto y texto de cada correo. Puro, para probarlo. */
export function textoAviso(a: AvisoCirugia, para: "equipo" | "medico"): { asunto: string; texto: string; boton: string } {
  const quien = [a.paciente, a.folio].filter(Boolean).join(" · ") || "tu paciente";
  const plazo = a.vence ? `, para el ${dia(a.vence)}` : "";
  if (a.evento === "por_autorizar")
    return { asunto: unaLinea(`Autoriza la cotización: ${quien}`), texto: `${a.doctor} propuso ${a.hospitales}. Revisa los montos y autorízala de un toque; al autorizar se le avisa al médico.`, boton: "Revisar y autorizar" };
  if (a.evento === "cotizada")
    return { asunto: unaLinea(`Cotización lista: ${quien}`), texto: `Lymbika ya armó la cotización de ${quien}${a.hospitales ? ` en ${a.hospitales}` : ""}. Ábrela para verla y mandársela a tu paciente.`, boton: "Ver la cotización" };
  if (para === "medico")
    return { asunto: unaLinea(`Recibimos tu cirugía: ${quien}`), texto: `${a.responsable ? `La lleva ${a.responsable.nombre}${plazo}` : "Dirección asigna quién la lleva"}. Te llega otro correo cuando la cotización esté lista.`, boton: "Ver el caso" };
  return { asunto: unaLinea(`${a.actualizada ? "Cambió la cirugía por cotizar" : "Cirugía nueva por cotizar"}: ${quien}`), texto: `${a.doctor} pidió cotizar${a.hospitales ? `: ${a.hospitales}` : ""}. ${a.responsable ? `La lleva ${a.responsable.nombre}${plazo}.` : "Falta asignar quién la lleva."}`, boton: "Abrir y cotizar" };
}

/** Devuelve a quién sí se le mandó; la pantalla solo dice lo que pasó. */
export async function notificarCirugia(strapi: any, a: AvisoCirugia): Promise<{ responsable: boolean; medico: boolean }> {
  const r = { responsable: false, medico: false };
  if (!process.env.SMTP_HOST) return r;
  const url = `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/asistente/cirugia/${a.caso}`;
  const mandar = async (to: string[], para: "equipo" | "medico") => {
    if (!to.length) return false;
    const { asunto, texto, boton } = textoAviso(a, para);
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#102443;max-width:520px"><h2 style="margin:0 0 12px;font-size:19px">${escapar(asunto)}</h2><p style="margin:0 0 20px;line-height:1.5">${escapar(texto)}</p><a href="${url}" style="display:inline-block;background:#2459E8;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none">${boton}</a></div>`;
    try {
      await strapi.plugin("email").service("email").send({ to, subject: asunto, text: `${texto}\n\n${boton}: ${url}`, html });
      return true;
    } catch (error) {
      strapi.log.error(`[cirugia.aviso] ${a.folio}: no se pudo enviar el correo (${para})`, error);
      return false;
    }
  };
  try {
    const medico = a.doctorId ? await strapi.db.query("plugin::users-permissions.user").findOne({ where: { doctor: { documentId: a.doctorId }, blocked: { $ne: true } }, select: ["email"] }) : null;
    const correoMedico = medico?.email ? String(medico.email).trim().toLowerCase() : null;
    const suyo = a.responsable?.correo?.trim().toLowerCase() || null;
    const equipo = [...new Set([suyo, ...(a.evento === "solicitada" ? (process.env.CASE_NOTIFY_EMAILS ?? "").split(",").map((c) => c.trim().toLowerCase()) : [])].filter(Boolean) as string[])];
    const [e, m] = await Promise.all([a.evento !== "cotizada" ? mandar(equipo, "equipo") : false, mandar(correoMedico ? [correoMedico] : [], "medico")]);
    r.responsable = Boolean(e && suyo);
    r.medico = m;
  } catch (error) {
    strapi.log.error(`[cirugia.aviso] ${a.folio}: falló el aviso`, error);
  }
  return r;
}
