/**
 * POST /consultas/doctor/atrasados { casos: [1–40], que, fecha?, opKey } (1-ene-2027, Dr. Parra).
 *
 * El médico resuelve sus atrasados sin pasar por el equipo y sin IA:
 * - atendido: deja de salirle atrasado; se cierran sus seguimientos y citas vencidos.
 * - operado (solo el cirujano, con fecha): `cirugiaRealizadaEn`, el caso pasa a seguimiento y se
 *   cierra lo que su título dice que era de antes de operar.
 * - mover (con fecha): lo vencido pasa a esa fecha; si lo vencido es la cirugía, se avisa a Lymbika
 *   como «Se reprogramó» (la fecha de quirófano la confirma el equipo).
 * - deshacer: regresa lo último que marcó.
 *
 * Solo en casos donde él es el médico (`selected_doctor`); quien le asiste puede todo menos
 * «operado». Cobro, cotización, estudios y confidencial nunca se cierran aquí. Cada toque queda en
 * la bitácora con quién y qué cambió; `opKey` evita repetirlo.
 */
import { ANTES_DE_OPERAR, etapaPorCirugiaRealizada } from "../../case/utils/etapa-cirugia";
import { doctorDelUsuario, esFechaValida, FORMATO_OPKEY, nombreDeUsuario } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { enFila } from "../../cita/utils/limites";
import { llamar } from "../../entrega/utils/llamar";
import { fechaCorta } from "../../entrega/utils/avisos-medico";
import { preguntarRealizada } from "../../entrega/utils/cirugia-pasada";
import { PREFIJO_MARCA, QUE, marcaVigente, tareasPorCerrar, tareasPorMover, type Marca, type Que } from "../utils/atrasados";

const CASE = "api::case.case" as any;
const TAREA = "api::tarea.tarea" as any;
const ACTIVIDAD = "api::actividad.actividad" as any;
const ID = /^[a-z0-9]{20,32}$/;

type Quien = { userId: number; doctor: string; asistente: boolean; nombre: string };

export default ({ strapi }) => {
  const registrar = (caso: any, q: Quien, opKey: string, texto: string, datos: unknown, en: string) =>
    strapi.db.query(ACTIVIDAD).create({ data: { caso: caso.id, autor: q.userId, tipo: "sistema", texto, datos, opKey, fecha: en } });

  async function uno(user: any, q: Quien, id: string, que: Que, fecha: string | null, clave: string): Promise<{ caso: string; ok: boolean; error?: string }> {
    const caso = await strapi.db.query(CASE).findOne({
      where: { documentId: id, selected_doctor: { documentId: q.doctor } },
      select: ["id", "documentId", "estado", "surgeryDate", "cirugiaRealizadaEn"],
    });
    if (!caso) return { caso: id, ok: false, error: "No encontré ese paciente entre los tuyos." };
    const opKey = `${PREFIJO_MARCA}${id}:${clave}`;
    if (await strapi.db.query(ACTIVIDAD).findOne({ where: { opKey }, select: ["id"] })) return { caso: id, ok: true };
    const hoy = hoyLocal();
    const ahora = new Date().toISOString();

    if (que === "deshacer") {
      const filas = await strapi.db.query(ACTIVIDAD).findMany({ where: { caso: caso.id, opKey: { $startsWith: PREFIJO_MARCA } }, select: ["id", "datos"], orderBy: { id: "desc" }, limit: 50 });
      const m = marcaVigente(filas.map((f: any) => f.datos), q.doctor);
      if (!m) return { caso: id, ok: false, error: "No hay nada que deshacer." };
      const fila = filas.find((f: any) => f.datos?.en === m.en && f.datos?.que === m.que);
      for (const t of m.tareas) {
        // Solo si sigue como la dejamos: si el equipo ya la movió, manda lo del equipo.
        const donde = m.que === "mover" ? { documentId: t.id, vencimiento: m.fecha } : { documentId: t.id, estado: "cancelada" };
        await strapi.db.query(TAREA).updateMany({ where: donde, data: m.que === "mover" ? { vencimiento: t.vencimiento } : { estado: t.estado, completadaEn: null, evidencia: null } });
      }
      if (m.que === "operado" && caso.cirugiaRealizadaEn === m.fecha)
        await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { cirugiaRealizadaEn: null, ...(caso.estado === "in_follow_up" && m.antes?.estado ? { estado: m.antes.estado } : {}) } });
      await strapi.db.query(ACTIVIDAD).update({ where: { id: fila.id }, data: { datos: { ...m, deshecha: ahora } } });
      await registrar(caso, q, opKey, `${q.nombre} deshizo lo último que marcó en este paciente.`, null, ahora);
      return { caso: id, ok: true };
    }

    const tareas = await strapi.db.query(TAREA).findMany({
      where: { caso: caso.id, estado: { $in: ["pendiente", "en_curso", "bloqueada"] } },
      select: ["documentId", "titulo", "tipoTrabajo", "estado", "vencimiento", "confidencial"],
      populate: { estudio: { select: ["documentId", "estado"] } },
      limit: 200,
    });
    const marca: Marca = { que, en: ahora, doctor: q.doctor, nombre: q.nombre, tareas: [], fecha };
    let texto: string;

    if (que === "mover") {
      const previas = await strapi.db.query(ACTIVIDAD).findMany({ where: { caso: caso.id, opKey: { $startsWith: `cirugia-realizada:${id}:` } }, select: ["datos"] });
      if (preguntarRealizada({ ...caso, registro: previas.map((f: any) => f.datos).filter(Boolean) }, hoy)) {
        if (q.asistente) return { caso: id, ok: false, error: "La fecha de la cirugía la cambia el médico." };
        const r = await llamar(strapi, "api::entrega.cirugia-realizada", "responder", user, { caso: id }, { respuesta: "reprogramada", fecha });
        if (r.status >= 400) return { caso: id, ok: false, error: r.mensaje ?? "No se pudo." };
      }
      const mover = tareasPorMover(tareas, hoy);
      marca.tareas = mover.map((t) => ({ id: t.documentId, estado: t.estado, vencimiento: t.vencimiento ?? null }));
      for (const t of mover) await strapi.db.query(TAREA).update({ where: { documentId: t.documentId }, data: { vencimiento: fecha, avisoVencido: null } });
      texto = `${q.nombre} pasó lo pendiente de este paciente al ${fechaCorta(fecha!)}.`;
    } else {
      if (que === "operado") {
        if (caso.cirugiaRealizadaEn) return { caso: id, ok: false, error: "Ya tenía registrada su cirugía." };
        if (!ANTES_DE_OPERAR.includes(caso.estado)) return { caso: id, ok: false, error: "El caso ya está en seguimiento o cerrado." };
        marca.antes = { estado: caso.estado };
        const etapa = etapaPorCirugiaRealizada({ nueva: fecha, anterior: null, estado: caso.estado, trajoEstado: false, hoy });
        await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { cirugiaRealizadaEn: fecha, ...(etapa ? { estado: etapa } : {}) } });
      }
      const cerrar = tareasPorCerrar(tareas, hoy, que);
      marca.tareas = cerrar.map((t) => ({ id: t.documentId, estado: t.estado, vencimiento: t.vencimiento ?? null }));
      const evidencia = (que === "operado" ? `Ya no hacía falta: la cirugía se realizó el ${fechaCorta(fecha!)}. Lo marcó ${q.nombre}.` : `El paciente ya fue atendido. Lo marcó ${q.nombre}.`).slice(0, 1000);
      for (const t of cerrar) await strapi.db.query(TAREA).update({ where: { documentId: t.documentId }, data: { estado: "cancelada", completadaEn: ahora, evidencia } });
      texto = que === "operado" ? `${q.nombre} marcó la cirugía como realizada el ${fechaCorta(fecha!)}.` : `${q.nombre} marcó al paciente como ya atendido.`;
    }
    if (marca.tareas.length) texto += ` Pendientes que ${que === "mover" ? "cambiaron de fecha" : "se cerraron"}: ${marca.tareas.length}.`;
    await registrar(caso, q, opKey, texto, marca, ahora);
    return { caso: id, ok: true };
  }

  return {
    async resolver(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const d = await doctorDelUsuario(strapi, user.id);
      if (!d) return ctx.forbidden("Solo el médico o quien le asiste.");
      const b = ctx.request.body?.data ?? {};
      const casos: string[] = [...new Set((Array.isArray(b.casos) ? b.casos : []).filter((x: unknown) => typeof x === "string" && ID.test(x)) as string[])];
      if (!casos.length || casos.length > 40) return ctx.badRequest("Elige de 1 a 40 pacientes.");
      if (!QUE.includes(b.que)) return ctx.badRequest("que: atendido, operado, mover o deshacer.");
      if (typeof b.opKey !== "string" || !FORMATO_OPKEY.test(b.opKey) || b.opKey.length > 100) return ctx.badRequest("Falta la clave de la operación.");
      const que: Que = b.que;
      const hoy = hoyLocal();
      const conFecha = que === "operado" || que === "mover";
      if (conFecha && !esFechaValida(b.fecha)) return ctx.badRequest("Indica la fecha.");
      if (que === "operado" && b.fecha > hoy) return ctx.badRequest("La fecha en que se operó no puede ser futura.");
      if (que === "mover" && (b.fecha < hoy || b.fecha > sumarDias(hoy, 365))) return ctx.badRequest("La fecha nueva debe ser de hoy en adelante.");
      if (que === "operado" && d.asistente) return ctx.forbidden("La cirugía la registra el médico.");
      const u = await strapi.db.query("plugin::users-permissions.user").findOne({ where: { id: user.id }, select: ["firstName", "lastName", "username"] });
      const q: Quien = { userId: user.id, doctor: d.documentId, asistente: Boolean(d.asistente), nombre: d.asistente ? `${nombreDeUsuario(u)} (asiste a ${d.doctorName})` : d.doctorName };
      const resultados = [];
      for (const id of casos) resultados.push(await enFila(`atrasado:${id}`, () => uno(user, q, id, que, conFecha ? b.fecha : null, b.opKey)));
      ctx.body = { data: { resultados, listos: resultados.filter((r) => r.ok).length } };
    },
  };
};
