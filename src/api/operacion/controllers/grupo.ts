/**
 * grupo controller — grupo de WhatsApp del equipo (Parte 2, dic-2026).
 *
 * Solo lo llama el servicio del agente, servidor a servidor, con el
 * encabezado `X-Grupo-Clave` = GRUPO_WHATSAPP_CLAVE (≥ 32 caracteres). Sin esa
 * variable estas rutas responden 404: el grupo está apagado. Van con
 * `auth: false` porque no hay sesión de usuario: la autenticación es la clave
 * (mismo criterio que el webhook de Stripe con su firma).
 *
 * - POST /operacion/grupo/identificar { whatsapp }  → quién es (solo equipo con jornada).
 * - POST /operacion/grupo/sesion      { whatsapp }  → JWT de 15 min de esa persona:
 *   el agente responde y guarda con SUS permisos (Strapi sigue decidiendo qué ve).
 * - GET  /operacion/grupo/equipo                     → a quién invitar (nombre y WhatsApp).
 * - GET  /operacion/grupo/resumen                    → texto del resumen de la mañana y si ya salió hoy.
 * - POST /operacion/grupo/resumen/enviado            → marca que ya salió hoy (no se repite).
 *
 * Quién es del equipo: usuario no bloqueado con jornada capturada
 * (`horasJornada`) y su WhatsApp en el perfil. Cualquier otro número se ignora.
 */

import { hoyLocal } from "../../case/utils/fechas";
import { leerAjustes, marcarCorridas } from "../utils/ajustes";
import { cargarEquipo, type Miembro } from "../utils/equipo";
import { claveGrupo, claveValida, diezDigitos, nombreDePila, textoResumenGrupo } from "../utils/grupo";
import { resumenEquipo } from "../utils/rutinas";
import { cargarSnapshot } from "../utils/snapshot";

const VIGENCIA_SESION = "15m";
const MARCA_RESUMEN = "grupo_resumen";

/** null si la petición no trae la clave correcta (o el grupo está apagado). */
function autorizado(ctx: any): boolean {
  const clave = claveGrupo();
  if (!clave) {
    ctx.status = 404;
    ctx.body = { error: { status: 404, code: "NOT_FOUND", message: "Not Found" } };
    return false;
  }
  if (!claveValida(ctx.request.header["x-grupo-clave"], clave)) {
    ctx.status = 401;
    ctx.body = { error: { status: 401, code: "UNAUTHENTICATED", message: "Clave inválida." } };
    return false;
  }
  return true;
}

async function miembroPorWhatsapp(valor: unknown): Promise<Miembro | null> {
  const buscado = diezDigitos(valor);
  if (!buscado) return null;
  const equipo = await cargarEquipo(strapi);
  // Dos perfiles con el mismo número: ambiguo, mejor no identificar a nadie.
  const iguales = equipo.filter((m) => diezDigitos(m.whatsapp) === buscado);
  return iguales.length === 1 ? iguales[0] : null;
}

const fechaLarga = (hoy: string) =>
  new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${hoy}T12:00:00Z`));

export default {
  async identificar(ctx) {
    if (!autorizado(ctx)) return;
    const m = await miembroPorWhatsapp(ctx.request.body?.whatsapp);
    if (!m) return ctx.notFound("No es del equipo.");
    ctx.body = { data: { documentId: m.documentId, nombre: m.nombre, nivel: m.nivel } };
  },

  async sesion(ctx) {
    if (!autorizado(ctx)) return;
    const m = await miembroPorWhatsapp(ctx.request.body?.whatsapp);
    if (!m) return ctx.notFound("No es del equipo.");
    const jwt = strapi.plugin("users-permissions").service("jwt").issue({ id: m.id }, { expiresIn: VIGENCIA_SESION });
    strapi.log.info(`[grupo] sesión de ${VIGENCIA_SESION} para el usuario ${m.id}`);
    ctx.body = { data: { jwt, usuario: { documentId: m.documentId, nombre: m.nombre, nivel: m.nivel } } };
  },

  async equipo(ctx) {
    if (!autorizado(ctx)) return;
    const equipo = await cargarEquipo(strapi);
    ctx.body = {
      data: equipo.filter((m) => diezDigitos(m.whatsapp)).map((m) => ({ documentId: m.documentId, nombre: m.nombre, whatsapp: diezDigitos(m.whatsapp) })),
      meta: { sinWhatsapp: equipo.filter((m) => !diezDigitos(m.whatsapp)).map((m) => m.nombre) },
    };
  },

  async resumen(ctx) {
    if (!autorizado(ctx)) return;
    const hoy = hoyLocal();
    const [equipo, s, ajustes] = await Promise.all([cargarEquipo(strapi), cargarSnapshot(strapi, hoy), leerAjustes(strapi)]);
    const r = resumenEquipo(s, equipo, hoy);
    const casos = [...new Set(r.personas.flatMap((p) => p.tareas.map((t) => t.caso)).filter(Boolean))] as string[];
    const filas = casos.length
      ? await strapi.db.query("api::case.case").findMany({ where: { documentId: { $in: casos } }, select: ["documentId", "fullName"] })
      : [];
    const nombres = new Map<string, string>(filas.map((c: any) => [c.documentId, nombreDePila(c.fullName) ?? ""]).filter(([, n]) => n) as Array<[string, string]>);
    const ultima = ajustes.ultimasCorridas?.[MARCA_RESUMEN] ?? null;
    ctx.body = { data: { fecha: hoy, yaEnviado: Boolean(ultima && hoyLocal(new Date(ultima)) === hoy), texto: textoResumenGrupo(r, nombres, fechaLarga(hoy)) } };
  },

  async resumenEnviado(ctx) {
    if (!autorizado(ctx)) return;
    await marcarCorridas(strapi, [MARCA_RESUMEN], new Date());
    ctx.body = { data: { ok: true } };
  },
};
