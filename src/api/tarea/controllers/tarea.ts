/**
 * tarea controller
 *
 * Listar, crear y actualizar tareas ligadas a un caso. El especialista solo
 * opera las de sus casos (mismo criterio que `case`). El responsable debe ser
 * del equipo (los mismos que ofrece /cases/equipo/miembros) y el autor es
 * siempre el usuario del JWT. `opKey` hace idempotente el alta.
 */

import { factories } from "@strapi/strapi";
import {
  CAMPOS_USUARIO,
  FORMATO_OPKEY,
  casoVisible,
  doctorDelUsuario,
  esFechaValida,
  filtroCasoDeDoctor,
  miembro,
  miembrosDelEquipo,
  paginacion,
} from "../../case/utils/alcance";
import { hoyLocal } from "../../case/utils/fechas";

const UID = "api::tarea.tarea";
const ESTADOS = ["pendiente", "hecha", "cancelada"] as const;
const MAX_TITULO = 200;

const POPULATE = {
  caso: { select: ["documentId", "caseNumber"] },
  responsable: { select: CAMPOS_USUARIO },
  autor: { select: CAMPOS_USUARIO },
};

export function dtoTarea(fila) {
  if (!fila) return null;
  return {
    documentId: fila.documentId,
    titulo: fila.titulo,
    estado: fila.estado,
    vencimiento: fila.vencimiento ?? null,
    opKey: fila.opKey,
    caso: fila.caso ? { documentId: fila.caso.documentId, caseNumber: fila.caso.caseNumber } : null,
    responsable: miembro(fila.responsable),
    autor: miembro(fila.autor),
    createdAt: fila.createdAt,
    updatedAt: fila.updatedAt,
  };
}

function conflicto(ctx, message: string) {
  ctx.status = 409;
  ctx.body = { error: { status: 409, code: "CONFLICT", message } };
}

export default factories.createCoreController(UID, ({ strapi }) => {
  /** documentId de un miembro del equipo, null para "sin responsable", o error. */
  async function resolverResponsable(valor: unknown, userDocumentId: string) {
    if (valor === undefined) return { omitido: true as const };
    if (valor === null || valor === "") return { id: null };
    if (valor === "yo") valor = userDocumentId;
    const equipo = await miembrosDelEquipo(strapi);
    if (typeof valor !== "string" || !equipo.some((m) => m.documentId === valor)) {
      return { error: "El responsable no es parte del equipo." };
    }
    const usuario = await strapi.db.query("plugin::users-permissions.user").findOne({
      where: { documentId: valor },
      select: ["id"],
    });
    return { id: usuario.id as number };
  }

  async function tareaVisible(documentId: unknown, doctor) {
    if (typeof documentId !== "string") return null;
    return strapi.db.query(UID).findOne({
      where: {
        $and: [{ documentId: { $eq: documentId } }, doctor ? { caso: filtroCasoDeDoctor(doctor) } : {}],
      },
      populate: POPULATE,
    });
  }

  return {
    // GET /tareas?estado=&responsable=yo|ninguno|<documentId>&caso=&vencidas=true&page=&pageSize=
    async find(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const doctor = await doctorDelUsuario(strapi, user.id);
      const { page, pageSize, offset } = paginacion(ctx.query);
      const q = ctx.query;

      const filtros: any[] = [];
      if (doctor) filtros.push({ caso: filtroCasoDeDoctor(doctor) });
      if (typeof q.caso === "string") filtros.push({ caso: { documentId: { $eq: q.caso } } });
      if (typeof q.estado === "string") {
        if (!(ESTADOS as readonly string[]).includes(q.estado)) return ctx.badRequest("estado inválido.");
        filtros.push({ estado: { $eq: q.estado } });
      }
      if (q.responsable === "yo") filtros.push({ responsable: { id: { $eq: user.id } } });
      else if (q.responsable === "ninguno") filtros.push({ responsable: { id: { $null: true } } });
      else if (typeof q.responsable === "string") filtros.push({ responsable: { documentId: { $eq: q.responsable } } });
      if (q.vencidas === "true") filtros.push({ vencimiento: { $lt: hoyLocal() } });
      const where = filtros.length ? { $and: filtros } : {};

      const [filas, total] = await Promise.all([
        strapi.db.query(UID).findMany({
          where,
          orderBy: [{ vencimiento: "asc" }, { id: "asc" }],
          offset,
          limit: pageSize,
          populate: POPULATE,
        }),
        strapi.db.query(UID).count({ where }),
      ]);
      ctx.body = {
        data: filas.map(dtoTarea),
        meta: { pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } },
      };
    },

    // POST /tareas — { data: { caso, titulo, responsable?, vencimiento?, opKey } }
    async create(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const data = ctx.request.body?.data ?? {};

      const titulo = typeof data.titulo === "string" ? data.titulo.trim() : "";
      if (titulo.length === 0 || titulo.length > MAX_TITULO) {
        return ctx.badRequest(`titulo es obligatorio y de máximo ${MAX_TITULO} caracteres.`);
      }
      if (data.vencimiento != null && !esFechaValida(data.vencimiento)) {
        return ctx.badRequest("vencimiento debe ser YYYY-MM-DD.");
      }
      if (typeof data.opKey !== "string" || !FORMATO_OPKEY.test(data.opKey)) {
        return ctx.badRequest("opKey inválido (8 a 200 caracteres: letras, números, : _ . -).");
      }

      const doctor = await doctorDelUsuario(strapi, user.id);
      const caso = await casoVisible(strapi, data.caso, doctor);
      if (!caso) return ctx.notFound("Caso no encontrado.");

      const responsable = await resolverResponsable(data.responsable, user.documentId);
      if ("error" in responsable) return ctx.badRequest(responsable.error);
      const responsableId = "id" in responsable ? responsable.id : null;
      const vencimiento = data.vencimiento ?? null;

      const mismaTarea = (fila) =>
        fila.caso?.documentId === caso.documentId &&
        fila.titulo === titulo &&
        (fila.vencimiento ?? null) === vencimiento &&
        (fila.responsable?.id ?? null) === responsableId &&
        fila.autor?.id === user.id;

      const previa = await strapi.db.query(UID).findOne({ where: { opKey: data.opKey }, populate: POPULATE });
      if (previa) {
        if (!mismaTarea(previa)) return conflicto(ctx, "La clave de operación ya se usó con otra tarea.");
        ctx.body = { data: dtoTarea(previa), meta: { duplicado: true } };
        return;
      }

      try {
        const creada = await strapi.documents(UID).create({
          data: {
            caso: caso.documentId,
            titulo,
            responsable: responsableId,
            vencimiento,
            estado: "pendiente",
            opKey: data.opKey,
            autor: user.id,
          } as any,
        });
        const fila = await strapi.db.query(UID).findOne({ where: { id: creada.id }, populate: POPULATE });
        ctx.status = 201;
        ctx.body = { data: dtoTarea(fila), meta: { duplicado: false } };
      } catch (error) {
        const ganadora = await strapi.db.query(UID).findOne({ where: { opKey: data.opKey }, populate: POPULATE });
        if (!ganadora) throw error;
        if (!mismaTarea(ganadora)) return conflicto(ctx, "La clave de operación ya se usó con otra tarea.");
        ctx.body = { data: dtoTarea(ganadora), meta: { duplicado: true } };
      }
    },

    // PUT /tareas/:id — { data: { estado?, titulo?, responsable?, vencimiento? } }
    async update(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const doctor = await doctorDelUsuario(strapi, user.id);
      const tarea = await tareaVisible(ctx.params.id, doctor);
      if (!tarea) return ctx.notFound("Tarea no encontrada.");

      const data = ctx.request.body?.data ?? {};
      const cambios: Record<string, unknown> = {};
      if (data.estado !== undefined) {
        if (!(ESTADOS as readonly string[]).includes(data.estado)) return ctx.badRequest("estado inválido.");
        cambios.estado = data.estado;
      }
      if (data.titulo !== undefined) {
        const titulo = typeof data.titulo === "string" ? data.titulo.trim() : "";
        if (titulo.length === 0 || titulo.length > MAX_TITULO) return ctx.badRequest("titulo inválido.");
        cambios.titulo = titulo;
      }
      if (data.vencimiento !== undefined) {
        if (data.vencimiento !== null && !esFechaValida(data.vencimiento)) {
          return ctx.badRequest("vencimiento debe ser YYYY-MM-DD.");
        }
        cambios.vencimiento = data.vencimiento;
      }
      const responsable = await resolverResponsable(data.responsable, user.documentId);
      if ("error" in responsable) return ctx.badRequest(responsable.error);
      if ("id" in responsable) cambios.responsable = responsable.id;
      if (Object.keys(cambios).length === 0) return ctx.badRequest("Nada que actualizar.");

      await strapi.documents(UID).update({ documentId: tarea.documentId, data: cambios as any });
      const fila = await strapi.db.query(UID).findOne({ where: { documentId: tarea.documentId }, populate: POPULATE });
      ctx.body = { data: dtoTarea(fila) };
    },
  };
});
