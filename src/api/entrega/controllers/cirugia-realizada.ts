/**
 * «¿Ya se realizó?» (28-dic-2026, Dr. Parra). Cuando pasó la fecha de la cirugía y nadie registró
 * `cirugiaRealizadaEn`, no se muestra como atrasada: se pregunta, igual al médico y a Operación.
 *
 * - GET  /cirugia-realizada/:caso                  si hay que preguntar, opciones y bitácora.
 * - POST /cirugia-realizada/:caso                  { respuesta, fecha? }
 *     «Sí, ese día» / «Sí, otra fecha» → `cirugiaRealizadaEn` y el caso pasa a seguimiento.
 *     «Se reprogramó» / «Se canceló» → tarea para Lymbika (el caso no se toca).
 * - POST /cirugia-realizada/:caso/cerrar-tareas    { tareas: [documentId] } solo de las propuestas.
 *
 * Permisos: el cirujano del caso (`selected_doctor`) con su interruptor encendido, o el equipo con
 * `case.update` (los mismos que editan `cirugiaRealizadaEn` en Operación). Quien asiste al médico
 * no responde. Cada respuesta queda en la bitácora del caso (`actividad` tipo sistema) con quién,
 * cuándo y desde dónde; el `opKey` único hace que un doble toque no repita nada.
 */

import { doctorDelUsuario, nombreDeUsuario, type DoctorAsignado } from "../../case/utils/alcance";
import { etapaPorCirugiaRealizada } from "../../case/utils/etapa-cirugia";
import { hoyLocal } from "../../case/utils/fechas";
import { contextoDeAsignacion, crearTareaServidor } from "../../operacion/utils/tareas";
import { TIPO_AVISO, fechaCorta, interruptorActivo } from "../utils/avisos-medico";
import { RESPUESTAS_REALIZADA, TEXTO_RESPUESTA, diaDe, leerRespuestaRealizada, preguntarRealizada, tareasPreoperatorias, type Registro } from "../utils/cirugia-pasada";
import { enFila } from "./aviso-medico";

const CASE = "api::case.case" as any;
const TAREA = "api::tarea.tarea" as any;
const ACTIVIDAD = "api::actividad.actividad" as any;
const ENTREGA = "api::entrega.entrega" as any;
const USER = "plugin::users-permissions.user";
const ID = /^[a-z0-9]{20,32}$/;
const ABIERTAS = ["pendiente", "en_curso", "bloqueada"];

type Quien = { userId: number; nombre: string; origen: "medico" | "operacion"; doctor: DoctorAsignado | null };

const prefijo = (caso: string) => `cirugia-realizada:${caso}:`;

export default ({ strapi }) => {
  async function quien(ctx): Promise<Quien | null> {
    const user = ctx.state.user;
    if (!user) {
      ctx.unauthorized();
      return null;
    }
    const doctor = await doctorDelUsuario(strapi, user.id);
    if (doctor) {
      // Quien asiste al médico no responde; el médico, solo con su interruptor encendido.
      if (doctor.asistente) return null;
      const doc = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctor.documentId }, select: ["slug"] });
      if (!interruptorActivo(doc?.slug)) return null;
      return { userId: user.id, nombre: doctor.doctorName, origen: "medico", doctor };
    }
    // Equipo: la ruta ya exige `case.update` (el mismo permiso que edita el caso en Operación).
    const u = await strapi.db.query(USER).findOne({ where: { id: user.id }, select: ["id", "firstName", "lastName", "username"] });
    return { userId: user.id, nombre: nombreDeUsuario(u) || "Operación", origen: "operacion", doctor: null };
  }

  async function casoDe(q: Quien, id: unknown) {
    if (typeof id !== "string" || !ID.test(id)) return null;
    return strapi.db.query(CASE).findOne({
      where: { documentId: id, ...(q.doctor ? { selected_doctor: { documentId: q.doctor.documentId } } : {}) },
      select: ["id", "documentId", "fullName", "caseNumber", "surgeryDate", "cirugiaRealizadaEn", "estado"],
      populate: { selected_doctor: { select: ["documentId", "doctorName"] } },
    });
  }

  async function registroDe(caso: any): Promise<Registro[]> {
    const filas = await strapi.db.query(ACTIVIDAD).findMany({ where: { caso: caso.id, opKey: { $startsWith: prefijo(caso.documentId) } }, select: ["datos"], orderBy: [{ id: "asc" }], limit: 50 });
    return filas.map((f: any) => f.datos).filter((d: any) => d && RESPUESTAS_REALIZADA.includes(d.respuesta));
  }

  async function propuestas(caso: any) {
    if (!caso.cirugiaRealizadaEn) return [];
    const abiertas = await strapi.db.query(TAREA).findMany({
      where: { caso: caso.id, estado: { $in: ABIERTAS } },
      select: ["documentId", "titulo", "tipoTrabajo", "estado"],
      populate: { estudio: { select: ["documentId", "estado"] } },
      limit: 100,
    });
    return tareasPreoperatorias(abiertas);
  }

  async function vista(caso: any) {
    const hoy = hoyLocal();
    const registro = await registroDe(caso);
    const pregunta = preguntarRealizada({ ...caso, registro }, hoy);
    return {
      caso: caso.documentId,
      paciente: caso.fullName ?? null,
      folio: caso.caseNumber ?? null,
      fecha: diaDe(caso.surgeryDate),
      realizadaEn: caso.cirugiaRealizadaEn ?? null,
      estado: caso.estado ?? null,
      pregunta,
      opciones: pregunta ? RESPUESTAS_REALIZADA.map((r) => ({ valor: r, texto: TEXTO_RESPUESTA[r], pideFecha: r === "si_otra_fecha" })) : [],
      registro: registro.slice(-5).map((r) => ({ respuesta: TEXTO_RESPUESTA[r.respuesta], nombre: r.nombre, en: r.en, origen: r.origen, realizadaEn: r.realizadaEn ?? null, nuevaFecha: r.nuevaFecha ?? null })),
      tareasPreoperatorias: (await propuestas(caso)).map((t) => ({ id: t.documentId, titulo: t.titulo, marcada: t.marcada })),
    };
  }

  /** El aviso «¿Ya se realizó?» del médico se cierra al responder (lo responda él u Operación). */
  async function cerrarAvisos(caso: any, texto: string) {
    const doctor = caso.selected_doctor?.documentId;
    if (!doctor) return;
    await strapi.db.query(ENTREGA).updateMany({
      where: { tipo: TIPO_AVISO, respondidaEn: { $null: true }, opKey: { $startsWith: `aviso-medico:${doctor}:realizada:${caso.documentId}:` } },
      data: { respondidaEn: new Date().toISOString(), respuesta: texto, estadoAviso: "terminado" },
    });
  }

  async function responderCaso(ctx: any, q: Quien) {
    let caso = await casoDe(q, ctx.params.caso);
    if (!caso) return ctx.notFound("Caso no encontrado.");
    const hoy = hoyLocal();
    const registro = await registroDe(caso);
    if (!preguntarRealizada({ ...caso, registro }, hoy)) {
      // Doble toque o ya respondido por otro: se devuelve como está, sin repetir nada.
      if (caso.cirugiaRealizadaEn || registro.some((r) => r.fechaCirugia === diaDe(caso.surgeryDate))) {
        ctx.body = { data: await vista(caso), repetido: true };
        return;
      }
      return ctx.badRequest("No hay nada que preguntar: la cirugía todavía no pasa o el caso ya no está antes de operar.");
    }
    const r = leerRespuestaRealizada(ctx.request.body?.data, caso, hoy);
    if ("error" in r) return ctx.badRequest(r.error);
    const fechaCirugia = diaDe(caso.surgeryDate)!;
    const ahora = new Date().toISOString();
    const opKey = `${prefijo(caso.documentId)}${fechaCirugia}:${r.respuesta}`.slice(0, 200);
    const entrada: Registro = { respuesta: r.respuesta, fechaCirugia, realizadaEn: r.realizadaEn, nuevaFecha: r.nuevaFecha, por: q.userId, nombre: q.nombre, origen: q.origen, en: ahora };
    const desde = q.origen === "medico" ? "desde su cuenta de médico" : "desde Operación";
    const paciente = caso.fullName ?? caso.caseNumber ?? "el paciente";
    let hecho = "";
    let tarea: string | null = null;

    if (r.realizadaEn) {
      // El caso pasa a seguimiento con la misma regla del lifecycle (antes de operar → in_follow_up).
      const etapa = etapaPorCirugiaRealizada({ nueva: r.realizadaEn, anterior: caso.cirugiaRealizadaEn ?? null, estado: caso.estado, trajoEstado: false, hoy });
      await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { cirugiaRealizadaEn: r.realizadaEn, ...(etapa ? { estado: etapa } : {}) } });
      hecho = `Listo: cirugía realizada el ${fechaCorta(r.realizadaEn)}. El caso pasó a seguimiento.`;
    } else {
      const reprogramada = r.respuesta === "reprogramada";
      const alta = await crearTareaServidor(
        strapi,
        {
          casoDocumentId: caso.documentId,
          titulo: (reprogramada
            ? `Cirugía de ${paciente} se reprogramó: poner la fecha nueva${r.nuevaFecha ? ` (${fechaCorta(r.nuevaFecha)})` : ""}`
            : `Cirugía de ${paciente} se canceló: confirmar con el paciente y cerrar o reagendar el caso`
          ).slice(0, 200),
          tipo: "logistica_quirurgica",
          vencimiento: hoy,
          prioridad: "alta",
          origen: q.origen === "medico" ? "medico" : "manual",
          motivo: `${q.nombre} respondió «${TEXTO_RESPUESTA[r.respuesta]}» ${desde} para la cirugía del ${fechaCorta(fechaCirugia)}.${r.nuevaFecha ? ` Fecha nueva que indicó: ${r.nuevaFecha}.` : ""} El caso no se cambió: lo actualiza el equipo.`.slice(0, 1000),
          opKey,
          autorId: q.userId,
        },
        await contextoDeAsignacion(strapi, hoy),
      );
      tarea = alta.documentId;
      hecho = reprogramada ? "Le avisé a Lymbika: pone la fecha nueva y te confirma." : "Le avisé a Lymbika: confirma con el paciente y actualiza el caso.";
    }
    try {
      await strapi.db.query(ACTIVIDAD).create({
        data: { caso: caso.id, autor: q.userId, tipo: "sistema", texto: `¿Ya se realizó la cirugía del ${fechaCorta(fechaCirugia)}? ${TEXTO_RESPUESTA[r.respuesta]}${r.realizadaEn ? ` (${r.realizadaEn})` : ""}${r.nuevaFecha ? ` · fecha nueva ${r.nuevaFecha}` : ""}. Lo registró ${q.nombre} ${desde}.`, datos: entrada, opKey, fecha: ahora },
      });
    } catch (error: any) {
      if (!/unique/i.test(String(error?.message))) throw error;
    }
    await cerrarAvisos(caso, TEXTO_RESPUESTA[r.respuesta]);
    caso = await casoDe(q, caso.documentId);
    ctx.body = { data: { ...(await vista(caso)), hecho, tarea } };
  }

  return {
    async ver(ctx) {
      const q = await quien(ctx);
      if (!q) return ctx.state.user ? ctx.notFound("Caso no encontrado.") : undefined;
      const caso = await casoDe(q, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      ctx.body = { data: await vista(caso) };
    },

    async responder(ctx) {
      const q = await quien(ctx);
      if (!q) return ctx.state.user ? ctx.notFound("Caso no encontrado.") : undefined;
      return enFila(`realizada:${String(ctx.params.caso)}`, () => responderCaso(ctx, q));
    },

    /** Cierra las tareas que solo servían antes de operar, de las que se propusieron (se recalculan aquí). */
    async cerrarTareas(ctx) {
      const q = await quien(ctx);
      if (!q) return ctx.state.user ? ctx.notFound("Caso no encontrado.") : undefined;
      const caso = await casoDe(q, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      if (!caso.cirugiaRealizadaEn) return ctx.badRequest("Primero registra que la cirugía se realizó.");
      const pedidas = Array.isArray(ctx.request.body?.data?.tareas) ? ctx.request.body.data.tareas.filter((x: unknown) => typeof x === "string").slice(0, 100) : [];
      if (!pedidas.length) return ctx.badRequest("tareas: lista de las que quieres cerrar.");
      const permitidas = new Set((await propuestas(caso)).map((t) => t.documentId));
      const ahora = new Date().toISOString();
      let cerradas = 0;
      for (const id of pedidas) {
        if (!permitidas.has(id)) continue;
        await strapi.db.query(TAREA).update({
          where: { documentId: id },
          data: { estado: "cancelada", completadaEn: ahora, evidencia: `Ya no hacía falta: la cirugía se realizó el ${fechaCorta(diaDe(caso.cirugiaRealizadaEn)!)}. La cerró ${q.nombre}.`.slice(0, 1000) },
        });
        cerradas++;
      }
      ctx.body = { data: { cerradas, noSeCerraron: pedidas.length - cerradas, ...(await vista(caso)) } };
    },
  };
};
