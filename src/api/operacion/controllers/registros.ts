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

import { CAMPOS_USUARIO, FORMATO_FECHA, casoVisible, esFechaValida, doctorDelUsuario, nombreDeUsuario } from "../../case/utils/alcance";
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

const norm = (s: string) => sinAcentos(s).toLowerCase().trim().replace(/\s+/g, " ");

const DOCTOR = "api::doctor.doctor";

function conflicto(ctx: any) {
  ctx.status = 409;
  ctx.body = { error: { message: "El registro cambió o requiere revisión. Vuelve a preparar la consulta antes de guardarla." } };
}

/** Registra el resultado de una consulta, sin agendar ni modificar el caso. */
async function consultaRealizada(strapi: any, ctx: any, d: any, userId: number, dryRun: boolean, campos: ReturnType<typeof validarRegistro>) {
  const faltan: Array<{ clave: string; etiqueta: string }> = [];
  if (!d.caso) faltan.push({ clave: "caso", etiqueta: "Folio del paciente" });
  if (!d.fecha) faltan.push({ clave: "fecha", etiqueta: "Fecha en que se realizó la consulta" });
  if (!campos.datos.medico) faltan.push({ clave: "medico", etiqueta: "Nombre completo del especialista" });
  const pedir = () => {
    if (!dryRun) return ctx.badRequest("Faltan datos para registrar la consulta.", { faltan });
    ctx.body = { data: { ok: false, faltan } };
  };
  if (faltan.length) return pedir();
  if (!esFechaValida(d.fecha) || d.fecha > hoyLocal()) return ctx.badRequest("Indica la fecha real de la consulta, sin usar una fecha futura.");
  if (d.cantidad != null && Number(d.cantidad) !== 1) return ctx.badRequest("Registra una consulta individual a la vez.");

  const r = await resolverCaso(strapi, d.caso, userId);
  if ("error" in r || !r.caso) return ctx.badRequest("No encontré un caso visible con ese folio.");
  const caso = r.caso;
  const nombreMedico = norm(String(campos.datos.medico));
  if (d.medicoId != null && (typeof d.medicoId !== "string" || !DOC_ID.test(d.medicoId))) return ctx.badRequest("Identificador de médico inválido.");
  const doctores = await strapi.db.query(DOCTOR).findMany({
    where: { publishedAt: { $notNull: true }, ...(d.medicoId ? { documentId: d.medicoId } : {}) },
    select: ["documentId", "doctorName"],
    populate: { services: { select: ["serviceName"] } },
  });
  const candidatos = doctores.filter((doctor: any) => norm(doctor.doctorName ?? "") === nombreMedico);
  if (candidatos.length !== 1) {
    faltan.push({ clave: "medico", etiqueta: candidatos.length ? "Médico inequívoco del catálogo (confirma su ficha o especialidad)" : "Nombre completo del especialista tal como aparece en el catálogo" });
    return pedir();
  }
  const medico = candidatos[0];
  const asignado = await doctorDelUsuario(strapi, userId);
  if (asignado && asignado.documentId !== medico.documentId) return ctx.forbidden("Solo puedes registrar tus propias consultas.");

  const registros = strapi.db.query(ACT);
  const filas = await registros.findMany({
    where: { caso: { id: caso.id }, tipoRegistro: "consulta", dia: d.fecha, cantidad: 1 },
    populate: POPULATE,
  });
  const coincidencias = filas.filter((fila: any) =>
    fila.datos?.medicoId ? fila.datos.medicoId === medico.documentId : norm(fila.datos?.medico ?? "") === nombreMedico,
  );
  if (coincidencias.length > 1 || coincidencias.some((fila: any) => fila.autor?.id !== userId)) return conflicto(ctx);
  const previa = coincidencias[0];
  const especialidades = (medico.services ?? []).map((s: any) => s.serviceName).filter(Boolean) as string[];
  const solicitada = campos.datos.especialidad || previa?.datos?.especialidad;
  const especialidad = solicitada
    ? (especialidades.length ? especialidades.find((s) => norm(s) === norm(String(solicitada))) : solicitada)
    : (especialidades.length === 1 ? especialidades[0] : null);
  const datosCaso = await strapi.db.query("api::case.case").findOne({
    where: { id: caso.id }, select: ["originDetail", "originType", "channel"],
  });
  const origen = previa?.datos?.origen || campos.datos.origen || datosCaso?.originDetail || datosCaso?.originType || datosCaso?.channel;
  if (!especialidad) faltan.push({ clave: "especialidad", etiqueta: "Especialidad de la consulta" + (especialidades.length ? ` (${especialidades.join(", ")})` : "") });
  if (!origen) faltan.push({ clave: "origen", etiqueta: "Origen de la consulta" });
  if (faltan.length) return pedir();

  const duplicado = previa?.datos?.estado === "realizada";
  if (duplicado && norm(previa.datos.especialidad ?? "") !== norm(String(especialidad))) return conflicto(ctx);
  const revision = previa ? `${previa.documentId}:${previa.updatedAt}` : "nueva";
  const datos = { ...previa?.datos, ...campos.datos, estado: "realizada", medico: medico.doctorName, medicoId: medico.documentId, especialidad, origen };
  if (dryRun) {
    ctx.body = { data: { ok: true, faltan, duplicado, revision, folio: caso.caseNumber, casoDocumentId: caso.documentId, dia: d.fecha, campos: datos, actual: previa?.datos?.estado ?? null } };
    return;
  }
  if (duplicado) {
    ctx.body = { data: dtoRegistro(previa, nombreDeUsuario), meta: { duplicado: true } };
    return;
  }
  if (d.revision !== revision) return conflicto(ctx);

  // Igual que el resto de los registros: lo confidencial no se copia a la bitácora del caso (C2).
  const texto = textoParaBitacora("consulta", datos, 1);
  if (previa) {
    const actualizado = new Date().toISOString();
    const cambio = await registros.updateMany({
      where: { id: previa.id, updatedAt: previa.updatedAt },
      data: {
        datos, texto, updatedAt: actualizado,
        cambios: { ...previa.cambios, estadoConsulta: { de: previa.datos?.estado ?? null, a: "realizada", fecha: actualizado } },
      },
    });
    if (cambio.count !== 1) return conflicto(ctx);
  } else {
    const opKey = `consulta:${caso.documentId}:${medico.documentId}:${d.fecha}`;
    try {
      const { duplicado: repetido } = await strapi.service("api::actividad.actividad").registrar({
        casoDocumentId: caso.documentId, autorId: userId, tipo: "captura", texto, opKey,
        tipoRegistro: "consulta", datos, cantidad: 1, dia: d.fecha,
      });
      const fila = await registros.findOne({ where: { opKey }, populate: POPULATE });
      ctx.body = { data: dtoRegistro(fila, nombreDeUsuario), ...(repetido ? { meta: { duplicado: true } } : {}) };
    } catch (error) {
      if (await registros.findOne({ where: { opKey }, select: ["id"] })) return conflicto(ctx);
      throw error;
    }
    return;
  }
  const fila = await registros.findOne({ where: { id: previa.id }, populate: POPULATE });
  ctx.body = { data: dtoRegistro(fila, nombreDeUsuario) };
}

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
    if (d.tipo === "consulta" && (d.retrospectiva === true || (d.caso && validacion.datos.estado === "realizada"))) {
      return consultaRealizada(strapi, ctx, d, user.id, dryRun, validacion);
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
      ctx.body = { data: { ok: validacion.faltan.length === 0, faltan: validacion.faltan, duplicado: Boolean(previa), dia, folio: caso?.caseNumber ?? null, casoDocumentId: caso?.documentId ?? null } };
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
    const limit = Math.min(500, Math.max(1, Math.floor(Number(q.limit)) || 200));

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

    const medico = typeof q.medico === "string" ? norm(q.medico) : "";
    const especialidad = typeof q.especialidad === "string" ? norm(q.especialidad) : "";
    const visibles: any[] = [];
    const lote = 500;
    for (let offset = 0; visibles.length < limit; offset += lote) {
      const filas = await strapi.db.query(ACT).findMany({
        where: { $and: filtros },
        orderBy: [{ dia: "desc" }, { fecha: "desc" }, { id: "desc" }],
        limit: lote,
        offset,
        populate: POPULATE,
      });
      for (const f of filas) {
        if (f.autor?.id !== user.id && !perfil.veConfidencial && f.datos?.confidencial === true) continue;
        if (medico && norm(f.datos?.medico ?? "") !== medico && f.datos?.medicoId !== q.medico) continue;
        if (especialidad && norm(f.datos?.especialidad ?? "") !== especialidad) continue;
        visibles.push(f);
        if (visibles.length === limit) break;
      }
      if (filas.length < lote) break;
    }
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
