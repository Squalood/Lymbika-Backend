/**
 * operacion controller (sin content type) — encargo LOS.
 *
 * - POST /operacion/rutinas/:rutina   disparo manual (prueba o recuperación).
 * - GET  /operacion/hoy               panel "Hoy" del usuario del JWT.
 * - GET  /operacion/equipo/carga      capacidad y carga por persona.
 * - GET  /operacion/equipo?area=      directorio: quién hace qué, horario y si está disponible ahora.
 * - POST /operacion/alertas           urgencia clínica: alerta inmediata.
 * - POST /operacion/escalar           bloqueo / decisión clínica / dirección.
 * - GET  /reportes/cirugias           contar_cirugias(desde, hasta).
 *
 * Identidad siempre del JWT. El especialista solo cuenta las cirugías de sus
 * casos. Lo confidencial nunca sale hacia quien no lo ve.
 */

import { FORMATO_OPKEY, casoVisible, doctorDelUsuario, esFechaValida, filtroCasoDeDoctor } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { alertarUrgencia, escalar, type TipoEscalamiento } from "../utils/alertas";
import { contarCirugias } from "../utils/cirugias";
import { cargarEquipo, dentroDeHorario, miembroPorId } from "../utils/equipo";
import { AREAS } from "../utils/tipos";
import { RUTINAS, type Rutina, ejecutarRutina } from "../utils/reloj";
import { capacidadEquipo } from "../utils/rutinas";
import { cargarSnapshot } from "../utils/snapshot";

const ESCALAMIENTOS: TipoEscalamiento[] = ["operativo", "clinico", "direccion", "urgencia", "contacto"];
const MAX_DIAS = 400;

/** Pueden disparar rutinas a mano: control, datos/técnico y dirección. */
const puedeDisparar = (m: any) =>
  Boolean(m) && (m.areas.includes("control") || ["tecnico", "direccion", "direccion_medica"].includes(m.nivel));

export default {
  /** Directorio para "¿a quién acudo?". Solo para el equipo; sin carga ni datos internos de jornada. */
  async equipo(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    // Directorio: lo consulta cualquiera con `case.find` (lo exige la ruta),
    // tenga o no su jornada capturada. Solo lista a quien sí la tiene.
    const area = typeof ctx.query.area === "string" ? ctx.query.area : null;
    if (area && !(AREAS as readonly string[]).includes(area)) return ctx.badRequest("area inválida.");
    const ahora = new Date();
    const todos = await cargarEquipo(strapi);
    const equipo = todos.filter((m) => !area || (m.areas as string[]).includes(area));
    ctx.body = {
      data: equipo.map((m) => ({
        nombre: m.nombre,
        email: m.email,
        areas: m.areas,
        nivel: m.nivel,
        horario: m.horasJornada > 0 ? `${m.inicio}–${m.fin}` : null,
        disponibleAhora: m.horasJornada > 0 ? dentroDeHorario(m, ahora) : null,
        whatsapp: m.whatsapp,
      })),
      meta: {
        fuente: "Perfil de cada integrante (Strapi › Usuario).",
        ...(todos.length
          ? {}
          : { aviso: "Nadie tiene su jornada capturada: en el admin, Usuario › horasJornada, areasTrabajo y nivelEquipo de cada integrante." }),
      },
    };
  },

  async rutina(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!puedeDisparar(m)) return ctx.forbidden("Solo control, datos o dirección disparan rutinas a mano.");
    const rutina = ctx.params.rutina as Rutina;
    if (!(RUTINAS as readonly string[]).includes(rutina)) return ctx.badRequest(`rutina inválida (${RUTINAS.join(", ")}).`);
    const body = ctx.request.body ?? {};
    let ahora: Date | undefined;
    if (body.ahora !== undefined) {
      // Simular la hora solo fuera de producción (pruebas de horario).
      if (process.env.NODE_ENV === "production") return ctx.badRequest("ahora no se acepta en producción.");
      ahora = new Date(body.ahora);
      if (Number.isNaN(ahora.getTime())) return ctx.badRequest("ahora inválido.");
    }
    let soloUserId: number | null = null;
    if (typeof body.destinatario === "string") {
      const u = await strapi.db.query("plugin::users-permissions.user").findOne({ where: { documentId: body.destinatario }, select: ["id"] });
      if (!u) return ctx.badRequest("destinatario no encontrado.");
      soloUserId = u.id;
    }
    const r = await ejecutarRutina(strapi, rutina, {
      ahora,
      forzar: body.forzar !== false,
      repetir: body.repetir === true,
      soloUserId,
    });
    ctx.body = { data: r };
  },

  async hoy(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const hoy = hoyLocal();
    const m = await miembroPorId(strapi, user.id);
    const ve = Boolean(m?.veConfidencial);
    const doctor = await doctorDelUsuario(strapi, user.id);
    const filtros: any[] = [
      { responsable: { id: { $eq: user.id } } },
      { estado: { $in: ["pendiente", "en_curso", "bloqueada"] } },
      { $or: [{ vencimiento: { $lte: hoy } }, { vencimiento: { $null: true } }, { aceptacion: "pendiente_aceptacion" }] },
    ];
    if (!ve) filtros.push({ confidencial: { $ne: true } });
    if (doctor) filtros.push({ caso: filtroCasoDeDoctor(doctor) });
    const [tareas, entregas] = await Promise.all([
      strapi.db.query("api::tarea.tarea").findMany({
        where: { $and: filtros },
        orderBy: [{ vencimiento: "asc" }, { id: "asc" }],
        limit: 50,
        select: ["documentId", "titulo", "estado", "prioridad", "vencimiento", "aceptacion", "tipoTrabajo", "confidencial"],
        populate: { caso: { select: ["documentId", "caseNumber"] } },
      }),
      strapi.db.query("api::entrega.entrega").findMany({
        where: { destinatario: { id: user.id }, fecha: { $gte: sumarDias(hoy, -6) } },
        orderBy: [{ createdAt: "desc" }],
        limit: 20,
        select: ["documentId", "tipo", "fecha", "titulo", "contenido", "respondidaEn", "createdAt"],
      }),
    ]);
    const dto = (t: any) => ({
      documentId: t.documentId,
      titulo: t.titulo,
      estado: t.estado,
      prioridad: t.prioridad,
      vencimiento: t.vencimiento,
      aceptacion: t.aceptacion,
      tipoTrabajo: t.tipoTrabajo,
      confidencial: Boolean(t.confidencial),
      caso: t.caso ? { documentId: t.caso.documentId, caseNumber: t.caso.caseNumber } : null,
    });
    const ultimoBrief = entregas.find((e: any) => e.tipo === "brief") ?? null;
    ctx.body = {
      data: {
        fecha: hoy,
        persona: m ? { nombre: m.nombre, horario: `${m.inicio}–${m.fin}`, areas: m.areas, nivel: m.nivel, veConfidencial: ve } : null,
        vencidas: tareas.filter((t: any) => t.vencimiento && t.vencimiento < hoy).map(dto),
        hoy: tareas.filter((t: any) => !t.vencimiento || t.vencimiento >= hoy).map(dto),
        porAceptar: tareas.filter((t: any) => t.aceptacion === "pendiente_aceptacion").map(dto),
        ultimoBrief,
        preguntasSinResponder: entregas.filter((e: any) => e.tipo === "pregunta" && !e.respondidaEn && e.fecha === hoy),
        entregas: entregas.map((e: any) => ({ documentId: e.documentId, tipo: e.tipo, fecha: e.fecha, titulo: e.titulo, respondida: Boolean(e.respondidaEn) })),
      },
    };
  },

  async carga(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!m) return ctx.forbidden("Solo el equipo de operación.");
    const hoy = hoyLocal();
    const [equipo, s] = await Promise.all([cargarEquipo(strapi), cargarSnapshot(strapi, hoy)]);
    ctx.body = { data: { fecha: hoy, capacidad: capacidadEquipo(equipo, s, hoy), fuente: "Perfil de jornada y tareas abiertas vencidas o de hoy." } };
  },

  async alerta(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const data = ctx.request.body?.data ?? {};
    const fuente = typeof data.fuente === "string" ? data.fuente.slice(0, 60) : "asistente";
    let casoDocumentId: string | null = null;
    if (data.caso != null) {
      const doctor = await doctorDelUsuario(strapi, user.id);
      const caso = await casoVisible(strapi, data.caso, doctor);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      casoDocumentId = caso.documentId;
    }
    const marca = typeof data.opKey === "string" && FORMATO_OPKEY.test(data.opKey) ? data.opKey : undefined;
    const r = await alertarUrgencia(strapi, { casoDocumentId, fuente, marca });
    ctx.body = { data: { folio: r.folio, notificados: r.notificados, tarea: r.tarea?.documentId ?? null } };
  },

  async escalar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const data = ctx.request.body?.data ?? {};
    if (!ESCALAMIENTOS.includes(data.tipo)) return ctx.badRequest(`tipo inválido (${ESCALAMIENTOS.join(", ")}).`);
    const motivo = typeof data.motivo === "string" ? data.motivo.trim() : "";
    if (!motivo) return ctx.badRequest("motivo es obligatorio.");
    if (typeof data.opKey !== "string" || !FORMATO_OPKEY.test(data.opKey)) return ctx.badRequest("opKey inválido.");
    const doctor = await doctorDelUsuario(strapi, user.id);
    if (data.caso != null && !(await casoVisible(strapi, data.caso, doctor))) return ctx.notFound("Caso no encontrado.");
    if (data.tarea != null) {
      const m = await miembroPorId(strapi, user.id);
      const t = await strapi.db.query("api::tarea.tarea").findOne({ where: { documentId: data.tarea }, select: ["confidencial"] });
      if (!t || (t.confidencial && !m?.veConfidencial)) return ctx.notFound("Tarea no encontrada.");
    }
    const r: any = await escalar(strapi, {
      tipo: data.tipo,
      tareaDocumentId: data.tarea ?? null,
      casoDocumentId: data.caso ?? null,
      motivo,
      autorId: user.id,
      opKey: data.opKey,
    });
    if (r.error) return ctx.notFound("Tarea no encontrada.");
    if (r.contacto) {
      ctx.body = { data: { tipo: "contacto", tarea: r.contacto.tarea.documentId, folio: r.contacto.folio, destino: r.contacto.destino } };
      return;
    }
    ctx.body = { data: r.urgencia ? { tipo: "urgencia", folio: r.urgencia.folio, notificados: r.urgencia.notificados } : { tipo: data.tipo, tarea: r.tarea.documentId, destino: r.destino } };
  },

  async cirugias(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const hoy = hoyLocal();
    const desde = ctx.query.desde ?? sumarDias(hoy, -30);
    const hasta = ctx.query.hasta ?? hoy;
    if (!esFechaValida(desde) || !esFechaValida(hasta) || desde > hasta) return ctx.badRequest("desde/hasta deben ser YYYY-MM-DD y desde <= hasta.");
    if (desde < sumarDias(hasta, -MAX_DIAS)) return ctx.badRequest(`Rango máximo: ${MAX_DIAS} días.`);
    const doctor = await doctorDelUsuario(strapi, user.id);
    ctx.body = { data: await contarCirugias(strapi, desde, hasta, doctor ? filtroCasoDeDoctor(doctor) : null) };
  },
};
