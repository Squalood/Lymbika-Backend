/**
 * Configuración → Semana (parte 3 del planeador, dic-2026): el reparto del
 * lunes y las propuestas del viernes. Solo dirección:
 * - reparto: decide nivel `direccion` (a quien se le propone);
 * - propuestas: `direccion` o `direccion_medica` (quienes las reciben).
 * Cada decisión queda en la bitácora de Configuración.
 */
import crypto from "node:crypto";
import { hoyLocal } from "../../case/utils/fechas";
import { nombreDeUsuario } from "../../case/utils/alcance";
import { miembroPorId } from "../utils/equipo";
import { Conflicto, datosSemana, decidirPropuesta, decidirReparto, Invalido } from "../utils/semana";

const esDireccion = (nivel: string | undefined) => nivel === "direccion" || nivel === "direccion_medica";

export default ({ strapi }) => {
  async function bitacora(autorId: number, texto: string, cambios: Record<string, unknown>) {
    try {
      await strapi.service("api::actividad.actividad").registrar({
        casoDocumentId: null,
        autorId,
        tipo: "sistema",
        texto: `Configuración · semana: ${texto}`.slice(0, 2000),
        cambios: { configuracion: "semana", ...cambios },
        opKey: `config:semana:${Date.now()}:${crypto.randomBytes(3).toString("hex")}`,
      });
    } catch (error: any) {
      strapi.log.error(`[semana] no se registró en la bitácora: ${error.message}`);
    }
  }

  async function responder(ctx, fn: () => Promise<unknown>) {
    try {
      ctx.body = { data: await fn() };
    } catch (e: any) {
      if (e instanceof Invalido) return ctx.badRequest(e.message);
      if (e instanceof Conflicto) {
        ctx.status = 409;
        ctx.body = { data: null, error: { status: 409, name: "ConflictError", message: e.message } };
        return;
      }
      throw e;
    }
  }

  return {
    async ver(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const m = await miembroPorId(strapi, user.id);
      if (!m || !esDireccion(m.nivel)) return ctx.forbidden("Solo dirección.");
      ctx.body = { data: { ...(await datosSemana(strapi, m, hoyLocal())), puedeDecidirReparto: m.nivel === "direccion" } };
    },

    async reparto(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const m = await miembroPorId(strapi, user.id);
      if (!m || m.nivel !== "direccion") return ctx.forbidden("El reparto de la semana lo decide dirección general.");
      const d = ctx.request.body?.data ?? {};
      return responder(ctx, async () => {
        const r = await decidirReparto(strapi, String(ctx.params.documentId), String(d.accion ?? ""), d.firma, d.personas, { id: user.id, nombre: m.nombre });
        const verbo = r.estado === "rechazada" ? "rechazó" : r.editado ? "editó y aprobó" : "aprobó";
        await bitacora(user.id, `${nombreDeUsuario(user)} ${verbo} el reparto de la semana del ${r.semana} (${r.personas.length} personas)`, { reparto: r.semana, estado: r.estado, editado: r.editado });
        return r;
      });
    },

    async propuesta(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const m = await miembroPorId(strapi, user.id);
      if (!m || !esDireccion(m.nivel)) return ctx.forbidden("Solo dirección.");
      const d = ctx.request.body?.data ?? {};
      const indice = Number(ctx.params.indice);
      if (!Number.isInteger(indice) || indice < 0) return ctx.badRequest("Propuesta inválida.");
      return responder(ctx, async () => {
        const r = await decidirPropuesta(strapi, String(ctx.params.documentId), indice, String(d.accion ?? ""), d.firma, { id: user.id, nombre: m.nombre });
        const destino = r.propuesta.estado === "rechazada" ? "" : r.propuesta.tipo === "contexto" ? ` → propuesta de contexto v${(r.propuesta as any).contextoPropuesta}` : " → aprendizaje aprobado";
        await bitacora(user.id, `${nombreDeUsuario(user)} ${r.propuesta.estado === "aprobada" ? "aprobó" : "rechazó"} una propuesta del viernes (${r.semana})${destino}`, { propuestas: r.semana, indice, estado: r.propuesta.estado });
        return r;
      });
    },
  };
};
