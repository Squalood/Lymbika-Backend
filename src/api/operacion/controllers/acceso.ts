/**
 * A dónde entra cada cuenta (26-dic-2026, «activo a un doctor y al entrar ve el panel de paciente»).
 *
 * - `GET /operacion/mi-acceso`: estado de la cuenta de la sesión. El dashboard lo pide cuando
 *   `/cases` no lo deja pasar, para distinguir un médico a medio activar o en revisión de un
 *   paciente. Al médico no se le dan los textos para el admin: solo qué falta, por clave.
 * - `POST /operacion/solicitud-medico`: quien se registró desde la liga para médicos pide su
 *   alta. Crea una tarea para dirección (una por cuenta) y no da rol, ficha ni acceso a casos.
 *   Con datos (multipart: nombre, whatsapp, cedula, especialidad, consentimiento y la foto `cedulaFoto`,
 *   30-dic-2026) los deja listos para activarlo con un botón; sin datos, como antes.
 *
 * - `GET /operacion/mi-entorno` (28-dic-2026, Dr. Parra: «lenta la entrada»): lo que el layout del
 *   asistente leía en tres peticiones (`/cases` para saber si entra y su doctor, y `/users/me` dos
 *   veces) en una sola. `acceso` = lo mismo que respondería `GET /cases` (el rol tiene `case.find`);
 *   `doctorAsignado` y `vista` = lo mismo que su `meta.doctorAsignado` y `meta.vista`. No
 *   trae datos de pacientes. Sin caché: cada petición lee la cuenta y el rol de esa sesión.
 *
 * Las tres van con `auth: false` y validan el JWT aquí (`usuarioDeSesion`), como
 * pos-admin/mis-permisos: así no hay que darle permisos nuevos al rol Authenticated.
 */

import fs from "node:fs/promises";
import { AltaInvalida } from "../../alta-medico/utils/alta-medico";
import { correoSolicitud, excedeLimiteSolicitud, validarFotoCedula, validarSolicitud, type DatosSolicitud } from "../utils/solicitud-medico";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { claveSolicitud, diagnosticarCuenta, usuarioDeSesion } from "../utils/acceso-medico";
import { alcanceDe, dirigeConFicha } from "../../case/utils/alcance";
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

  /** Lo que ya mandó en su registro corto; null = todavía le falta. */
  async function datosEnviados(id: number) {
    const m = (await strapi.db.query(USER).findOne({ where: { id }, select: ["membreteMedico"] }))?.membreteMedico;
    return m?.cedula && m?.nombre ? { nombre: String(m.nombre), cedula: String(m.cedula), especialidad: m.especialidad ? String(m.especialidad) : null } : null;
  }

  return {
    async miAcceso(ctx: any) {
      const u = await usuarioDeSesion(strapi, ctx);
      if (!u) return ctx.unauthorized("La sesión no es válida o ya venció.");
      const e = await estadoDe(u);
      if (!e) return ctx.unauthorized("La sesión no es válida.");
      ctx.body = { data: e };
    },

    async miEntorno(ctx: any) {
      const s = await usuarioDeSesion(strapi, ctx);
      if (!s) return ctx.unauthorized("La sesión no es válida o ya venció.");
      const u = await strapi.db.query(USER).findOne({
        where: { id: s.id },
        select: ["id", "username", "firstName", "lastName", "nivelEquipo", "areasTrabajo", "vistaMedico"],
        populate: {
          role: { select: ["id"] },
          doctor: { select: ["documentId", "doctorName", "slug"] },
          asisteA: { select: ["documentId", "doctorName"] },
        },
      });
      if (!u) return ctx.unauthorized("La sesión no es válida.");
      const permiso = u.role?.id
        ? await strapi.db.query("plugin::users-permissions.permission").findOne({ where: { role: u.role.id, action: "api::case.case.find" }, select: ["id"] })
        : null;
      // Mismo alcance que `GET /cases` (dirección con ficha en su vista de dirección: sin doctor) y su
      // `meta.vista` (solo dirección con ficha), para que «Atender como médico» siga igual.
      const alcance = alcanceDe(u);
      const vista = dirigeConFicha(u) ? { ficha: { documentId: u.doctor.documentId, doctorName: u.doctor.doctorName }, actual: u.vistaMedico ? "medico" : "direccion" } : null;
      ctx.set("Cache-Control", "private, no-store");
      ctx.body = {
        data: {
          acceso: permiso ? "ok" : "sin-permiso",
          doctorAsignado: alcance ? { documentId: alcance.documentId, doctorName: alcance.doctorName, ...(alcance.asistente ? { asistente: true } : {}) } : null,
          doctor: u.doctor?.documentId ? { documentId: u.doctor.documentId, doctorName: u.doctor.doctorName ?? null, slug: u.doctor.slug ?? null } : null,
          username: u.username ?? null,
          firstName: u.firstName ?? null,
          lastName: u.lastName ?? null,
          nivelEquipo: u.nivelEquipo ?? null,
          areasTrabajo: Array.isArray(u.areasTrabajo) ? u.areasTrabajo : [],
          vista,
        },
      };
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
      if (antes.estado !== "cliente" && antes.estado !== "en_revision") return (ctx.body = { data: antes });

      const body = (ctx.request.body ?? {}) as Record<string, unknown>;
      const conDatos = body.nombre !== undefined || body.cedula !== undefined;
      if (!conDatos && antes.estado === "en_revision") return (ctx.body = { data: { ...antes, datos: await datosEnviados(u.id) } });
      let datos: DatosSolicitud | null = null;
      const f = [ctx.request.files?.cedulaFoto].flat()[0] as any;
      const foto = f ? { nombre: String(f.originalFilename ?? f.name ?? "cedula"), mime: String(f.mimetype ?? f.type ?? ""), bytes: Number(f.size) || 0 } : null;
      if (conDatos) {
        try {
          datos = validarSolicitud(body);
          validarFotoCedula(foto);
        } catch (e) {
          if (e instanceof AltaInvalida) return ctx.badRequest(e.message);
          throw e;
        }
        if (excedeLimiteSolicitud(u.id)) return ctx.tooManyRequests("Demasiados envíos. Intenta en una hora o escríbenos por WhatsApp.");
        await strapi.db.query(USER).update({
          where: { id: u.id },
          data: { whatsapp: datos.whatsapp, membreteMedico: { nombre: datos.nombre, especialidad: datos.especialidad, cedula: datos.cedula, correo: u.email } },
        });
      }

      let correo: boolean | undefined;
      if (datos && f) {
        correo = false;
        const para = (process.env.ALTA_MEDICO_EMAILS || process.env.CASE_NOTIFY_EMAILS || "").split(",").map((c) => c.trim()).filter(Boolean);
        if (process.env.SMTP_HOST && para.length) {
          try {
            const c = correoSolicitud(datos, u.email, `${(process.env.CLIENT_URL ?? "").replace(/\/$/, "")}/dashboard/configuracion`);
            const content = await fs.readFile(f.filepath ?? f.path);
            await strapi.plugin("email").service("email").send({ to: para, replyTo: u.email, subject: c.asunto, text: c.texto, html: c.html, attachments: [{ filename: foto!.nombre, content, contentType: foto!.mime }] });
            correo = true;
          } catch (error) {
            strapi.log.error("[acceso] no se pudo mandar la cédula por correo", error);
          }
        }
      }

      // Dirección activa a los doctores: la tarea va a quien dirige (si hay); si no, al reparto normal.
      const lider = await strapi.db.query(USER).findOne({
        where: { nivelEquipo: "direccion", blocked: { $ne: true } },
        select: ["id"],
        orderBy: { id: "asc" },
      });
      const tarea = {
        titulo: `Activar médico: ${datos ? `${datos.nombre} · ` : "se registró "}${u.email}`.slice(0, 200),
        tipo: "administracion" as const,
        origen: "medico" as const,
        vencimiento: sumarDias(hoyLocal(), 1),
        motivo: [
          "Se registró desde la liga para médicos y espera su alta.",
          datos
            ? `Verifica su cédula (${correo ? "la foto llegó por correo" : "la foto NO llegó por correo: pídesela por WhatsApp"}) y pulsa «Activar» en Configuración › Doctores.`
            : "Verifica quién es y, si corresponde, en Configuración › Doctores escribe su correo, elige su ficha y pulsa «Activar doctor».",
          "Hasta entonces no tiene rol ni acceso a pacientes.",
        ].join("\n"),
        opKey: claveSolicitud(u.documentId),
        responsableFijoId: lider?.id ?? null,
        autorId: u.id,
      };
      const alta = await crearTareaServidor(strapi, tarea);
      // Se registró primero y mandó sus datos después: la misma tarea dice ya qué hacer.
      if (!alta.creada && datos) {
        await strapi.db.query("api::tarea.tarea").updateMany({
          where: { opKey: tarea.opKey, estado: { $in: ["pendiente", "en_curso", "bloqueada"] } },
          data: { titulo: tarea.titulo, motivo: tarea.motivo },
        });
      }
      strapi.log.info(`[acceso] solicitud de alta de médico (${u.documentId})`);
      ctx.body = { data: { ...((await estadoDe(u)) ?? antes), datos: await datosEnviados(u.id), ...(correo === undefined ? {} : { correo }) } };
    },
  };
};
