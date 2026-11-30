/**
 * Registros diarios del equipo y contexto individual (rutinas LOS).
 *
 * - GET  /registros/tipos          catálogo: qué preguntar según la actividad.
 * - POST /registros[?dryRun=true]  registra lo que hizo quien escribe (autor = JWT).
 * - GET  /registros                consulta por fecha, integrante, actividad y caso.
 * - GET  /operacion/mi-rutina      función, bloque de ahora, qué registrar y lo registrado hoy.
 *
 * Alcance de la consulta: cada quien ve los suyos; control (área o nivel) y
 * dirección ven los del equipo; lo marcado confidencial de otros solo quien ve
 * lo confidencial; un especialista solo los suyos.
 */

import { CAMPOS_USUARIO, FORMATO_FECHA, casoVisible, doctorDelUsuario, nombreDeUsuario } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { miRutina, perfilEquipo } from "../utils/mi-rutina";
import {
  CATALOGO_REGISTROS,
  RegistroInvalido,
  TIPOS_REGISTRO,
  dtoRegistro,
  opKeyRegistro,
  sinAcentos,
  textoParaBitacora,
  validarRegistro,
  veTodoElEquipo,
} from "../utils/registros";

const ACT = "api::actividad.actividad";
const USER = "plugin::users-permissions.user";
const DOC_ID = /^[a-z0-9]{20,32}$/;
const FOLIO = /^LYM-[A-Z0-9-]{4,40}$/i;
const DIAS_ATRAS = 7;

const POPULATE = { caso: { select: ["documentId", "caseNumber"] }, autor: { select: CAMPOS_USUARIO } };

/** Caso por folio o documentId, solo si el usuario lo ve. */
async function resolverCaso(strapi: any, valor: unknown, userId: number) {
  if (valor == null || valor === "") return { caso: null };
  if (typeof valor !== "string" || valor.length > 64) return { error: "Caso inválido." };
  const doctor = await doctorDelUsuario(strapi, userId);
  let documentId = valor.trim();
  if (FOLIO.test(documentId)) {
    const c = await strapi.db.query("api::case.case").findOne({ where: { caseNumber: { $eqi: documentId } }, select: ["documentId"] });
    if (!c) return { error: `No encontré el caso ${valor}.` };
    documentId = c.documentId;
  }
  const caso = await casoVisible(strapi, documentId, doctor);
  return caso ? { caso } : { error: `No encontré el caso ${valor}.` };
}

const norm = (s: string) => sinAcentos(s).toLowerCase().trim();

export default ({ strapi }) => ({
  async tipos(ctx) {
    if (!ctx.state.user) return ctx.unauthorized();
    ctx.body = { data: CATALOGO_REGISTROS };
  },

  async crear(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const d = ctx.request.body?.data ?? {};
    const dryRun = ctx.query.dryRun === "true" || ctx.query.dryRun === "1";
    let validacion;
    try {
      validacion = validarRegistro(d.tipo, d.campos);
    } catch (e: any) {
      if (e instanceof RegistroInvalido) return ctx.badRequest(e.message);
      throw e;
    }
    const cantidad = d.cantidad == null || d.cantidad === "" ? 1 : Number(d.cantidad);
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 999) return ctx.badRequest("cantidad debe ser un entero de 1 a 999.");
    const hoy = hoyLocal();
    const dia = d.fecha == null || d.fecha === "" ? hoy : String(d.fecha);
    if (!FORMATO_FECHA.test(dia) || dia > hoy || dia < sumarDias(hoy, -DIAS_ATRAS)) {
      return ctx.badRequest(`fecha debe ser AAAA-MM-DD entre ${sumarDias(hoy, -DIAS_ATRAS)} y ${hoy}.`);
    }
    const r = await resolverCaso(strapi, d.caso, user.id);
    if ("error" in r) return ctx.badRequest(r.error);
    const caso = r.caso;

    const opKey = opKeyRegistro(user.id, dia, d.tipo, validacion.datos, cantidad, caso?.documentId ?? null);
    const previa = await strapi.db.query(ACT).findOne({ where: { opKey }, select: ["id"] });
    if (dryRun) {
      ctx.body = { data: { ok: validacion.faltan.length === 0, faltan: validacion.faltan, duplicado: Boolean(previa) } };
      return;
    }
    if (validacion.faltan.length) {
      return ctx.badRequest(`Faltan datos: ${validacion.faltan.map((f) => f.etiqueta).join(", ")}.`, { faltan: validacion.faltan });
    }
    // Ya registrado (aunque lo haya escrito con otras mayúsculas o acentos): se devuelve el mismo.
    if (previa) {
      const fila = await strapi.db.query(ACT).findOne({ where: { opKey }, populate: POPULATE });
      ctx.body = { data: dtoRegistro(fila, nombreDeUsuario), meta: { duplicado: true } };
      return;
    }

    const { duplicado } = await strapi.service("api::actividad.actividad").registrar({
      casoDocumentId: caso?.documentId ?? null,
      autorId: user.id,
      tipo: "captura",
      // Si es confidencial, la bitácora del caso solo dice "Registro confidencial" (C2).
      texto: textoParaBitacora(d.tipo, validacion.datos, cantidad),
      cambios: null,
      opKey,
      tipoRegistro: d.tipo,
      datos: validacion.datos,
      cantidad,
      dia,
    });
    const fila = await strapi.db.query(ACT).findOne({ where: { opKey }, populate: POPULATE });
    ctx.body = { data: dtoRegistro(fila, nombreDeUsuario), ...(duplicado ? { meta: { duplicado: true } } : {}) };
  },

  async listar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const q = ctx.query ?? {};
    const hoy = hoyLocal();
    const hasta = typeof q.hasta === "string" && q.hasta ? q.hasta : hoy;
    const desde = typeof q.desde === "string" && q.desde ? q.desde : sumarDias(hasta, -6);
    if (!FORMATO_FECHA.test(desde) || !FORMATO_FECHA.test(hasta) || desde > hasta) return ctx.badRequest("desde y hasta: AAAA-MM-DD, desde antes que hasta.");
    if (sumarDias(desde, 366) < hasta) return ctx.badRequest("El rango máximo es de un año.");
    const limit = Math.min(500, Math.max(1, Number(q.limit) || 200));

    const [perfil, doctor] = await Promise.all([perfilEquipo(strapi, user.id), doctorDelUsuario(strapi, user.id)]);
    const todos = !doctor && veTodoElEquipo(perfil);

    const filtros: any[] = [{ tipoRegistro: { $notNull: true } }, { dia: { $gte: desde } }, { dia: { $lte: hasta } }];
    if (typeof q.tipo === "string" && q.tipo) {
      if (!(TIPOS_REGISTRO as readonly string[]).includes(q.tipo)) return ctx.badRequest(`tipo debe ser uno de: ${TIPOS_REGISTRO.join(", ")}.`);
      filtros.push({ tipoRegistro: { $eq: q.tipo } });
    }
    if (typeof q.caso === "string" && q.caso) {
      const r = await resolverCaso(strapi, q.caso, user.id);
      if ("error" in r) return ctx.badRequest(r.error);
      filtros.push({ caso: { documentId: { $eq: r.caso!.documentId } } });
    }

    // Persona: "yo", documentId o nombre (sin acentos). Sin permiso, solo uno mismo.
    let personaId: number | null = todos ? null : user.id;
    if (typeof q.persona === "string" && q.persona.trim()) {
      const p = q.persona.trim();
      let id: number | null = null;
      if (p === "yo") id = user.id;
      else if (DOC_ID.test(p)) id = (await strapi.db.query(USER).findOne({ where: { documentId: p }, select: ["id"] }))?.id ?? null;
      else {
        const buscado = norm(p);
        const candidatos = await strapi.db.query(USER).findMany({
          where: { $or: [{ nivelEquipo: { $notNull: true } }, { horasJornada: { $notNull: true } }, { areasTrabajo: { $notNull: true } }] },
          select: CAMPOS_USUARIO,
          limit: 500,
        });
        const hallados = candidatos.filter((u: any) => {
          const nombre = norm(nombreDeUsuario(u));
          return nombre === buscado || nombre.split(" ").includes(buscado) || norm(u.username ?? "") === buscado || nombre.startsWith(`${buscado} `);
        });
        if (hallados.length > 1) return ctx.badRequest(`Hay varias personas con "${p}": ${hallados.map(nombreDeUsuario).join(", ")}.`);
        id = hallados[0]?.id ?? null;
      }
      if (id == null) return ctx.badRequest(`No encontré a "${p}" en el equipo.`);
      if (!todos && id !== user.id) return ctx.forbidden("Solo ves tus propios registros.");
      personaId = id;
    }
    if (personaId != null) filtros.push({ autor: { id: { $eq: personaId } } });

    const filas = await strapi.db.query(ACT).findMany({
      where: { $and: filtros },
      orderBy: [{ dia: "desc" }, { fecha: "desc" }, { id: "desc" }],
      limit: limit + 200,
      populate: POPULATE,
    });
    // Lo confidencial de otros, solo para quien ve lo confidencial (filtro en memoria: es JSON).
    const visibles = filas.filter((f: any) => f.autor?.id === user.id || perfil.veConfidencial || f.datos?.confidencial !== true).slice(0, limit);
    const data = visibles.map((f: any) => dtoRegistro(f, nombreDeUsuario));
    const porTipo: Record<string, number> = {};
    const porPersona: Record<string, number> = {};
    for (const r of data) {
      porTipo[r.tipo] = (porTipo[r.tipo] ?? 0) + (r.cantidad ?? 1);
      if (r.persona) porPersona[r.persona] = (porPersona[r.persona] ?? 0) + 1;
    }
    ctx.body = { data, meta: { total: data.length, desde, hasta, porTipo, porPersona, alcance: todos ? "equipo" : "propios" } };
  },

  async miRutina(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    ctx.body = { data: await miRutina(strapi, user.id) };
  },
});
