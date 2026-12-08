/**
 * aprendizaje controller — memoria con aprobación del asistente.
 *
 * - POST /aprendizajes                   { data: { texto, alcance, area?, persona?, origen, tema?, requiereCodigo?, opKey } }
 *   Lo propone el asistente (con la sesión de quien escribe) o alguien del
 *   equipo. Nace «propuesta»: no cambia nada hasta que dirección lo aprueba.
 *   Quien propone es siempre el usuario del JWT. Idempotente por opKey.
 * - GET  /aprendizajes/activos           los aprobados que le tocan a quien pregunta (máx. 40, recientes primero).
 * - GET  /aprendizajes?estado=           solo dirección (Configuración).
 * - PUT  /aprendizajes/:documentId       solo dirección: aprobar, editar o retirar. Cada cambio queda en la
 *                                        bitácora de Configuración (actividad `sistema` con opKey `config:`).
 *
 * Nunca guarda datos de pacientes: se valida al proponer y al editar.
 */

import crypto from "node:crypto";
import { CAMPOS_USUARIO, nombreDeUsuario } from "../../case/utils/alcance";
import { miembroPorId } from "../../operacion/utils/equipo";
import { AREAS } from "../../operacion/utils/tipos";
import { ALCANCES, ESTADOS, MAX_ACTIVOS, MAX_TEXTO, ORIGENES_PROPONIBLES, TEMAS, activosPara, datoDePaciente } from "../utils/aprendizajes";

const UID = "api::aprendizaje.aprendizaje";
const USER = "plugin::users-permissions.user";
const POPULATE = {
  persona: { select: [...CAMPOS_USUARIO, "documentId"] },
  propuestoPor: { select: [...CAMPOS_USUARIO, "documentId"] },
  aprobadoPor: { select: [...CAMPOS_USUARIO, "documentId"] },
};
// El Document Service pide `fields` en vez de `select`.
const POPULATE_DOC = Object.fromEntries(Object.entries(POPULATE).map(([k, v]) => [k, { fields: v.select }]));

class Invalido extends Error {}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const de = <T extends string>(lista: readonly T[], v: unknown): T | null => ((lista as readonly string[]).includes(String(v)) ? (v as T) : null);

const dto = (a: any) => ({
  documentId: a.documentId,
  texto: a.texto,
  alcance: a.alcance,
  area: a.area ?? null,
  persona: a.persona ? { documentId: a.persona.documentId, nombre: nombreDeUsuario(a.persona) } : null,
  origen: a.origen,
  tema: a.tema,
  requiereCodigo: Boolean(a.requiereCodigo),
  estado: a.estado,
  propuestoPor: a.propuestoPor ? nombreDeUsuario(a.propuestoPor) : null,
  aprobadoPor: a.aprobadoPor ? nombreDeUsuario(a.aprobadoPor) : null,
  aprobadoEn: a.aprobadoEn ?? null,
  creadoEn: a.createdAt ?? null,
});

/** Nombres de los pacientes (casos) para no guardar ninguno en una regla. */
async function nombresPacientes(strapi: any): Promise<string[]> {
  const casos = await strapi.db.query("api::case.case").findMany({ select: ["fullName"], limit: 20000 });
  return casos.map((c: any) => String(c.fullName ?? "")).filter(Boolean);
}

async function puedeConfigurar(strapi: any, userId: number) {
  const u = await strapi.db.query(USER).findOne({ where: { id: userId }, select: ["nivelEquipo", "blocked"] });
  return Boolean(u && !u.blocked && ["direccion", "direccion_medica"].includes(u.nivelEquipo));
}

/** Alcance validado: área existente; persona del equipo (por documentId). */
async function alcanceValido(strapi: any, d: any, porDefectoPersonaId: number | null) {
  const alcance = de(ALCANCES, d.alcance) ?? "equipo";
  if (alcance === "area") {
    const area = de(AREAS, d.area);
    if (!area) throw new Invalido("Elige un área válida.");
    return { alcance, area, persona: null as number | null };
  }
  if (alcance === "persona") {
    let personaId = porDefectoPersonaId;
    if (typeof d.persona === "string" && d.persona) {
      const u = await strapi.db.query(USER).findOne({ where: { documentId: d.persona, blocked: { $ne: true } }, select: ["id"] });
      if (!u) throw new Invalido("No encontré a esa persona del equipo.");
      personaId = u.id;
    }
    if (!personaId) throw new Invalido("Falta la persona.");
    return { alcance, area: null, persona: personaId };
  }
  return { alcance, area: null, persona: null };
}

export default ({ strapi }) => {
  async function bitacora(autorId: number, objetivo: string, descripcion: string, cambios: Record<string, unknown>) {
    try {
      await strapi.service("api::actividad.actividad").registrar({
        casoDocumentId: null,
        autorId,
        tipo: "sistema",
        texto: `Configuración · aprendizajes: ${descripcion}`.slice(0, 2000),
        cambios: { configuracion: "aprendizajes", objetivo, cambios },
        opKey: `config:aprendizajes:${objetivo}:${Date.now()}:${crypto.randomBytes(3).toString("hex")}`,
      });
    } catch (error: any) {
      strapi.log.error(`[aprendizaje] no se registró en la bitácora: ${error.message}`);
    }
  }

  const responder = async (ctx, fn: () => Promise<unknown>) => {
    try {
      ctx.body = { data: await fn() };
    } catch (e: any) {
      if (e instanceof Invalido) return ctx.badRequest(e.message);
      throw e;
    }
  };

  return {
    async crear(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const d = ctx.request.body?.data ?? {};
      return responder(ctx, async () => {
        const opKey = texto(d.opKey, 200);
        if (!opKey) throw new Invalido("Falta opKey.");
        const previo = await strapi.db.query(UID).findOne({ where: { opKey }, populate: POPULATE });
        if (previo) return { ...dto(previo), creado: false };
        const t = texto(d.texto, MAX_TEXTO + 1);
        if (t.length < 10) throw new Invalido("El aprendizaje es muy corto: escríbelo como una regla («Cuando…, haz…»).");
        if (t.length > MAX_TEXTO) throw new Invalido(`Máximo ${MAX_TEXTO} caracteres.`);
        const origen = de(ORIGENES_PROPONIBLES, d.origen);
        if (!origen) throw new Invalido("Origen inválido.");
        const dato = datoDePaciente(t, await nombresPacientes(strapi));
        if (dato) throw new Invalido(`No se guarda: ${dato} Escríbelo como regla general, sin datos de pacientes.`);
        const alc = await alcanceValido(strapi, d, user.id);
        const creado = await strapi.documents(UID).create({
          data: {
            texto: t,
            ...alc,
            origen,
            tema: de(TEMAS, d.tema) ?? "otro",
            requiereCodigo: d.requiereCodigo === true,
            estado: "propuesta",
            propuestoPor: user.id,
            opKey,
          } as any,
          populate: POPULATE_DOC,
        });
        return { ...dto(creado), creado: true };
      });
    },

    async activos(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const m = await miembroPorId(strapi, user.id);
      const aprobados = await strapi.db.query(UID).findMany({
        where: { estado: "aprobada" },
        select: ["documentId", "texto", "alcance", "area", "aprobadoEn"],
        populate: { persona: { select: ["id"] } },
        orderBy: [{ aprobadoEn: "desc" }],
        limit: 500,
      });
      const lista = activosPara(
        aprobados.map((a: any) => ({ documentId: a.documentId, texto: a.texto, alcance: a.alcance, area: a.area ?? null, personaId: a.persona?.id ?? null, aprobadoEn: a.aprobadoEn ? new Date(a.aprobadoEn).toISOString() : null })),
        { id: user.id, areas: m?.areas ?? [] },
      );
      ctx.body = { data: lista.map((a) => ({ texto: a.texto, alcance: a.alcance })), meta: { maximo: MAX_ACTIVOS } };
    },

    async listar(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      if (!(await puedeConfigurar(strapi, user.id))) return ctx.forbidden("Solo dirección revisa los aprendizajes.");
      const estado = de(ESTADOS, ctx.query?.estado);
      const lista = await strapi.db.query(UID).findMany({
        where: estado ? { estado } : {},
        populate: POPULATE,
        orderBy: [{ createdAt: "desc" }],
        limit: 300,
      });
      const aprobados = lista.filter((a: any) => a.estado === "aprobada").length;
      ctx.body = { data: lista.map(dto), meta: { aprobados, maximo: MAX_ACTIVOS } };
    },

    async guardar(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      if (!(await puedeConfigurar(strapi, user.id))) return ctx.forbidden("Solo dirección aprueba, edita o retira aprendizajes.");
      const id = ctx.params.documentId;
      if (typeof id !== "string" || !/^[a-z0-9]{20,32}$/.test(id)) return ctx.notFound("No encontré ese aprendizaje.");
      const d = ctx.request.body?.data ?? {};
      return responder(ctx, async () => {
        const antes = await strapi.db.query(UID).findOne({ where: { documentId: id }, populate: { persona: { select: ["id", "documentId"] }, propuestoPor: { select: ["id"] } } });
        if (!antes) throw new Invalido("No encontré ese aprendizaje.");
        const data: Record<string, unknown> = {};
        if (d.texto !== undefined) {
          const t = texto(d.texto, MAX_TEXTO + 1);
          if (t.length < 10 || t.length > MAX_TEXTO) throw new Invalido(`El texto debe tener de 10 a ${MAX_TEXTO} caracteres.`);
          const dato = datoDePaciente(t, await nombresPacientes(strapi));
          if (dato) throw new Invalido(`No se guarda: ${dato}`);
          data.texto = t;
        }
        // «Una persona» sin indicar quién: la que ya tenía o, si no, quien lo propuso.
        if (d.alcance !== undefined) Object.assign(data, await alcanceValido(strapi, d, antes.persona?.id ?? antes.propuestoPor?.id ?? null));
        if (d.tema !== undefined) {
          const tema = de(TEMAS, d.tema);
          if (!tema) throw new Invalido("Tema inválido.");
          data.tema = tema;
        }
        if (d.estado !== undefined) {
          const estado = de(ESTADOS, d.estado);
          if (!estado || estado === "propuesta") throw new Invalido("Estado inválido: aprobada o retirada.");
          data.estado = estado;
          if (estado === "aprobada") {
            data.aprobadoPor = user.id;
            data.aprobadoEn = new Date().toISOString();
          }
        }
        if (!Object.keys(data).length) throw new Invalido("No hay cambios.");
        const despues = await strapi.documents(UID).update({ documentId: id, data: data as any, populate: POPULATE_DOC });
        const accion = data.estado === "aprobada" ? "aprobó" : data.estado === "retirada" ? "retiró" : "editó";
        const cambios = Object.fromEntries(
          Object.keys(data)
            .filter((k) => !["aprobadoPor", "aprobadoEn"].includes(k))
            .map((k) => [k, { de: k === "persona" ? antes.persona?.documentId ?? null : antes[k] ?? null, a: k === "persona" ? despues.persona?.documentId ?? null : despues[k] ?? null }]),
        );
        await bitacora(user.id, id, `${nombreDeUsuario(user)} ${accion} «${String(despues.texto).slice(0, 120)}»`, cambios);
        return dto(despues);
      });
    },
  };
};
