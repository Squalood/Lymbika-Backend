/**
 * entrega controller — lo que el agente entregó a cada persona.
 *
 * - GET  /entregas?fecha=&tipo=          solo las propias (destinatario = JWT).
 * - POST /entregas/:id/respuesta         respuesta a la pregunta de seguimiento
 *   (encargo LOS 10): se guarda en la entrega, va a la bitácora de cada caso
 *   mencionado y actualiza las tareas que la persona indique (solo las suyas).
 */

import { factories } from "@strapi/strapi";
import { esFechaValida } from "../../case/utils/alcance";
import { miembroPorId } from "../../operacion/utils/equipo";
import { SIN_AVISOS_MEDICO } from "../utils/avisos-medico";

const UID = "api::entrega.entrega";
const TIPOS = ["manana", "brief", "excepciones", "reporte_dia", "pregunta", "supervision", "planeacion", "wbr", "alerta", "cierre", "recordatorio", "vencidos", "mejoras", "plan", "reparto", "propuestas", "resumen_dia", "vigia", "grupo", "tablero"];
const ESTADOS_RESPUESTA = ["en_curso", "bloqueada", "hecha"];

const dto = (e: any) => ({
  documentId: e.documentId,
  tipo: e.tipo,
  fecha: e.fecha,
  titulo: e.titulo,
  contenido: e.contenido,
  correo: e.correo,
  respuesta: e.respuesta ?? null,
  respondidaEn: e.respondidaEn ?? null,
  createdAt: e.createdAt,
});

export default factories.createCoreController(UID, ({ strapi }) => ({
  async mias(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    // Los avisos del médico tienen su propia ruta (/avisos-medico): aquí nunca salen.
    const filtros: any[] = [{ destinatario: { id: { $eq: user.id } } }, SIN_AVISOS_MEDICO];
    if (ctx.query.fecha !== undefined) {
      if (!esFechaValida(ctx.query.fecha)) return ctx.badRequest("fecha debe ser YYYY-MM-DD.");
      filtros.push({ fecha: { $eq: ctx.query.fecha } });
    }
    if (typeof ctx.query.tipo === "string") {
      const tipos = ctx.query.tipo.split(",");
      if (!tipos.every((t) => TIPOS.includes(t))) return ctx.badRequest("tipo inválido.");
      filtros.push({ tipo: { $in: tipos } });
    }
    const filas = await strapi.db.query(UID).findMany({ where: { $and: filtros }, orderBy: [{ createdAt: "desc" }], limit: 30 });
    ctx.body = { data: filas.map(dto) };
  },

  async responder(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const entrega = await strapi.db.query(UID).findOne({
      where: { documentId: ctx.params.id, destinatario: { id: user.id } },
    });
    if (!entrega) return ctx.notFound("Entrega no encontrada.");
    const data = ctx.request.body?.data ?? {};
    const texto = typeof data.texto === "string" ? data.texto.trim().slice(0, 4000) : "";
    if (!texto) return ctx.badRequest("texto es obligatorio.");
    const perfil = await miembroPorId(strapi, user.id);
    const marca = Date.now();

    // Tareas que la persona actualiza con su respuesta: solo las suyas.
    const actualizadas: string[] = [];
    const casos = new Set<string>();
    for (const t of Array.isArray(data.tareas) ? data.tareas.slice(0, 20) : []) {
      const fila = await strapi.db.query("api::tarea.tarea").findOne({
        where: { documentId: t?.documentId, responsable: { id: user.id } },
        populate: { caso: { select: ["documentId"] } },
      });
      if (!fila || (fila.confidencial && !perfil?.veConfidencial)) continue;
      const cambios: Record<string, unknown> = {};
      const motivo = typeof t.motivo === "string" ? t.motivo.trim().slice(0, 1000) : "";
      if (t.estado !== undefined) {
        if (!ESTADOS_RESPUESTA.includes(t.estado)) return ctx.badRequest("estado de tarea inválido.");
        if (t.estado === "bloqueada" && !motivo) return ctx.badRequest("Para bloquear una tarea indica qué la bloquea.");
        cambios.estado = t.estado;
        if (motivo) cambios.motivo = motivo;
        cambios.bloqueadaDesde = t.estado === "bloqueada" ? (fila.bloqueadaDesde ?? new Date().toISOString()) : null;
        cambios.completadaEn = t.estado === "hecha" ? new Date().toISOString() : null;
      }
      if (typeof t.evidencia === "string" && t.evidencia.trim()) cambios.evidencia = t.evidencia.trim().slice(0, 2000);
      if (!Object.keys(cambios).length) continue;
      await strapi.documents("api::tarea.tarea").update({ documentId: fila.documentId, data: cambios as any });
      actualizadas.push(fila.documentId);
      if (fila.caso?.documentId && !fila.confidencial) casos.add(fila.caso.documentId);
    }
    // Casos mencionados en la pregunta (sin confidenciales: esos no llevan caso en el texto).
    for (const i of entrega.contenido?.items ?? []) if (i?.caso) casos.add(i.caso);

    for (const caso of casos) {
      try {
        await strapi.service("api::actividad.actividad").registrar({
          casoDocumentId: caso,
          autorId: user.id,
          tipo: "nota",
          texto: `Respuesta al seguimiento (${entrega.fecha}): ${texto}`.slice(0, 4000),
          opKey: `respuesta:${entrega.documentId}:${caso}:${marca}`,
        });
      } catch (error) {
        strapi.log.error(`[entrega] bitácora de respuesta: ${error.message}`);
      }
    }
    await strapi.documents(UID).update({
      documentId: entrega.documentId,
      data: { respuesta: texto, respondidaEn: new Date().toISOString() } as any,
    });
    ctx.body = { data: { documentId: entrega.documentId, tareasActualizadas: actualizadas, casosEnBitacora: casos.size } };
  },
}));
