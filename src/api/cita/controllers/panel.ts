/**
 * Citas del agendador en el dashboard, con sesión (dic-2026, Adrián):
 *
 * - GET  /citas/panel?vista=por_confirmar|proximas|anteriores|agenda&doctor=&page=
 * - GET  /citas/panel?folio=CITA-2026-000012   una sola, en cualquier estado (el asistente al confirmar)
 * - POST /citas/panel                          { data: { caso, doctor, inicio, duracion } }  cita de un caso
 * - POST /citas/panel/:documentId/estado   { data: { accion, motivo? } }
 *
 * Alcance (el mismo criterio que los casos): el equipo ve todas; un médico de la red, o quien le
 * asiste, solo las suyas. Quien dirige y además tiene ficha de médico ve todas, y en «agenda» las
 * suyas. Lo que se puede hacer con cada cita se decide en `utils/panel.ts`.
 */
import { casoVisible, doctorDelUsuario, nombreDeUsuario, CAMPOS_USUARIO, type DoctorAsignado } from "../../case/utils/alcance";
import { esSoloDoctor } from "../../operacion/utils/equipo";
import { citasApartadas } from "../../operacion/utils/citas-apartadas";
import { enlaceWhatsapp } from "../../operacion/utils/trabajo";
import { ZONAS, fechaLegible, reloj } from "../utils/agendador";
import { crearCita } from "../utils/crear";
import { enFila } from "../utils/limites";
import { lugarDe } from "../utils/lugar";
import { notificarCita } from "../utils/notificar-cita";
import { ESTADO_DE, VISTAS, accionesDe, esAccion, filtroDeVista, mensajeWhatsapp, motivoDeRechazo, type VistaCitas } from "../utils/panel";

const CITA = "api::cita.cita";
const DOC_ID = /^[a-z0-9]{20,32}$/;
const POR_PAGINA = 50;
const FOLIO = /^CITA-\d{4}-\d{6}$/;
const POPULATE = {
  doctor: { fields: ["doctorName", "slug"], populate: { landing: { populate: { hospital: { fields: ["hospitalName", "direccion"] } } } } },
  atendidaPor: { fields: CAMPOS_USUARIO.filter((c) => !["id", "documentId"].includes(c)) },
};

type Alcance = { propio: DoctorAsignado | null; soloSuyas: boolean };

async function alcanceDelUsuario(strapi: any, userId: number): Promise<Alcance> {
  const propio = await doctorDelUsuario(strapi, userId);
  return { propio, soloSuyas: Boolean(propio && (propio.asistente || (await esSoloDoctor(strapi, userId)))) };
}

function serializar(c: any, ahora = new Date()) {
  const inicio = new Date(c.inicio);
  const r = reloj(inicio, c.zona);
  const cita = {
    documentId: c.documentId as string,
    folio: c.folio as string,
    estado: c.estado,
    inicio: inicio.toISOString(),
    fecha: r.fecha,
    hora: r.hora,
    cuando: fechaLegible(r.fecha, r.hora),
    duracion: c.duracionMin,
    doctor: c.doctor ? { documentId: c.doctor.documentId, nombre: String(c.doctor.doctorName ?? "").trim() } : null,
    lugar: lugarDe(c.doctor),
    paciente: c.nombre,
    telefono: c.telefono,
    correo: c.correo ?? null,
    paraQuien: c.paraQuien ?? null,
    motivo: c.motivo ?? null,
    canceladaPor: c.canceladaPor ?? null,
    motivoCancelacion: c.motivoCancelacion ?? null,
    atendidaPor: c.atendidaPor ? nombreDeUsuario(c.atendidaPor) : null,
    acciones: accionesDe(c.estado, inicio, ahora),
  };
  return { ...cita, whatsapp: enlaceWhatsapp(c.telefono, mensajeWhatsapp({ ...cita, doctor: cita.doctor?.nombre ?? "su médico" })) };
}

export default ({ strapi }) => ({
  async listar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const q = ctx.query ?? {};
    const vista: VistaCitas = VISTAS.includes(q.vista) ? q.vista : "por_confirmar";
    const { propio, soloSuyas } = await alcanceDelUsuario(strapi, user.id);
    if (vista === "agenda" && !propio) return ctx.forbidden("La agenda es de los médicos: pide que liguen tu usuario a tu ficha.");

    const pedido = typeof q.doctor === "string" && DOC_ID.test(q.doctor) ? q.doctor : null;
    const doctor = soloSuyas || vista === "agenda" ? propio!.documentId : pedido;
    const deDoctor = (id: string | null) => (id ? { doctor: { documentId: { $eq: id } } } : {});
    const folio = typeof q.folio === "string" && FOLIO.test(q.folio) ? q.folio : null;
    const filters = { $and: [folio ? { folio: { $eq: folio } } : filtroDeVista(vista), deDoctor(doctor)] };
    const page = Math.max(1, Number.parseInt(String(q.page ?? "1"), 10) || 1);

    const [citas, total, porConfirmar, agendas] = await Promise.all([
      strapi.documents(CITA).findMany({
        filters,
        populate: POPULATE,
        sort: [vista === "anteriores" ? "inicio:desc" : "inicio:asc"],
        limit: POR_PAGINA,
        start: (page - 1) * POR_PAGINA,
      }),
      strapi.documents(CITA).count({ filters }),
      strapi.documents(CITA).count({ filters: { $and: [filtroDeVista("por_confirmar"), deDoctor(soloSuyas ? propio!.documentId : null)] } }),
      strapi.documents("api::agenda-cita.agenda-cita").findMany({ filters: deDoctor(soloSuyas || vista === "agenda" ? propio!.documentId : null), populate: { doctor: { fields: ["doctorName"] } }, limit: 200 }),
    ]);
    const ahora = new Date();
    ctx.set("Cache-Control", "no-store");
    ctx.body = {
      data: citas.map((c: any) => serializar(c, ahora)),
      meta: {
        total,
        page,
        pageCount: Math.max(1, Math.ceil(total / POR_PAGINA)),
        porConfirmar,
        // Médicos con agenda en línea que ve este usuario: el filtro del equipo, o él mismo.
        doctores: agendas
          .filter((a: any) => a.doctor)
          .map((a: any) => ({ documentId: a.doctor.documentId, nombre: String(a.doctor.doctorName ?? "").trim() }))
          .sort((a: any, b: any) => a.nombre.localeCompare(b.nombre, "es")),
      },
    };
  },

  /**
   * Cita acordada con el paciente de un caso (asistente, al aprobarse). Nace confirmada: el paciente
   * ya eligió la hora y el equipo la aprobó. Pasa por la fila del médico y no se encima con ninguna;
   * si el caso ya tenía una por venir, se mueve esa. Repetirla con los mismos datos no duplica.
   */
  async crear(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const d = ctx.request.body?.data ?? {};
    const inicio = new Date(typeof d.inicio === "string" ? d.inicio : "");
    const duracion = Number(d.duracion);
    if (!DOC_ID.test(String(d.caso ?? "")) || !DOC_ID.test(String(d.doctor ?? "")) || Number.isNaN(inicio.getTime()) || !Number.isInteger(duracion) || duracion < 10 || duracion > 180) {
      return ctx.badRequest("Indica el caso, el médico, la hora y la duración.");
    }
    if (inicio.getTime() <= Date.now()) return ctx.badRequest("Ese horario ya pasó.");
    const { propio, soloSuyas } = await alcanceDelUsuario(strapi, user.id);
    const [visible, medico, agenda] = await Promise.all([
      casoVisible(strapi, d.caso, soloSuyas ? propio : null),
      strapi.documents("api::doctor.doctor").findOne({ documentId: d.doctor, fields: ["slug"] }),
      strapi.documents("api::agenda-cita.agenda-cita").findFirst({ filters: { doctor: { documentId: { $eq: d.doctor } } }, fields: ["zona"] }),
    ]);
    if (!visible || !medico || (soloSuyas && d.doctor !== propio!.documentId)) return ctx.notFound("No encontré ese caso o ese médico.");

    return enFila(medico.slug ?? d.doctor, async () => {
      const fin = new Date(inicio.getTime() + duracion * 60_000);
      const apartadas = await citasApartadas(strapi, d.doctor, new Date(inicio.getTime() - 864e5), fin);
      const choca = apartadas.find((a) => a.caso !== d.caso && new Date(a.inicio).getTime() + (a.duracion ?? duracion) * 60_000 > inicio.getTime());
      if (choca) {
        ctx.status = 409;
        ctx.body = { data: null, error: { status: 409, name: "ConflictError", message: `Esa hora ya está apartada${choca.folio ? ` (${choca.folio})` : ""}. Busca otra.` } };
        return;
      }
      const caso = await strapi.documents("api::case.case").findOne({ documentId: d.caso, fields: ["fullName", "phone", "email", "consent", "consentAt"] });
      const datos = {
        estado: "confirmada",
        doctor: d.doctor,
        inicio: inicio.toISOString(),
        duracionMin: duracion,
        zona: agenda?.zona ?? ZONAS[0],
        atendidaPor: user.id,
      };
      const previa = await strapi.documents(CITA).findFirst({
        filters: { caso: { documentId: { $eq: d.caso } }, estado: { $in: ["apartada", "confirmada"] }, inicio: { $gt: new Date().toISOString() } },
        fields: ["documentId"],
        sort: ["inicio:asc"],
      });
      const guardada = previa
        ? await strapi.documents(CITA).update({ documentId: previa.documentId, data: datos as any })
        : await crearCita(strapi, {
            ...datos,
            nombre: String(caso.fullName ?? "").trim() || "Paciente",
            telefono: String(caso.phone ?? "").trim() || "Sin teléfono",
            correo: caso.email ?? undefined,
            consentimiento: Boolean(caso.consent),
            consentimientoEn: caso.consentAt ?? undefined,
            origen: "panel",
            caso: d.caso,
          });
      if (!guardada) return ctx.internalServerError("No se pudo guardar la cita. Intenta de nuevo.");
      ctx.status = previa ? 200 : 201;
      ctx.body = { data: serializar(await strapi.documents(CITA).findOne({ documentId: guardada.documentId, populate: POPULATE })) };
    });
  },

  async cambiarEstado(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const { documentId } = ctx.params;
    const cuerpo = ctx.request.body?.data ?? {};
    const accion = cuerpo.accion;
    if (!DOC_ID.test(documentId) || !esAccion(accion)) return ctx.badRequest("Solicitud inválida.");
    const motivo = typeof cuerpo.motivo === "string" ? cuerpo.motivo.trim().replace(/\s+/g, " ").slice(0, 200) : "";
    if (accion === "cancelar" && motivo.length < 3) return ctx.badRequest("Escribe por qué se cancela.");

    const { propio, soloSuyas } = await alcanceDelUsuario(strapi, user.id);
    const leer = () => strapi.documents(CITA).findOne({ documentId, populate: POPULATE });
    const previa = await leer();
    // La ajena se ve igual que la que no existe.
    if (!previa || (soloSuyas && previa.doctor?.documentId !== propio!.documentId)) return ctx.notFound("Cita no encontrada.");

    // Misma fila que apartar y cancelar del paciente: se vuelve a leer para no pisar otro cambio.
    return enFila(previa.doctor?.slug ?? documentId, async () => {
      const cita = await leer();
      if (!cita) return ctx.notFound("Cita no encontrada.");
      const inicio = new Date(cita.inicio);
      if (!accionesDe(cita.estado, inicio).includes(accion)) {
        ctx.status = 409;
        ctx.body = { data: serializar(cita), error: { status: 409, name: "ConflictError", message: motivoDeRechazo(cita.estado, inicio) } };
        return;
      }
      const actualizada = await strapi.documents(CITA).update({
        documentId,
        data: { estado: ESTADO_DE[accion], atendidaPor: user.id, ...(accion === "cancelar" && { canceladaPor: "equipo", motivoCancelacion: motivo }) } as any,
        populate: POPULATE,
      });
      const vista = serializar(actualizada);
      if (accion === "cancelar") {
        void notificarCita(strapi, { folio: vista.folio, doctor: vista.doctor?.nombre ?? "", doctorId: vista.doctor?.documentId ?? null, cuando: vista.cuando, nombre: vista.paciente, evento: "cancelada_equipo", porUsuario: user.id });
      }
      ctx.body = { data: vista };
    });
  },
});
