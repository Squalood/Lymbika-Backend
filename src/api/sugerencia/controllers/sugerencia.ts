/**
 * sugerencia controller — mejoras y fallas que reporta el equipo.
 *
 * - POST /sugerencias   { data: { texto, tipo?, pagina? } }. El autor es el
 *   usuario del JWT y el estado nace "nueva": cualquier otro campo del body se
 *   descarta (mismo criterio que `review` y `order`).
 * - GET  /sugerencias?estado=   solo técnico, dirección o quien tiene
 *   `veConfidencial` (son quienes deciden qué se hace).
 *
 * El aviso por correo nunca lanza: la sugerencia ya quedó guardada.
 */

import { factories } from "@strapi/strapi";
import { CAMPOS_USUARIO, miembro } from "../../case/utils/alcance";
import { miembroPorId } from "../../operacion/utils/equipo";
import { notificarSugerencia } from "../utils/notificar-sugerencia";

const UID = "api::sugerencia.sugerencia";
const TIPOS = ["idea", "error", "otro"];
const ESTADOS = ["nueva", "revisada", "hecha"];
const MAX_TEXTO = 2000;
const MAX_PAGINA = 200;
// Lo que puede revisar la lista completa.
const NIVELES_QUE_LEEN = ["tecnico", "direccion"];

const dto = (s: any) => ({
  documentId: s.documentId,
  texto: s.texto,
  tipo: s.tipo,
  estado: s.estado,
  pagina: s.pagina ?? null,
  autor: miembro(s.autor),
  createdAt: s.createdAt,
});

export default factories.createCoreController(UID, ({ strapi }) => ({
  async crear(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const data = ctx.request.body?.data ?? {};

    const texto = typeof data.texto === "string" ? data.texto.trim() : "";
    if (!texto) return ctx.badRequest("texto es obligatorio.");
    if (texto.length > MAX_TEXTO) return ctx.badRequest(`texto admite máximo ${MAX_TEXTO} caracteres.`);

    const tipo = data.tipo ?? "idea";
    if (!TIPOS.includes(tipo)) return ctx.badRequest("tipo debe ser idea, error u otro.");

    // Solo una ruta interna ("/dashboard/asistente"), sin query ni dominio.
    let pagina: string | null = null;
    if (typeof data.pagina === "string" && data.pagina.trim()) {
      const p = data.pagina.trim().split(/[?#]/)[0];
      if (!p.startsWith("/") || p.startsWith("//")) return ctx.badRequest("pagina debe ser una ruta que empiece con /.");
      pagina = p.slice(0, MAX_PAGINA);
    }

    const creada = await strapi.db.query(UID).create({
      data: { texto, tipo, pagina, estado: "nueva", autor: user.id },
      populate: { autor: { select: CAMPOS_USUARIO } },
    });

    await notificarSugerencia(strapi, { tipo, pagina, texto, autor: user.username ?? user.email ?? `#${user.id}` });

    ctx.status = 201;
    ctx.body = { data: dto(creada) };
  },

  async listar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const perfil = await miembroPorId(strapi, user.id);
    if (!perfil || !(perfil.veConfidencial || NIVELES_QUE_LEEN.includes(perfil.nivel))) {
      return ctx.forbidden("Solo técnico o dirección revisan las sugerencias.");
    }

    const where: any = {};
    if (ctx.query.estado !== undefined) {
      const estado = String(ctx.query.estado);
      if (!ESTADOS.includes(estado)) return ctx.badRequest("estado inválido.");
      where.estado = estado;
    }
    const filas = await strapi.db.query(UID).findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      limit: 200,
      populate: { autor: { select: CAMPOS_USUARIO } },
    });
    ctx.body = { data: filas.map(dto) };
  },
}));
