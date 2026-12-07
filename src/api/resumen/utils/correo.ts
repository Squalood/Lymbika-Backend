/**
 * Envío de los resúmenes por correo, con el mismo SMTP que el aviso de casos
 * nuevos (src/api/case/utils/notificar-caso.ts, plugin email de Strapi).
 *
 * - Diario: uno por responsable (solo sus casos) y uno total a Dirección
 *   (RESUMEN_DIRECCION_EMAILS, separados por coma).
 * - Semanal: solo a Dirección.
 *
 * Datos mínimos a propósito (C10, revisión de Adrián): folio, etapa,
 * responsable del equipo, fechas y conteos, con enlace al caso en el
 * dashboard. Ni el nombre del paciente ni texto libre (próxima acción): el
 * detalle se ve en el dashboard con sesión. Nunca teléfono, relato ni montos.
 * La introducción es una plantilla con los conteos; no la redacta una IA.
 * Nunca lanza: un correo fallido se registra y el resto sigue.
 */

import { ItemCaso, LISTAS_DIARIO } from "./calculo";
import { generarDiario, generarSemanal } from "./generar";

const TITULOS: Record<string, string> = {
  vencidos: "Vencidos",
  paraHoy: "Para hoy",
  incompletos: "Incompletos (sin próxima acción, responsable o fecha)",
  detenidos: "Detenidos (sin cambios en 48 h)",
  bloqueados: "Bloqueados",
  cirugias7d: "Cirugías en los próximos 7 días",
  cotizacionesPorVencer: "Cotizaciones por vencer (3 días, en decisión)",
  urgentes: "Urgentes",
  prospectosQuirurgicos: "Prospectos quirúrgicos",
  esperandoRespuesta: "WhatsApp: esperando respuesta del contacto",
  contactosEscalados: "WhatsApp: contactos escalados a una persona",
};

function escapar(texto: unknown) {
  return String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function destinatariosDireccion() {
  return (process.env.RESUMEN_DIRECCION_EMAILS ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
}

const urlCaso = (documentId: string) =>
  `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/operations/${documentId}`;

function lineaCaso(c: ItemCaso & { closeReason?: string | null }) {
  const partes = [
    `${c.caseNumber ?? "sin folio"} · ${c.estado}`,
    c.responsable ? `responsable: ${c.responsable}` : null,
    c.nextActionDue ? `fecha: ${c.nextActionDue}` : null,
    c.surgeryDate ? `cirugía: ${c.surgeryDate.slice(0, 10)}${c.surgeryDateConfirmed ? "" : " (SIN CONFIRMAR)"}` : null,
    c.quoteValidUntil ? `cotización vence: ${c.quoteValidUntil}` : null,
    c.closeReason ? `motivo: ${c.closeReason}` : null,
  ];
  return partes.filter(Boolean).join(" — ");
}

function seccion(titulo: string, casos: ItemCaso[]) {
  const texto = [`${titulo} (${casos.length})`, ...casos.map((c) => `  - ${lineaCaso(c)}`)].join("\n");
  const html = `<h3 style="margin:16px 0 4px">${escapar(titulo)} (${casos.length})</h3>${
    casos.length
      ? `<ul style="margin:0;padding-left:18px">${casos
          .map((c) => `<li><a href="${urlCaso(c.documentId)}">${escapar(lineaCaso(c))}</a></li>`)
          .join("")}</ul>`
      : `<p style="margin:0;color:#888">Nada.</p>`
  }`;
  return { texto, html };
}

function envolver(asunto: string, intro: string, secciones: Array<{ texto: string; html: string }>) {
  return {
    subject: asunto,
    text: [asunto, "", intro, "", ...secciones.map((s) => s.texto)].join("\n"),
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:640px"><h2 style="margin:0 0 8px">${escapar(
      asunto,
    )}</h2><p>${escapar(intro)}</p>${secciones.map((s) => s.html).join("")}<p style="margin-top:20px;color:#888;font-size:12px">Para abrir un caso necesitas iniciar sesión con un usuario con acceso a Operación.</p></div>`,
  };
}

export function introDiario(conteos: Record<string, number>) {
  const c = (k: string) => conteos[k] ?? 0;
  return `Hoy: ${c("vencidos")} vencidos, ${c("paraHoy")} para hoy, ${c("urgentes")} urgentes, ${c(
    "bloqueados",
  )} bloqueados y ${c("cirugias7d")} cirugías en 7 días.`;
}

export function correoDiario(titulo: string, resumen: any) {
  const secciones = LISTAS_DIARIO.filter((l) => resumen.listas[l]).map((l) => seccion(TITULOS[l], resumen.listas[l]));
  return envolver(`${titulo} · ${resumen.fecha}`, introDiario(resumen.conteos), secciones);
}

export function correoSemanal(r: any) {
  const fmt = (o: Record<string, number>) =>
    Object.entries(o)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ") || "ninguno";
  const intro =
    `Semana ${r.periodo.desde} a ${r.periodo.hasta}: ${r.nuevos.total} casos nuevos (por canal: ${fmt(r.nuevos.porCanal)}; ` +
    `por origen: ${fmt(r.nuevos.porOrigen)}). Cerrados: ${r.cerrados.ganados} ganados y ${r.cerrados.perdidos} perdidos ` +
    `(motivos: ${fmt(r.cerrados.perdidosPorMotivo)}). Avances de etapa: ${r.avancesEtapa.total} en ${r.avancesEtapa.casos} casos.`;
  const secciones = [
    seccion("Ganados", r.cerrados.listaGanados),
    seccion("Perdidos", r.cerrados.listaPerdidos),
    ...(r.cotizacionesSinDecision ? [seccion("Cotizaciones presentadas sin decisión", r.cotizacionesSinDecision.lista)] : []),
    seccion(`Cirugías de la semana (${r.semanaCirugias.desde} a ${r.semanaCirugias.hasta})`, r.cirugiasSemana.lista),
    seccion("Casos abiertos sin responsable", r.sinResponsable.lista),
  ];
  return envolver(`Resumen semanal Lymbika · ${r.periodo.desde}`, intro, secciones);
}

async function enviar(strapi: any, to: string[], correo: { subject: string; text: string; html: string }, etiqueta: string) {
  if (!process.env.SMTP_HOST || to.length === 0) return false;
  try {
    await strapi.plugin("email").service("email").send({ to, ...correo });
    strapi.log.info(`[resumen] ${etiqueta}: enviado a ${to.length} destinatario(s)`);
    return true;
  } catch (error) {
    strapi.log.error(`[resumen] ${etiqueta}: no se pudo enviar`, error);
    return false;
  }
}

export async function enviarResumenDiario(strapi: any) {
  try {
    const { total, porResponsable } = await generarDiario(strapi, null);
    await enviar(strapi, destinatariosDireccion(), correoDiario("Resumen diario Lymbika (total)", total), "diario total");
    const ids = porResponsable.map((g) => g.responsable.id).filter(Boolean);
    const usuarios = ids.length
      ? await strapi.db.query("plugin::users-permissions.user").findMany({
          where: { id: { $in: ids }, blocked: { $ne: true } },
          select: ["id", "email"],
        })
      : [];
    const correoDe = new Map<number, string>(usuarios.map((u: any) => [u.id, u.email]));
    for (const g of porResponsable) {
      const email = g.responsable.id ? correoDe.get(g.responsable.id) : undefined;
      if (email) {
        await enviar(strapi, [email], correoDiario(`Tus pendientes, ${g.responsable.nombre}`, g.resumen), `diario ${g.responsable.documentId}`);
      }
    }
  } catch (error) {
    strapi.log.error("[resumen] falló el resumen diario", error);
  }
}

export async function enviarResumenSemanal(strapi: any) {
  try {
    const r = await generarSemanal(strapi, null);
    await enviar(strapi, destinatariosDireccion(), correoSemanal(r), "semanal");
  } catch (error) {
    strapi.log.error("[resumen] falló el resumen semanal", error);
  }
}
