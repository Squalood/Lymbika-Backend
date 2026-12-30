/**
 * Modo práctica del doctor (dic-2026, pedido del Dr. Parra).
 *
 * El doctor abre su práctica desde el consultorio (ya está, por videollamada o en camino con
 * hora estimada), avisa que llegó y la cierra. Cada paso queda en `eventos` con su hora: el
 * equipo ve en `/practicas/equipo` a qué hora abrió, a qué hora dijo que llegaba, cuándo llegó
 * y cuándo cerró. La página pública (`/practicas/publico`) solo ve el estado y la hora estimada.
 *
 * Una práctica abierta por doctor a la vez: abrir con una ya abierta la actualiza.
 */

import { NO_EN_BLANCO, SIN_EJEMPLO } from "../../consulta/utils/primera-vez";
import { factories } from "@strapi/strapi";
import { doctorDelUsuario } from "../../case/utils/alcance";
import { miembroPorId } from "../../operacion/utils/equipo";
import { diaLocal } from "../../case/utils/fechas";
import { citasVigentes, unirCitas } from "../../cita/utils/del-medico";
import { porCita } from "../utils/por-cita";
import { HORAS_MAXIMAS, datosApertura, estadoPublico, evento, resumen, validarApertura, vencida, type Evento, type PracticaLeida } from "../utils/practica";

// `as any` hasta que `strapi develop` regenere types/generated con la colección nueva.
const UID = "api::practica.practica" as any;
const SLUG = /^[a-z0-9-]{3,120}$/;
const POPULATE = { doctor: { fields: ["documentId", "doctorName", "slug"] } };

async function doctorDe(ctx: any, escribe = true) {
  const user = ctx.state.user;
  if (!user) {
    ctx.unauthorized();
    return null;
  }
  const doctor = await doctorDelUsuario(strapi, user.id);
  if (!doctor) {
    ctx.forbidden("El modo práctica es para médicos: pide que liguen tu usuario a tu ficha de doctor.");
    return null;
  }
  // Quien asiste al doctor ve su día (citas, consultas) pero no abre ni cierra su práctica:
  // la presencia que ve el paciente en la página es la del doctor.
  if (escribe && doctor.asistente) {
    ctx.forbidden("La práctica la abre y la cierra el doctor; tú ves su día.");
    return null;
  }
  return { userId: user.id as number, doctor };
}

/**
 * «Tu día» (Dr. Parra, 21-dic-2026: el botón de práctica «para algo más interesante, que no
 * genere presión»): las citas de hoy de sus pacientes (los casos con su ficha y
 * `citaConsulta` hoy en Juárez, sin las perdidas ni las declinadas, y las del agendador, `cita`) y cuántas consultas lleva hoy. Son sus propios pacientes: el doctor ya los ve en
 * «Mis pacientes». Nunca lanza: si algo falla, el día sale vacío.
 */
async function tuDia(doctor: string, userId: number, ahora: Date) {
  const hoy = diaLocal(ahora);
  const desde = new Date(ahora.getTime() - 26 * 3600_000).toISOString();
  const hasta = new Date(ahora.getTime() + 26 * 3600_000).toISOString();
  try {
    const [casos, citas, consultas] = await Promise.all([
      strapi.documents("api::case.case").findMany({
        filters: {
          selected_doctor: { documentId: { $eq: doctor } },
          citaConsulta: { $gte: desde, $lt: hasta },
          estado: { $ne: "closed_lost" },
          $or: [{ estadoContacto: { $null: true } }, { estadoContacto: { $ne: "declino" } }],
        },
        fields: ["citaConsulta", "fullName", "phone", "citaConfirmada", "caseNumber"],
        sort: ["citaConsulta:asc"],
        limit: 60,
      } as any),
      citasVigentes(strapi, doctor, new Date(desde), new Date(hasta)),
      strapi.db.query("api::consulta.consulta").findMany({ where: { $and: [{ autor: { id: userId }, createdAt: { $gte: desde } }, SIN_EJEMPLO, NO_EN_BLANCO] }, select: ["createdAt"], limit: 200 }),
    ]);
    return {
      citas: unirCitas(
        casos
          .filter((c: any) => c.citaConsulta && diaLocal(c.citaConsulta) === hoy)
          .map((c: any) => ({ caso: c.documentId, inicio: new Date(c.citaConsulta).toISOString(), paciente: String(c.fullName ?? "").trim() || null, telefono: c.phone ?? null, confirmada: Boolean(c.citaConfirmada), folio: c.caseNumber ?? null })),
        citas.filter((c) => diaLocal(c.inicio) === hoy),
      ),
      consultas: consultas.filter((c: any) => diaLocal(c.createdAt) === hoy).length,
    };
  } catch (e) {
    strapi.log.warn(`[practica] tu día: ${(e as Error).message}`);
    return { citas: [], consultas: 0 };
  }
}

/** Agenda de valoraciones y camino a la cirugía del doctor «por cita» (ver utils/por-cita). Nunca lanza. */
async function agendaPorCita(doctor: string, ahora: Date) {
  try {
    const [casos, citas] = await Promise.all([strapi.documents("api::case.case").findMany({
      filters: { selected_doctor: { documentId: { $eq: doctor } }, estado: { $ne: "closed_lost" }, updatedAt: { $gte: new Date(ahora.getTime() - 400 * 86_400_000).toISOString() } },
      fields: ["estado", "fullName", "phone", "caseNumber", "citaConsulta", "citaConfirmada", "surgeryDate", "quotePresented", "estadoContacto", "isTest"],
      sort: ["updatedAt:desc"],
      limit: 400,
    } as any), citasVigentes(strapi, doctor, new Date(ahora.getTime() - 30 * 60_000), new Date(ahora.getTime() + 14 * 86_400_000))]);
    const r = porCita(casos as any, ahora);
    return { ...r, proximas: unirCitas(r.proximas, citas).slice(0, 12) };
  } catch (e) {
    strapi.log.warn(`[practica] por cita: ${(e as Error).message}`);
    return { proximas: [], embudo: { valoracion: 0, decidiendo: 0, programadas: 0, operadosMes: 0 } };
  }
}

/** Cierra la que pasó el tope de horas (el doctor olvidó cerrarla). Nunca lanza. */
async function cerrarSiVencio(p: any, ahora: Date) {
  if (!p || !vencida(p, ahora)) return p;
  const cerradaEn = new Date(new Date(p.abiertaEn).getTime() + HORAS_MAXIMAS * 3600_000);
  const eventos = [...(p.eventos ?? []), evento("cierre_automatico", `Se cerró sola a las ${HORAS_MAXIMAS} h de abierta`, cerradaEn)];
  try {
    return await strapi.documents(UID).update({ documentId: p.documentId, data: { estado: "cerrada", cerradaEn: cerradaEn.toISOString(), cierreAutomatico: true, eventos } as any, populate: POPULATE as any });
  } catch (e) {
    strapi.log.warn(`[practica] no se pudo cerrar ${p.documentId}: ${(e as Error).message}`);
    return { ...p, estado: "cerrada", cerradaEn: cerradaEn.toISOString(), cierreAutomatico: true, eventos };
  }
}

async function abiertaDe(doctorId: string, ahora: Date) {
  const [p] = await strapi.documents(UID).findMany({
    filters: { doctor: { documentId: doctorId }, estado: { $ne: "cerrada" } } as any,
    sort: ["abiertaEn:desc"],
    populate: POPULATE as any,
    limit: 1,
  });
  const vigente = await cerrarSiVencio(p ?? null, ahora);
  return vigente && vigente.estado !== "cerrada" ? vigente : null;
}

function agregar(p: any, e: Evento) {
  return [...(Array.isArray(p?.eventos) ? p.eventos : []), e];
}

export default factories.createCoreController(UID, () => ({
  /** La práctica abierta del doctor y sus últimas 30 (su registro). */
  async mia(ctx: any) {
    const a = await doctorDe(ctx, false);
    if (!a) return;
    const ahora = new Date();
    const abierta = await abiertaDe(a.doctor.documentId, ahora);
    const [ultimas, ficha, dia, cita] = await Promise.all([
      strapi.documents(UID).findMany({ filters: { doctor: { documentId: a.doctor.documentId } } as any, sort: ["abiertaEn:desc"], populate: POPULATE as any, limit: 30 }),
      strapi.documents("api::doctor.doctor").findOne({ documentId: a.doctor.documentId, fields: ["doctorName", "slug"] as any }),
      tuDia(a.doctor.documentId, a.userId, ahora),
      agendaPorCita(a.doctor.documentId, ahora),
    ]);
    ctx.body = {
      data: {
        // Para la carátula: nombre y slug (la foto la pide el frontend con el slug, ya es pública).
        doctor: { documentId: a.doctor.documentId, nombre: (ficha as any)?.doctorName ?? a.doctor.doctorName ?? "", slug: (ficha as any)?.slug ?? null },
        abierta: abierta ? resumen(abierta as PracticaLeida, ahora) : null,
        registro: ultimas.map((p: any) => resumen(p, ahora)),
        dia,
        porCita: cita,
      },
    };
  },

  async abrir(ctx: any) {
    const a = await doctorDe(ctx);
    if (!a) return;
    const v = validarApertura(ctx.request.body?.data ?? {});
    if ("error" in v) return ctx.badRequest(v.error);
    const ahora = new Date();
    const d = datosApertura(v, ahora);
    const abierta = await abiertaDe(a.doctor.documentId, ahora);
    // En camino borra la llegada; si ya estaba en el consultorio, conserva la hora en que llegó.
    const llegoEn = d.estado === "en_camino" ? null : d.modalidad === "consultorio" ? (abierta?.llegoEn ?? d.llegoEn) : (abierta?.llegoEn ?? null);
    const campos = { estado: d.estado, modalidad: d.modalidad, llegadaEstimada: d.llegadaEstimada, llegoEn };
    const p = abierta
      ? await strapi.documents(UID).update({ documentId: abierta.documentId, data: { ...campos, eventos: agregar(abierta, { ...d.evento, tipo: "cambio" }) } as any, populate: POPULATE as any })
      : await strapi.documents(UID).create({ data: { ...campos, doctor: a.doctor.documentId, autor: a.userId, abiertaEn: ahora.toISOString(), eventos: [d.evento] } as any, populate: POPULATE as any });
    ctx.body = { data: resumen(p as any, ahora) };
  },

  /** "Ya llegué": de en camino a activa en el consultorio. */
  async llegue(ctx: any) {
    const a = await doctorDe(ctx);
    if (!a) return;
    const ahora = new Date();
    const abierta = await abiertaDe(a.doctor.documentId, ahora);
    if (!abierta) return ctx.badRequest("No tienes una práctica abierta.");
    if (abierta.estado !== "en_camino") {
      ctx.body = { data: resumen(abierta as any, ahora) };
      return;
    }
    const p = await strapi.documents(UID).update({
      documentId: abierta.documentId,
      data: { estado: "activa", modalidad: "consultorio", llegoEn: ahora.toISOString(), eventos: agregar(abierta, evento("llego", "Llegó al consultorio", ahora)) } as any,
      populate: POPULATE as any,
    });
    ctx.body = { data: resumen(p as any, ahora) };
  },

  async cerrar(ctx: any) {
    const a = await doctorDe(ctx);
    if (!a) return;
    const ahora = new Date();
    const abierta = await abiertaDe(a.doctor.documentId, ahora);
    if (!abierta) return ctx.badRequest("No tienes una práctica abierta.");
    const p = await strapi.documents(UID).update({
      documentId: abierta.documentId,
      data: { estado: "cerrada", cerradaEn: ahora.toISOString(), eventos: agregar(abierta, evento("cerro", "Cerró su práctica", ahora)) } as any,
      populate: POPULATE as any,
    });
    ctx.body = { data: resumen(p as any, ahora) };
  },

  /**
   * Panel del equipo: prácticas desde `desde` (YYYY-MM-DD, por omisión 7 días atrás), máx. 300.
   * Entra quien tiene el permiso de leer casos (la ruta lo exige), salvo un doctor: ese ve solo
   * lo suyo en `/practicas/mia`, a menos que también sea dirección, dirección médica o supervisión.
   */
  async equipo(ctx: any) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const [doctor, m] = await Promise.all([doctorDelUsuario(strapi, user.id), miembroPorId(strapi, user.id)]);
    if (doctor && !(m && ["direccion", "direccion_medica", "control"].includes(m.nivel))) return ctx.forbidden("El panel es del equipo de Lymbika; tu registro está en tu consultorio.");
    const ahora = new Date();
    const q = String(ctx.query?.desde ?? "");
    const desde = /^\d{4}-\d{2}-\d{2}$/.test(q) ? new Date(`${q}T00:00:00Z`) : new Date(ahora.getTime() - 7 * 86_400_000);
    const lista = await strapi.documents(UID).findMany({ filters: { abiertaEn: { $gte: desde.toISOString() } } as any, sort: ["abiertaEn:desc"], populate: POPULATE as any, limit: 300 });
    const vigentes = await Promise.all(lista.map((p: any) => cerrarSiVencio(p, ahora)));
    ctx.body = { data: vigentes.map((p: any) => resumen(p, ahora)) };
  },

  /** Estado público por slug de doctor: `?doctores=slug1,slug2` (máx. 12). Sin escribir nada. */
  async publico(ctx: any) {
    const slugs = String(ctx.query?.doctores ?? "").split(",").map((s) => s.trim()).filter((s) => SLUG.test(s)).slice(0, 12);
    if (!slugs.length) return ctx.badRequest("Falta ?doctores=slug.");
    const ahora = new Date();
    const lista = await strapi.documents(UID).findMany({
      filters: { doctor: { slug: { $in: slugs } }, estado: { $ne: "cerrada" } } as any,
      sort: ["abiertaEn:desc"],
      fields: ["estado", "modalidad", "abiertaEn", "llegadaEstimada"] as any,
      populate: { doctor: { fields: ["slug"] } } as any,
      limit: 50,
    });
    ctx.set("Cache-Control", "public, max-age=30");
    ctx.body = {
      data: slugs.map((slug) => ({ slug, ...estadoPublico((lista.find((p: any) => p.doctor?.slug === slug) as any) ?? null, ahora) })),
    };
  },
}));
