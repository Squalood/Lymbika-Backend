/**
 * A dónde entra cada cuenta (26-dic-2026, «activo a un doctor y al entrar ve el panel de paciente»).
 *
 * - `GET /operacion/mi-acceso`: estado de la cuenta de la sesión. El dashboard lo pide cuando
 *   `/cases` no lo deja pasar, para distinguir un médico a medio activar o en revisión de un
 *   paciente. Al médico no se le dan los textos para el admin: solo qué falta, por clave.
 * - `POST /operacion/solicitud-medico`: quien se registró desde la liga para médicos pide su
 *   alta. Crea una tarea para dirección (una por cuenta) y no da rol, ficha ni acceso a casos.
 *
 * Las dos van con `auth: false` y validan el JWT aquí (`usuarioDeSesion`), como
 * pos-admin/mis-permisos: así no hay que darle permisos nuevos al rol Authenticated.
 */

import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { claveSolicitud, diagnosticarCuenta, usuarioDeSesion } from "../utils/acceso-medico";
import { dirigeConFicha } from "../../case/utils/alcance";
import { crearTareaServidor } from "../utils/tareas";

const USER = "plugin::users-permissions.user";

type Estado = "medico_activo" | "medico_pendiente" | "en_revision" | "equipo" | "cliente";

export default ({ strapi }: { strapi: any }) => {
  async function estadoDe(u: { id: number; documentId: string }) {
    const d = await diagnosticarCuenta(strapi, u.id);
    if (!d) return null;
    let estado: Estado;
    if (d.ligada) estado = d.faltan.length ? "medico_pendiente" : "medico_activo";
    else if (!d.faltan.some((f) => f.clave === "rol")) estado = "equipo";
    else {
      const solicitud = await strapi.db.query("api::tarea.tarea").findOne({ where: { opKey: claveSolicitud(u.documentId) }, select: ["id"] });
      estado = solicitud ? "en_revision" : "cliente";
    }
    return { estado, pendientes: estado === "medico_pendiente" ? d.faltan.map((f) => f.clave) : [] };
  }

  return {
    async miAcceso(ctx: any) {
      const u = await usuarioDeSesion(strapi, ctx);
      if (!u) return ctx.unauthorized("La sesión no es válida o ya venció.");
      const e = await estadoDe(u);
      if (!e) return ctx.unauthorized("La sesión no es válida.");
      ctx.body = { data: e };
    },

    /**
     * Dirección con ficha de doctor cambia entre ver todo (dirección) y atender solo a sus pacientes
     * (médico). Se guarda en su usuario: el límite lo aplica Strapi en `alcanceDe` y se recuerda en
     * cualquier dispositivo. A nadie más le sirve: 403 (no amplía el alcance de nadie).
     */
    async miVista(ctx: any) {
      const u = await usuarioDeSesion(strapi, ctx);
      if (!u) return ctx.unauthorized("La sesión no es válida o ya venció.");
      const vista = ctx.request.body?.data?.vista;
      if (vista !== "medico" && vista !== "direccion") return ctx.badRequest("La vista es «medico» o «direccion».");
      const fila = await strapi.db.query(USER).findOne({ where: { id: u.id }, select: ["id", "nivelEquipo", "vistaMedico"], populate: { doctor: { select: ["documentId", "doctorName"] } } });
      if (!dirigeConFicha(fila)) return ctx.forbidden("Solo dirección con ficha de doctor cambia de vista.");
      if (Boolean(fila.vistaMedico) !== (vista === "medico")) await strapi.db.query(USER).update({ where: { id: u.id }, data: { vistaMedico: vista === "medico" } });
      ctx.body = { data: { vista, ficha: fila.doctor } };
    },

    async solicitudMedico(ctx: any) {
      const u = await usuarioDeSesion(strapi, ctx);
      if (!u) return ctx.unauthorized("La sesión no es válida o ya venció.");
      const antes = await estadoDe(u);
      if (!antes) return ctx.unauthorized("La sesión no es válida.");
      // Ya es médico (activo o a medias) o del equipo: no hay nada que solicitar.
      if (antes.estado !== "cliente") return (ctx.body = { data: antes });

      // Dirección activa a los doctores: la tarea va a quien dirige (si hay); si no, al reparto normal.
      const lider = await strapi.db.query(USER).findOne({
        where: { nivelEquipo: "direccion", blocked: { $ne: true } },
        select: ["id"],
        orderBy: { id: "asc" },
      });
      await crearTareaServidor(strapi, {
        titulo: `Activar médico que se registró: ${u.email}`.slice(0, 200),
        tipo: "administracion",
        origen: "medico",
        vencimiento: sumarDias(hoyLocal(), 1),
        motivo: [
          "Se registró desde la liga para médicos y espera su alta.",
          "Verifica quién es y, si corresponde, en Configuración › Doctores escribe su correo, elige su ficha y pulsa «Activar doctor».",
          "Hasta entonces no tiene rol ni acceso a pacientes.",
        ].join("\n"),
        opKey: claveSolicitud(u.documentId),
        responsableFijoId: lider?.id ?? null,
        autorId: u.id,
      });
      strapi.log.info(`[acceso] solicitud de alta de médico (${u.documentId})`);
      ctx.body = { data: (await estadoDe(u)) ?? antes };
    },
  };
};
