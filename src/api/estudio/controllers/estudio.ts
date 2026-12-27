/**
 * estudio controller
 *
 * Registra el estado de los estudios de un caso (solicitado, agendado,
 * realizado, resultado recibido, cancelado), su laboratorio o proveedor,
 * fecha prometida, responsable (por defecto, quien atiende el área de
 * cotizaciones y estudios) y costo si se conoce.
 *
 * Nunca guarda ni expone el contenido clínico del resultado: no hay campo
 * para eso a propósito. `laboratorio` apunta al catálogo existente (que hoy es
 * de laboratorios farmacéuticos); para un laboratorio clínico que no esté ahí
 * se usa `proveedor` (texto).
 */

import { factories } from "@strapi/strapi";
import { quitarListo } from "../../paquete-cirugia/utils/listo";
import { paquetesActivos } from "../../paquete-cirugia/utils/activo";
import {
  CAMPOS_USUARIO,
  FORMATO_OPKEY,
  casoVisible,
  doctorDelUsuario,
  esFechaValida,
  filtroCasoDeDoctor,
  miembro,
  paginacion,
} from "../../case/utils/alcance";
import { hoyLocal } from "../../case/utils/fechas";
import { cargarEquipo } from "../../operacion/utils/equipo";

const UID = "api::estudio.estudio";
const ESTADOS = ["solicitado", "agendado", "realizado", "resultado_recibido", "cancelado"];
const SIN_RESULTADO = ["solicitado", "agendado", "realizado"];

const POPULATE = {
  caso: { select: ["documentId", "caseNumber", "surgeryDate"] },
  laboratorio: { select: ["documentId", "name"] },
  responsable: { select: CAMPOS_USUARIO },
};

export function dtoEstudio(f) {
  if (!f) return null;
  return {
    documentId: f.documentId,
    tipo: f.tipo,
    estado: f.estado,
    laboratorio: f.laboratorio ? { documentId: f.laboratorio.documentId, nombre: f.laboratorio.name } : null,
    proveedor: f.proveedor ?? null,
    fechaPrometida: f.fechaPrometida ?? null,
    fechaResultado: f.fechaResultado ?? null,
    costo: f.costo != null ? Number(f.costo) : null,
    requeridoParaCirugia: f.requeridoParaCirugia !== false,
    caso: f.caso ? { documentId: f.caso.documentId, caseNumber: f.caso.caseNumber } : null,
    responsable: miembro(f.responsable),
    opKey: f.opKey,
  };
}

export default factories.createCoreController(UID, ({ strapi }) => {
  /** Laboratorio del catálogo por documentId o por nombre exacto (sin acentos/mayúsculas). */
  async function resolverLaboratorio(valor: unknown) {
    if (typeof valor !== "string" || !valor.trim()) return null;
    const lab = await strapi.db.query("api::laboratorio.laboratorio").findOne({
      where: { $or: [{ documentId: valor }, { name: { $eqi: valor.trim() } }] },
      select: ["documentId"],
    });
    return lab?.documentId ?? null;
  }

  async function responsablePorDefecto() {
    const equipo = await cargarEquipo(strapi);
    return equipo.find((m) => m.areas.includes("cotizaciones"))?.id ?? null;
  }

  return {
    // GET /estudios?caso=&estado=&responsable=yo&pendientes=true&vencidos=true
    async find(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const doctor = await doctorDelUsuario(strapi, user.id);
      const { page, pageSize, offset } = paginacion(ctx.query);
      const q = ctx.query;
      const filtros: any[] = [];
      if (doctor) filtros.push({ caso: filtroCasoDeDoctor(doctor) });
      if (typeof q.caso === "string") filtros.push({ caso: { documentId: { $eq: q.caso } } });
      if (typeof q.estado === "string") filtros.push({ estado: { $in: q.estado.split(",") } });
      if (q.responsable === "yo") filtros.push({ responsable: { id: { $eq: user.id } } });
      if (q.pendientes === "true") filtros.push({ estado: { $in: SIN_RESULTADO } });
      if (q.vencidos === "true") filtros.push({ estado: { $in: SIN_RESULTADO } }, { fechaPrometida: { $lt: hoyLocal() } });
      // Paquetes apagados: los requisitos que nadie pidió («falta», «no aplica») no salen en la lista.
      if (!paquetesActivos()) filtros.push({ estado: { $notIn: ["falta", "no_aplica"] } });
      const where = filtros.length ? { $and: filtros } : {};
      const [filas, total] = await Promise.all([
        strapi.db.query(UID).findMany({ where, orderBy: [{ fechaPrometida: "asc" }, { id: "asc" }], offset, limit: pageSize, populate: POPULATE }),
        strapi.db.query(UID).count({ where }),
      ]);
      ctx.body = { data: filas.map(dtoEstudio), meta: { pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } } };
    },

    // POST /estudios — { data: { caso, tipo, estado?, laboratorio?, proveedor?, fechaPrometida?, costo?, requeridoParaCirugia?, opKey } }
    async create(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const data = ctx.request.body?.data ?? {};
      const tipo = typeof data.tipo === "string" ? data.tipo.trim() : "";
      if (!tipo || tipo.length > 120) return ctx.badRequest("tipo es obligatorio (máximo 120 caracteres).");
      const estado = data.estado ?? "solicitado";
      if (!ESTADOS.includes(estado)) return ctx.badRequest("estado inválido.");
      if (data.fechaPrometida != null && !esFechaValida(data.fechaPrometida)) return ctx.badRequest("fechaPrometida debe ser YYYY-MM-DD.");
      if (data.costo != null && !(typeof data.costo === "number" && data.costo >= 0)) return ctx.badRequest("costo inválido.");
      if (typeof data.opKey !== "string" || !FORMATO_OPKEY.test(data.opKey)) return ctx.badRequest("opKey inválido.");

      const doctor = await doctorDelUsuario(strapi, user.id);
      const caso = await casoVisible(strapi, data.caso, doctor);
      if (!caso) return ctx.notFound("Caso no encontrado.");

      const previa = await strapi.db.query(UID).findOne({ where: { opKey: data.opKey }, populate: POPULATE });
      if (previa) {
        if (previa.caso?.documentId !== caso.documentId || previa.tipo !== tipo) {
          ctx.status = 409;
          ctx.body = { error: { status: 409, code: "CONFLICT", message: "La clave de operación ya se usó con otro estudio." } };
          return;
        }
        ctx.body = { data: dtoEstudio(previa), meta: { duplicado: true } };
        return;
      }

      const proveedor = typeof data.proveedor === "string" ? data.proveedor.trim().slice(0, 120) || null : null;
      const laboratorio = await resolverLaboratorio(data.laboratorio ?? proveedor);
      try {
        const creado = await strapi.documents(UID).create({
          data: {
            caso: caso.documentId,
            tipo,
            estado,
            laboratorio,
            proveedor: laboratorio ? null : proveedor,
            fechaPrometida: data.fechaPrometida ?? null,
            costo: data.costo ?? null,
            requeridoParaCirugia: data.requeridoParaCirugia !== false,
            responsable: await responsablePorDefecto(),
            fechaResultado: estado === "resultado_recibido" ? new Date().toISOString() : null,
            opKey: data.opKey,
          } as any,
        });
        const fila = await strapi.db.query(UID).findOne({ where: { id: creado.id }, populate: POPULATE });
        ctx.status = 201;
        ctx.body = { data: dtoEstudio(fila), meta: { duplicado: false } };
      } catch (error) {
        const ganadora = await strapi.db.query(UID).findOne({ where: { opKey: data.opKey }, populate: POPULATE });
        if (!ganadora) throw error;
        ctx.body = { data: dtoEstudio(ganadora), meta: { duplicado: true } };
      }
    },

    // PUT /estudios/:id — { data: { estado?, fechaPrometida?, costo?, proveedor? } }
    async update(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const doctor = await doctorDelUsuario(strapi, user.id);
      const estudio = await strapi.db.query(UID).findOne({
        where: { $and: [{ documentId: { $eq: String(ctx.params.id) } }, doctor ? { caso: filtroCasoDeDoctor(doctor) } : {}] },
        populate: POPULATE,
      });
      if (!estudio) return ctx.notFound("Estudio no encontrado.");
      const data = ctx.request.body?.data ?? {};
      const cambios: Record<string, unknown> = {};
      if (data.estado !== undefined) {
        if (!ESTADOS.includes(data.estado)) return ctx.badRequest("estado inválido.");
        cambios.estado = data.estado;
        if (data.estado === "resultado_recibido") cambios.fechaResultado = new Date().toISOString();
      }
      if (data.fechaPrometida !== undefined) {
        if (data.fechaPrometida !== null && !esFechaValida(data.fechaPrometida)) return ctx.badRequest("fechaPrometida debe ser YYYY-MM-DD.");
        cambios.fechaPrometida = data.fechaPrometida;
      }
      if (data.costo !== undefined) cambios.costo = data.costo;
      if (data.proveedor !== undefined) cambios.proveedor = data.proveedor;
      if (Object.keys(cambios).length === 0) return ctx.badRequest("Nada que actualizar.");
      await strapi.documents(UID).update({ documentId: estudio.documentId, data: cambios as any });
      // Requisito de un paquete de cirugía: si el caso estaba «Listo para operar», se quita.
      // Con el interruptor apagado (PAQUETES_CIRUGIA=0) no se toca el caso.
      if (paquetesActivos() && estudio.requisito && cambios.estado && cambios.estado !== estudio.estado) {
        const caso = await strapi.db.query("api::case.case").findOne({ where: { id: estudio.caso?.id ?? 0 }, select: ["id", "documentId", "listoParaOperarEn"] });
        if (caso) await quitarListo(strapi, caso, `${estudio.tipo} cambió de estado`, user.id);
      }
      const fila = await strapi.db.query(UID).findOne({ where: { documentId: estudio.documentId }, populate: POPULATE });
      ctx.body = { data: dtoEstudio(fila) };
    },
  };
});
