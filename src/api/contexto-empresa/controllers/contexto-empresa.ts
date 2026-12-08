/**
 * contexto-empresa controller (solo dirección: direccion o direccion_medica).
 *
 * - GET /contexto-empresa[?version=N]  la vigente (o la versión N), la lista de
 *   versiones y las propuestas de cambio pendientes.
 * - PUT /contexto-empresa  { data: { secciones: [{clave, texto, confidencial}], nota? } }
 *   guarda una versión nueva y la deja vigente; la anterior queda «reemplazada»
 *   (nunca se borra). Cada versión queda en la bitácora de Configuración con
 *   quién la guardó y qué secciones cambiaron, sin copiar el texto.
 */

import crypto from "node:crypto";
import { CAMPOS_USUARIO, nombreDeUsuario } from "../../case/utils/alcance";
import { SECCIONES, TITULO_SECCION, validarSecciones, type Seccion } from "../utils/contexto";

const UID = "api::contexto-empresa.contexto-empresa";
const USER = "plugin::users-permissions.user";

async function esDireccion(strapi: any, userId: number) {
  const u = await strapi.db.query(USER).findOne({ where: { id: userId }, select: ["nivelEquipo", "blocked"] });
  return Boolean(u && !u.blocked && ["direccion", "direccion_medica"].includes(u.nivelEquipo));
}

const resumen = (f: any) => ({
  documentId: f.documentId,
  version: f.version,
  estado: f.estado,
  nota: f.nota ?? null,
  autor: f.autor ? nombreDeUsuario(f.autor) : null,
  aprobadoPor: f.aprobadoPor ? nombreDeUsuario(f.aprobadoPor) : null,
  fecha: f.createdAt ? new Date(f.createdAt).toISOString() : null,
});

/** Qué secciones cambiaron (para la bitácora, sin copiar el texto). */
export function seccionesCambiadas(antes: readonly Seccion[] | null, despues: readonly Seccion[]): string[] {
  return SECCIONES.filter((clave) => {
    const a = antes?.find((s) => s.clave === clave);
    const d = despues.find((s) => s.clave === clave);
    return (a?.texto ?? "") !== (d?.texto ?? "") || Boolean(a?.confidencial) !== Boolean(d?.confidencial);
  }).map((c) => TITULO_SECCION[c]);
}

export default ({ strapi }) => {
  /** Guarda `secciones` como la versión vigente nueva (la anterior queda reemplazada). null si no cambió nada. */
  async function nuevaVigente(user: any, secciones: Seccion[], nota: string) {
    const vigente = await strapi.db.query(UID).findOne({ where: { estado: "vigente" }, orderBy: [{ version: "desc" }] });
    const cambiadas = seccionesCambiadas(vigente ? validarSecciones(vigente.secciones) : null, secciones);
    if (vigente && !cambiadas.length) return null;
    const ultima = await strapi.db.query(UID).findOne({ orderBy: [{ version: "desc" }], select: ["version"] });
    const version = (ultima?.version ?? 0) + 1;
    const creada = await strapi.db.transaction(async () => {
      if (vigente) await strapi.db.query(UID).update({ where: { id: vigente.id }, data: { estado: "reemplazada" } });
      return strapi.db.query(UID).create({
        data: { version, estado: "vigente", secciones, nota: nota || null, autor: user.id, aprobadoPor: user.id, aprobadoEn: new Date(), opKey: `contexto:v${version}` },
      });
    });
    await bitacora(user.id, `${nombreDeUsuario(user)} guardó la versión ${version}${cambiadas.length ? ` (${cambiadas.join(", ")})` : ""}${nota ? `: ${nota}` : ""}`, { version, secciones: cambiadas });
    return { documentId: creada.documentId as string, version, secciones };
  }

  async function bitacora(autorId: number, descripcion: string, cambios: Record<string, unknown>) {
    try {
      await strapi.service("api::actividad.actividad").registrar({
        casoDocumentId: null,
        autorId,
        tipo: "sistema",
        texto: `Configuración · contexto de empresa: ${descripcion}`.slice(0, 2000),
        cambios: { configuracion: "contexto_empresa", ...cambios },
        opKey: `config:contexto:${Date.now()}:${crypto.randomBytes(3).toString("hex")}`,
      });
    } catch (error: any) {
      strapi.log.error(`[contexto-empresa] no se registró en la bitácora: ${error.message}`);
    }
  }

  return {
    async ver(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      if (!(await esDireccion(strapi, user.id))) return ctx.forbidden("Solo dirección ve y edita el contexto de empresa.");
      const filas = await strapi.db.query(UID).findMany({
        orderBy: [{ version: "desc" }],
        limit: 200,
        populate: { autor: { select: CAMPOS_USUARIO }, aprobadoPor: { select: CAMPOS_USUARIO } },
      });
      const pedida = Number(ctx.query?.version);
      const actual = Number.isInteger(pedida) && pedida > 0 ? filas.find((f: any) => f.version === pedida) : filas.find((f: any) => f.estado === "vigente");
      ctx.body = {
        data: {
          actual: actual ? { ...resumen(actual), secciones: validarSecciones(actual.secciones) } : null,
          versiones: filas.filter((f: any) => f.estado === "vigente" || f.estado === "reemplazada").map(resumen),
          propuestas: filas.filter((f: any) => f.estado === "propuesta").map((f: any) => ({ ...resumen(f), secciones: validarSecciones(f.secciones) })),
          titulos: TITULO_SECCION,
        },
      };
    },

    async guardar(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      if (!(await esDireccion(strapi, user.id))) return ctx.forbidden("Solo dirección edita el contexto de empresa.");
      const d = ctx.request.body?.data ?? {};
      let secciones: Seccion[];
      try {
        secciones = validarSecciones(d.secciones);
      } catch (e: any) {
        return ctx.badRequest(e.message);
      }
      const nota = typeof d.nota === "string" ? d.nota.trim().slice(0, 300) : "";
      const r = await nuevaVigente(user, secciones, nota);
      if (!r) return ctx.badRequest("No hay cambios.");
      ctx.body = { data: r };
    },

    // POST /contexto-empresa/propuestas/:documentId — { data: { accion: "aceptar" | "rechazar" } }
    // Un cambio propuesto (del WBR) solo entra al contexto si dirección lo acepta aquí.
    async decidirPropuesta(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      if (!(await esDireccion(strapi, user.id))) return ctx.forbidden("Solo dirección acepta cambios al contexto de empresa.");
      const accion = ctx.request.body?.data?.accion;
      if (accion !== "aceptar" && accion !== "rechazar") return ctx.badRequest("accion: aceptar o rechazar.");
      const p = await strapi.db.query(UID).findOne({ where: { documentId: String(ctx.params.documentId) } });
      if (!p) return ctx.notFound("No encontré esa propuesta.");
      if (p.estado !== "propuesta") {
        ctx.status = 409;
        ctx.body = { data: null, error: { status: 409, name: "ConflictError", message: `Esa propuesta ya está ${p.estado}.` } };
        return;
      }
      if (accion === "rechazar") {
        await strapi.db.query(UID).update({ where: { id: p.id }, data: { estado: "rechazada", aprobadoPor: user.id, aprobadoEn: new Date() } });
        await bitacora(user.id, `${nombreDeUsuario(user)} rechazó la propuesta v${p.version}`, { propuesta: p.version, estado: "rechazada" });
        ctx.body = { data: { estado: "rechazada" } };
        return;
      }
      const r = await nuevaVigente(user, validarSecciones(p.secciones), `Acepta la propuesta v${p.version}: ${p.nota ?? ""}`.slice(0, 300));
      await strapi.db.query(UID).update({ where: { id: p.id }, data: { estado: "aceptada", aprobadoPor: user.id, aprobadoEn: new Date() } });
      ctx.body = { data: { estado: "aceptada", ...(r ?? { sinCambios: true }) } };
    },
  };
};
