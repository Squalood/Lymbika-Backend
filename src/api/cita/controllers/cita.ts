/**
 * Agendador de citas en línea (dic-2026). Rutas públicas en `routes/cita.ts` (`auth: false`):
 *
 * - GET  /citas/disponibilidad?doctor=<slug>&desde=YYYY-MM-DD&dias=N   horas libres (sin datos de nadie)
 * - POST /citas                                                         apartar (nace "apartada")
 * - GET  /citas/pase/:token                                             pase de cita del paciente
 * - POST /citas/pase/:token/cancelar                                    el paciente cancela
 * - GET  /citas/pase/:token/calendario.ics                              agregar a su calendario
 *
 * Confirmar no es público: lo hace el equipo en el admin (Content Manager → Cita → estado).
 * El horario de cada médico vive en `agenda-cita`; la lógica pura, en `utils/agendador.ts`.
 * De `case` solo lee las horas ya ocupadas (`citaConsulta`); no usa `agenda-medico` (ver CLAUDE.md, «Agendador de citas»).
 */

import { factories } from "@strapi/strapi";
import { citasApartadas } from "../../operacion/utils/citas-apartadas";
import {
  FORMATO_TOKEN,
  agendaDesdeRegistro,
  archivoIcs,
  esZona,
  estaLibre,
  fechaLegible,
  horasLibres,
  instante,
  reloj,
  siguienteFolio,
  sumarDias,
  unirOcupados,
  validarSolicitud,
  type Ocupado,
} from "../utils/agendador";
import { enFila, excedeLimite } from "../utils/limites";
import { notificarCita } from "../utils/notificar-cita";
import { generarTokenCita } from "../content-types/cita/lifecycles";

const CITA = "api::cita.cita";
const AGENDA = "api::agenda-cita.agenda-cita";
const VIGENTES = ["apartada", "confirmada"];

// ── Lecturas ─────────────────────────────────────────────────────────────────

/** Agenda en línea del médico (por slug) con su duración ya resuelta, o null si no acepta citas. */
async function cargarAgenda(strapi: any, slug: string) {
  const registro = await strapi.documents(AGENDA).findFirst({
    filters: { doctor: { slug: { $eq: slug } } },
    populate: { horario: true, bloqueos: true, doctor: { fields: ["doctorName", "slug"] } },
  });
  if (!registro?.doctor) return null;
  // Sin duración propia: la de su tarifa de consulta (service_rate.duration_min), si no 30.
  const tarifas = await strapi.documents("api::service-rate.service-rate").findMany({
    filters: { doctor: { slug: { $eq: slug } } },
    fields: ["duration_min"],
    populate: { medical_service: { fields: ["type"] } },
    limit: 50,
  });
  const deConsulta = tarifas.find((t: any) => t.medical_service?.type === "consultation" && Number.isInteger(t.duration_min));
  const agenda = agendaDesdeRegistro(registro, deConsulta?.duration_min ?? null);
  if (!agenda) return null;
  const d = registro.doctor as { documentId: string; doctorName: string; slug: string };
  return { agenda, doctor: { ...d, doctorName: String(d.doctorName ?? "").trim() } };
}

/**
 * Lo que ya ocupa al médico entre `desde` y `hasta` (con margen para lo que cruza): sus citas
 * vigentes y las que están en un caso (`citaConsulta`), para no dar dos veces la misma hora.
 */
async function ocupadosDelMedico(strapi: any, doctor: string, duracion: number, desde: Date, hasta: Date): Promise<Ocupado[]> {
  const conMargen = new Date(desde.getTime() - 864e5);
  const [citas, enCasos] = await Promise.all([
    strapi.documents(CITA).findMany({
      filters: {
        doctor: { documentId: { $eq: doctor } },
        estado: { $in: VIGENTES },
        inicio: { $gte: conMargen.toISOString(), $lt: hasta.toISOString() },
      },
      fields: ["inicio", "duracionMin"],
      limit: 1000,
    }),
    citasApartadas(strapi, doctor, conMargen, hasta),
  ]);
  return unirOcupados(citas, enCasos, duracion);
}

async function citaPorToken(strapi: any, token: unknown) {
  if (typeof token !== "string" || !FORMATO_TOKEN.test(token)) return null;
  return strapi.documents(CITA).findFirst({
    filters: { token: { $eq: token } },
    populate: {
      doctor: {
        fields: ["doctorName", "slug"],
        populate: { landing: { populate: { hospital: { fields: ["hospitalName", "direccion"] } } } },
      },
    },
  });
}

/** "Consultorio 631 · Hospital Star Médica · Av. Paseo de la Victoria 4370" (si el médico tiene landing). */
function lugarDe(doctor: any): string | null {
  const l = doctor?.landing;
  const h = l?.hospital?.hospitalName;
  const partes = [l?.consultorio, h ? (/^hospital\b/i.test(h) ? h : `Hospital ${h}`) : null, l?.hospital?.direccion].filter(Boolean);
  return partes.length ? partes.join(" · ") : null;
}

/** Lo que ve el paciente con su token. Armado a mano: nada de teléfono, notas ni token. */
function pase(c: any) {
  const r = reloj(new Date(c.inicio), c.zona);
  const futura = new Date(c.inicio).getTime() > Date.now();
  return {
    folio: c.folio,
    estado: c.estado,
    inicio: c.inicio,
    fecha: r.fecha,
    hora: r.hora,
    zona: c.zona,
    duracion: c.duracionMin,
    cuando: fechaLegible(r.fecha, r.hora),
    doctor: c.doctor ? { nombre: String(c.doctor.doctorName ?? "").trim(), slug: c.doctor.slug } : null,
    lugar: lugarDe(c.doctor),
    paciente: c.nombre,
    paraQuien: c.paraQuien ?? null,
    puedeCancelar: futura && VIGENTES.includes(c.estado),
  };
}

// ── Controlador ──────────────────────────────────────────────────────────────

export default factories.createCoreController(CITA, ({ strapi }) => ({
  async disponibilidad(ctx) {
    const q = ctx.query ?? {};
    const slug = typeof q.doctor === "string" ? q.doctor : "";
    if (!/^[a-z0-9-]{3,120}$/.test(slug)) return ctx.badRequest("Consulta inválida.");
    ctx.set("Cache-Control", "no-store");

    const cargada = await cargarAgenda(strapi, slug);
    if (!cargada) {
      ctx.body = { enLinea: false };
      return;
    }
    const { agenda, doctor } = cargada;
    const hoy = reloj(new Date(), agenda.zona).fecha;
    const desde = typeof q.desde === "string" && /^\d{4}-\d{2}-\d{2}$/.test(q.desde) && q.desde >= hoy ? q.desde : hoy;
    const dias = Math.min(Math.max(Number(q.dias) || 14, 1), agenda.diasAdelante + 1);
    const inicio = instante(desde, "00:00", agenda.zona);
    const fin = instante(sumarDias(desde, dias), "00:00", agenda.zona);
    const ocupados = await ocupadosDelMedico(strapi, doctor.documentId, agenda.duracion, inicio, fin);
    ctx.body = {
      enLinea: true,
      zona: agenda.zona,
      duracion: agenda.duracion,
      dias: horasLibres(agenda, ocupados, desde, dias),
    };
  },

  async apartar(ctx) {
    if (excedeLimite(ctx.request.ip)) {
      ctx.status = 429;
      ctx.body = { error: { status: 429, message: "Recibimos varias solicitudes seguidas. Intenta de nuevo en unos minutos." } };
      return;
    }
    const v = validarSolicitud(ctx.request.body);
    if ("error" in v) return ctx.badRequest(v.error);
    const { solicitud: s } = v;

    const cargada = await cargarAgenda(strapi, s.doctor);
    if (!cargada) return ctx.badRequest("Este médico no tiene agenda en línea. Escríbenos por WhatsApp.");
    const { agenda, doctor } = cargada;

    // Candado por médico: se vuelve a revisar que la hora siga libre justo antes de guardar.
    return enFila(s.doctor, async () => {
      const inicio = instante(s.fecha, s.hora, agenda.zona);
      const ocupados = await ocupadosDelMedico(strapi, doctor.documentId, agenda.duracion, inicio, new Date(inicio.getTime() + 864e5));
      if (!estaLibre(agenda, ocupados, s.fecha, s.hora)) {
        ctx.status = 409;
        ctx.body = { error: { status: 409, message: "Esa hora ya no está disponible. Elige otra." } };
        return;
      }
      const cuando = fechaLegible(s.fecha, s.hora);
      const token = generarTokenCita();
      const ahora = new Date().toISOString();
      const data = {
        estado: "apartada",
        doctor: doctor.documentId,
        inicio: inicio.toISOString(),
        duracionMin: agenda.duracion,
        zona: agenda.zona,
        nombre: s.nombre,
        telefono: s.telefono,
        correo: s.correo ?? undefined,
        paraQuien: s.paraQuien ?? undefined,
        motivo: s.motivo ?? undefined,
        consentimiento: true,
        consentimientoEn: ahora,
        origen: s.origen,
        pagina: s.pagina ?? undefined,
        token,
      };
      // Dos citas a la vez pueden calcular el mismo folio; el unique hace fallar a la segunda y se reintenta.
      for (let intento = 0; intento < 3; intento++) {
        const anio = Number(reloj(new Date(), agenda.zona).fecha.slice(0, 4));
        const ultimo = await strapi.db.query(CITA).findOne({
          where: { folio: { $startsWith: `CITA-${anio}-` } },
          orderBy: { folio: "desc" },
          select: ["folio"],
        });
        const folio = siguienteFolio(ultimo?.folio ?? null, anio);
        try {
          const creada = await strapi.documents(CITA).create({ data: { ...data, folio } as any });
          ctx.status = 201;
          ctx.body = { folio, token, estado: "apartada", cuando, fecha: s.fecha, hora: s.hora, zona: agenda.zona, duracion: agenda.duracion, doctor: doctor.doctorName };
          void notificarCita(strapi, { documentId: creada.documentId, folio, doctor: doctor.doctorName, cuando, nombre: s.nombre, evento: "apartada" });
          return;
        } catch (error) {
          strapi.log.warn(`[cita.apartar] intento ${intento + 1} falló con ${folio}`, error);
        }
      }
      strapi.log.error("[cita.apartar] no se pudo guardar la cita");
      return ctx.internalServerError("No pudimos apartar tu cita. Intenta de nuevo o escríbenos por WhatsApp.");
    });
  },

  async pase(ctx) {
    const c = await citaPorToken(strapi, ctx.params.token);
    if (!c) return ctx.notFound("Cita no encontrada.");
    ctx.set("Cache-Control", "no-store");
    ctx.body = pase(c);
  },

  async cancelar(ctx) {
    if (excedeLimite(ctx.request.ip)) {
      ctx.status = 429;
      ctx.body = { error: { status: 429, message: "Recibimos varias solicitudes seguidas. Intenta de nuevo en unos minutos." } };
      return;
    }
    const c = await citaPorToken(strapi, ctx.params.token);
    if (!c) return ctx.notFound("Cita no encontrada.");
    if (!pase(c).puedeCancelar) return ctx.badRequest("Esta cita ya no se puede cancelar en línea. Escríbenos por WhatsApp.");
    const motivo = typeof ctx.request.body?.motivo === "string" ? ctx.request.body.motivo.trim().slice(0, 200) : "";
    const actualizada = await strapi.documents(CITA).update({
      documentId: c.documentId,
      data: { estado: "cancelada", canceladaPor: "paciente", canceladaEn: new Date().toISOString(), motivoCancelacion: motivo || undefined } as any,
      populate: { doctor: { fields: ["doctorName", "slug"] } },
    });
    const vista = pase({ ...c, ...actualizada, doctor: c.doctor });
    void notificarCita(strapi, { documentId: c.documentId, folio: c.folio, doctor: c.doctor?.doctorName ?? "", cuando: vista.cuando, nombre: c.nombre, evento: "cancelada" });
    ctx.body = vista;
  },

  async calendario(ctx) {
    const c = await citaPorToken(strapi, ctx.params.token);
    if (!c || !esZona(c.zona)) return ctx.notFound("Cita no encontrada.");
    const vista = pase(c);
    const estado = c.estado === "confirmada" ? "Confirmada" : c.estado === "apartada" ? "Apartada, te confirmamos por WhatsApp" : "Cancelada";
    ctx.set("Content-Type", "text/calendar; charset=utf-8");
    ctx.set("Content-Disposition", `attachment; filename="cita-${c.folio}.ics"`);
    ctx.set("Cache-Control", "no-store");
    ctx.body = archivoIcs({
      folio: c.folio,
      inicio: new Date(c.inicio),
      duracion: c.duracionMin,
      titulo: `Cita con ${vista.doctor?.nombre ?? "tu médico"}`,
      lugar: vista.lugar,
      descripcion: `Folio ${c.folio}. ${estado}.`,
    });
  },
}));
