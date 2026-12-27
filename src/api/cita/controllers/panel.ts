/**
 * Citas del agendador en el dashboard, con sesión (dic-2026, Adrián):
 *
 * - GET  /citas/panel?vista=por_confirmar|proximas|anteriores|agenda&doctor=&page=
 * - POST /citas/panel/:documentId/estado   { data: { accion, motivo? } }
 *
 * Alcance (el mismo criterio que los casos): el equipo ve todas; un médico de la red, o quien le
 * asiste, solo las suyas. Quien dirige y además tiene ficha de médico ve todas, y en «agenda» las
 * suyas. Lo que se puede hacer con cada cita se decide en `utils/panel.ts`.
 */
import { doctorDelUsuario, nombreDeUsuario, CAMPOS_USUARIO, type DoctorAsignado } from "../../case/utils/alcance";
import { esSoloDoctor } from "../../operacion/utils/equipo";
import { enlaceWhatsapp } from "../../operacion/utils/trabajo";
import { fechaLegible, reloj } from "../utils/agendador";
import { enFila } from "../utils/limites";
import { lugarDe } from "../utils/lugar";
import { notificarCita } from "../utils/notificar-cita";
import { ESTADO_DE, VISTAS, accionesDe, esAccion, filtroDeVista, mensajeWhatsapp, motivoDeRechazo, type VistaCitas } from "../utils/panel";

const CITA = "api::cita.cita";
const DOC_ID = /^[a-z0-9]{20,32}$/;
const POR_PAGINA = 50;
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
    const filters = { $and: [filtroDeVista(vista), deDoctor(doctor)] };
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
