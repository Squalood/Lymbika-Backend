/**
 * actividad controller
 *
 * Solo lectura y alta: la bitácora no se edita ni se borra desde la API.
 * Las rutas (`routes/actividad.ts`) reutilizan los permisos de `case`, así que
 * quien ve casos ve su bitácora y quien edita casos puede anotar en ella. El
 * especialista queda limitado a los casos de su doctor, como en `case`.
 *
 * Los registros diarios confidenciales también son filas de esta colección: su
 * contenido solo lo ven su autor y quien tiene `veConfidencial` (misma regla que
 * GET /registros); para los demás la fila dice "Registro confidencial" (C2).
 */

import { factories } from "@strapi/strapi";
import {
  CAMPOS_USUARIO,
  FORMATO_OPKEY,
  casoVisible,
  doctorDelUsuario,
  filtroCasoDeDoctor,
  paginacion,
} from "../../case/utils/alcance";
import { filaBitacoraVisible } from "../../operacion/utils/registros";
import { ConflictoOpKey, dtoActividad } from "../services/actividad";

const UID = "api::actividad.actividad";

// cambio_etapa y sistema los escribe el servidor (lifecycle de case), nunca un cliente.
const TIPOS_DE_CLIENTE = ["nota", "captura", "resumen"] as const;
const MAX_TEXTO = 4000;
const MAX_BYTES_CAMBIOS = 20_000;

export default factories.createCoreController(UID, ({ strapi }) => ({
  // GET /actividades?caso=<documentId>&tipo=&opKey=&page=&pageSize=
  async find(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const [doctor, perfil] = await Promise.all([
      doctorDelUsuario(strapi, user.id),
      strapi.db.query("plugin::users-permissions.user").findOne({ where: { id: user.id }, select: ["veConfidencial"] }),
    ]);
    const lector = { id: user.id, veConfidencial: Boolean(perfil?.veConfidencial) };
    const { page, pageSize, offset } = paginacion(ctx.query);

    // Lo que no es de un caso (registros diarios, configuración) solo lo ve su autor
    // aquí; los registros del equipo se consultan en GET /registros, con su alcance.
    const filtros: any[] = [{ $or: [{ caso: { id: { $notNull: true } } }, { autor: { id: { $eq: user.id } } }] }];
    const casoDoctor = filtroCasoDeDoctor(doctor);
    // Quien asiste a un doctor conserva sus registros sin caso (el primer filtro ya los limita a su autor).
    if (doctor) filtros.push(doctor.asistente ? { $or: [{ caso: casoDoctor }, { caso: { id: { $null: true } } }] } : { caso: casoDoctor });
    if (typeof ctx.query.caso === "string") filtros.push({ caso: { documentId: { $eq: ctx.query.caso } } });
    if (typeof ctx.query.tipo === "string") filtros.push({ tipo: { $eq: ctx.query.tipo } });
    // Para que un cliente que reintenta sepa si su operación ya quedó registrada.
    if (typeof ctx.query.opKey === "string") filtros.push({ opKey: { $eq: ctx.query.opKey } });
    const where = { $and: filtros };

    const [filas, total] = await Promise.all([
      strapi.db.query(UID).findMany({
        where,
        orderBy: [{ fecha: "desc" }, { id: "desc" }],
        offset,
        limit: pageSize,
        populate: {
          caso: { select: ["documentId", "caseNumber"] },
          autor: { select: CAMPOS_USUARIO },
        },
      }),
      strapi.db.query(UID).count({ where }),
    ]);

    ctx.body = {
      data: filas.map((f: any) => dtoActividad(filaBitacoraVisible(f, lector))),
      meta: { pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } },
    };
  },

  // POST /actividades — { data: { caso, tipo, texto, cambios?, opKey } }
  // El autor es siempre el usuario del JWT; cualquier otro campo se descarta.
  async create(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const data = ctx.request.body?.data ?? {};

    const tipo = data.tipo;
    if (!(TIPOS_DE_CLIENTE as readonly string[]).includes(tipo)) {
      return ctx.badRequest(`tipo debe ser uno de: ${TIPOS_DE_CLIENTE.join(", ")}.`);
    }
    const texto = typeof data.texto === "string" ? data.texto.trim() : "";
    if (texto.length === 0 || texto.length > MAX_TEXTO) {
      return ctx.badRequest(`texto es obligatorio y de máximo ${MAX_TEXTO} caracteres.`);
    }
    if (typeof data.opKey !== "string" || !FORMATO_OPKEY.test(data.opKey)) {
      return ctx.badRequest("opKey inválido (8 a 200 caracteres: letras, números, : _ . -).");
    }
    let cambios = null;
    if (data.cambios !== undefined && data.cambios !== null) {
      if (typeof data.cambios !== "object" || JSON.stringify(data.cambios).length > MAX_BYTES_CAMBIOS) {
        return ctx.badRequest("cambios debe ser un objeto JSON pequeño.");
      }
      cambios = data.cambios;
    }

    const doctor = await doctorDelUsuario(strapi, user.id);
    const caso = await casoVisible(strapi, data.caso, doctor);
    if (!caso) return ctx.notFound("Caso no encontrado.");

    try {
      const { actividad, duplicado } = await strapi.service(UID).registrar({
        casoDocumentId: caso.documentId,
        autorId: user.id,
        tipo,
        texto,
        cambios,
        opKey: data.opKey,
      });
      ctx.status = duplicado ? 200 : 201;
      ctx.body = { data: actividad, meta: { duplicado } };
    } catch (error) {
      if (error instanceof ConflictoOpKey) {
        ctx.status = 409;
        ctx.body = { error: { status: 409, code: "CONFLICT", message: error.message } };
        return;
      }
      throw error;
    }
  },
}));
