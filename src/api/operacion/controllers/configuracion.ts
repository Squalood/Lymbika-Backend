/**
 * Configuración de la operación para dirección (/dashboard/configuracion),
 * para no usar el admin de Strapi. Solo `nivelEquipo` direccion o
 * direccion_medica (Dr. Parra y Dra. Calleros). Escribe en los mismos datos que
 * ya existen, sin duplicar: perfil del usuario (users-permissions), Agenda de
 * médico, el procedimiento `triage-whatsapp` y los Ajustes de operación.
 *
 * - GET  /operacion/configuracion                    todo lo de la pantalla
 * - POST /operacion/configuracion/equipo             alta (usuario existente por correo o nuevo)
 * - PUT  /operacion/configuracion/equipo/:documentId edición y activar/desactivar
 * - POST /operacion/configuracion/doctores           activa a un doctor: liga su cuenta (por correo) a su ficha y le da rol
 * - POST /operacion/configuracion/solicitudes/:documentId activa a un médico que mandó su registro corto
 * - POST /operacion/configuracion/agendas            agenda de un médico
 * - PUT  /operacion/configuracion/agendas/:documentId
 * - PUT  /operacion/configuracion/triage             responsable, respaldo y sus bloques
 * - PUT  /operacion/configuracion/citas              quién coordina las citas de especialidad (y respaldo)
 * - PUT  /operacion/configuracion/rutinas            correo encendido/apagado ({ correoRutinas }),
 *                                                    o funciones y horarios del equipo ({ personas: [...] })
 * - POST /operacion/configuracion/rutinas/vista-previa lee el documento de rutinas (.docx o .json) sin guardar
 *
 * Cada cambio queda en la bitácora (actividad `sistema`, sin caso) con quién lo
 * hizo, lo de antes y lo de después. Nunca se registra una contraseña.
 */

import crypto from "node:crypto";
import { CAMPOS_USUARIO, nombreDeUsuario } from "../../case/utils/alcance";
import { CLAVE_TRIAGE } from "../utils/alertas";
import { CLAVE_CITAS } from "../utils/citas";
import { correoApagadoEnServidor, guardarAjustes, leerAjustes, leerFunciones } from "../utils/ajustes";
import { EstructuraInvalida, coincidir, normalizarEstructura, type PerfilSugerido } from "../utils/funciones";
import { CATALOGO_REGISTROS } from "../utils/registros";
import { DocxInvalido, leerDocx, parsearRutinas } from "../utils/rutinas-docx";
import { RUTINAS } from "../utils/reloj";
import { estadoCorreoHoy } from "../utils/correo-hoy";
import { cargarEquipoConDireccion } from "../utils/equipo";
import { horaManana, recibeCorreoManana } from "../utils/manana";
import { hoyLocal } from "../../case/utils/fechas";
import { ABIERTAS, fechaValida, leerMotivo, motivoArchivo, nuevoLote, resumen, seleccionar } from "../utils/archivar";
import { AREAS } from "../utils/tipos";
import { AcuerdoInvalido, normalizarAcuerdos } from "../utils/acuerdos";
import { leerLineasPOS } from "../utils/metricas-pos";
import { sumarDias } from "../../case/utils/fechas";
import { normalNombre, slugDe } from "../../alta-medico/utils/alta-medico";
import { PREFIJO_SOLICITUD, claveSolicitud, diagnosticarCuenta } from "../utils/acceso-medico";
import { SIN_AVISOS_MEDICO } from "../../entrega/utils/avisos-medico";

const USER = "plugin::users-permissions.user";
const AGENDA = "api::agenda-medico.agenda-medico";
const PROC = "api::procedimiento.procedimiento";
const TAREA = "api::tarea.tarea";
const NIVELES = ["operativo", "control", "tecnico", "direccion_medica", "direccion"] as const;
const TIPOS_AGENDA = ["google", "doctoralia", "whatsapp"] as const;
const DIAS = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CAMPOS_PERFIL = [...CAMPOS_USUARIO, "email", "whatsapp", "horasJornada", "bloqueInicio", "bloqueFin", "areasTrabajo", "nivelEquipo", "veConfidencial", "blocked"];

class Invalido extends Error {}

/** Solicitudes activándose ahora: dos toques seguidos no crean dos fichas. */
const activando = new Set<string>();

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const minutos = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Roles del equipo: los que pueden leer casos (igual que verificarAcceso del dashboard). */
async function rolesDelEquipo(strapi: any) {
  const permisos = await strapi.db.query("plugin::users-permissions.permission").findMany({
    where: { action: "api::case.case.find" },
    populate: { role: { select: ["id", "name", "type"] } },
  });
  const vistos = new Map<number, { id: number; nombre: string }>();
  for (const p of permisos) if (p.role?.id && !vistos.has(p.role.id)) vistos.set(p.role.id, { id: p.role.id, nombre: p.role.name });
  return [...vistos.values()];
}

async function puedeConfigurar(strapi: any, userId: number) {
  const u = await strapi.db.query(USER).findOne({ where: { id: userId }, select: ["nivelEquipo", "blocked"] });
  return Boolean(u && !u.blocked && ["direccion", "direccion_medica"].includes(u.nivelEquipo));
}

const dtoPersona = (u: any) => ({
  documentId: u.documentId,
  nombre: u.firstName ?? "",
  apellido: u.lastName ?? "",
  nombreCompleto: nombreDeUsuario(u),
  email: u.email ?? null,
  whatsapp: u.whatsapp ?? null,
  horasJornada: u.horasJornada == null ? null : Number(u.horasJornada),
  bloqueInicio: u.bloqueInicio ?? null,
  bloqueFin: u.bloqueFin ?? null,
  areas: Array.isArray(u.areasTrabajo) ? u.areasTrabajo : [],
  nivel: u.nivelEquipo ?? null,
  veConfidencial: Boolean(u.veConfidencial),
  activo: !u.blocked,
  rol: u.role ? { id: u.role.id, nombre: u.role.name } : null,
});

/**
 * Valida los campos de perfil que llegan del formulario. Solo los presentes;
 * nada más del cuerpo pasa (ni rol, ni contraseña, ni membresía).
 */
function perfilValido(d: any, parcial = true): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (d.nombre !== undefined) {
    const n = texto(d.nombre, 60);
    if (!n) throw new Invalido("El nombre es obligatorio.");
    out.firstName = n;
  }
  if (d.apellido !== undefined) out.lastName = texto(d.apellido, 60) || null;
  if (d.email !== undefined) {
    const e = texto(d.email, 120).toLowerCase();
    if (!CORREO.test(e)) throw new Invalido("Correo inválido.");
    out.email = e;
  }
  if (d.whatsapp !== undefined) {
    const w = String(d.whatsapp ?? "").replace(/\D/g, "");
    if (w && w.length !== 10) throw new Invalido("El WhatsApp debe tener 10 dígitos.");
    out.whatsapp = w || null;
  }
  if (d.horasJornada !== undefined) {
    const h = d.horasJornada === null || d.horasJornada === "" ? null : Number(d.horasJornada);
    if (h !== null && (!Number.isFinite(h) || h < 0 || h > 12)) throw new Invalido("La jornada debe ser de 0 a 12 horas.");
    out.horasJornada = h;
  }
  if (d.bloqueInicio !== undefined || d.bloqueFin !== undefined) {
    const ini = d.bloqueInicio ? String(d.bloqueInicio) : null;
    const fin = d.bloqueFin ? String(d.bloqueFin) : null;
    if (Boolean(ini) !== Boolean(fin)) throw new Invalido("El bloque de horario lleva inicio y fin (o ninguno).");
    if (ini && fin && (!HHMM.test(ini) || !HHMM.test(fin) || minutos(ini) >= minutos(fin))) throw new Invalido("Bloque inválido: usa HH:MM y que el inicio sea antes del fin.");
    out.bloqueInicio = ini;
    out.bloqueFin = fin;
  }
  if (d.areas !== undefined) {
    if (!Array.isArray(d.areas) || d.areas.some((a: unknown) => !(AREAS as readonly string[]).includes(String(a)))) throw new Invalido("Áreas inválidas.");
    out.areasTrabajo = [...new Set(d.areas.map(String))];
  }
  if (d.nivel !== undefined) {
    if (!(NIVELES as readonly string[]).includes(d.nivel)) throw new Invalido("Nivel inválido.");
    out.nivelEquipo = d.nivel;
  }
  if (d.veConfidencial !== undefined) out.veConfidencial = d.veConfidencial === true;
  if (d.activo !== undefined) out.blocked = d.activo !== true;
  if (!parcial && !out.firstName) throw new Invalido("El nombre es obligatorio.");
  return out;
}

function horarioValido(h: unknown) {
  if (h == null) return null;
  if (typeof h !== "object" || Array.isArray(h)) throw new Invalido("Horario inválido.");
  const out: Record<string, Array<[string, string]>> = {};
  for (const [dia, tramos] of Object.entries(h as Record<string, unknown>)) {
    if (!DIAS.includes(dia)) throw new Invalido(`Día inválido: ${dia}.`);
    if (!Array.isArray(tramos)) throw new Invalido("Horario inválido.");
    const ok = tramos.map((t) => {
      if (!Array.isArray(t) || t.length !== 2 || !HHMM.test(String(t[0])) || !HHMM.test(String(t[1])) || minutos(String(t[0])) >= minutos(String(t[1]))) {
        throw new Invalido(`Tramo inválido el ${dia}: usa HH:MM y que el inicio sea antes del fin.`);
      }
      return [String(t[0]), String(t[1])] as [string, string];
    });
    if (ok.length) out[dia] = ok;
  }
  return out;
}

function agendaValida(d: any, parcial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (d.tipo !== undefined || !parcial) {
    if (!(TIPOS_AGENDA as readonly string[]).includes(d.tipo)) throw new Invalido("Tipo de agenda inválido (google, doctoralia o whatsapp).");
    out.tipo = d.tipo;
  }
  if (d.calendarioId !== undefined) out.calendarioId = texto(d.calendarioId, 200) || null;
  if (d.enlaceDoctoralia !== undefined) {
    const e = texto(d.enlaceDoctoralia, 500);
    if (e && !/^https:\/\/(www\.)?doctoralia\.com\.mx\//.test(e)) throw new Invalido("El enlace de Doctoralia debe empezar con https://www.doctoralia.com.mx/");
    out.enlaceDoctoralia = e || null;
  }
  if (d.whatsapp !== undefined) {
    const w = String(d.whatsapp ?? "").replace(/\D/g, "");
    if (w && w.length !== 10) throw new Invalido("El WhatsApp del médico debe tener 10 dígitos.");
    out.whatsapp = w || null;
  }
  if (d.duracionMin !== undefined) {
    const n = Number(d.duracionMin);
    if (!Number.isInteger(n) || n < 10 || n > 240) throw new Invalido("La duración de la consulta va de 10 a 240 minutos.");
    out.duracionMin = n;
  }
  if (d.horario !== undefined) out.horario = horarioValido(d.horario);
  if (d.activo !== undefined) out.activo = d.activo === true;
  if (d.notas !== undefined) out.notas = texto(d.notas, 1000) || null;
  const tipo = (out.tipo ?? d.tipoActual) as string | undefined;
  if (tipo === "google" && out.calendarioId === null) throw new Invalido("Con Google Calendar, el calendario es obligatorio.");
  if (tipo === "doctoralia" && out.enlaceDoctoralia === null) throw new Invalido("Con Doctoralia, el enlace es obligatorio.");
  if (tipo === "whatsapp" && out.whatsapp === null) throw new Invalido("Con agenda por WhatsApp, el número del médico es obligatorio.");
  return out;
}

const soloCambios = (antes: Record<string, unknown>, despues: Record<string, unknown>) =>
  Object.fromEntries(Object.keys(despues).filter((k) => JSON.stringify(antes[k] ?? null) !== JSON.stringify(despues[k] ?? null)).map((k) => [k, { de: antes[k] ?? null, a: despues[k] ?? null }]));

export default ({ strapi }) => {
  async function registrar(autorId: number, seccion: string, objetivo: string, descripcion: string, cambios: Record<string, unknown>) {
    try {
      await strapi.service("api::actividad.actividad").registrar({
        casoDocumentId: null,
        autorId,
        tipo: "sistema",
        texto: `Configuración · ${seccion}: ${descripcion}`.slice(0, 2000),
        cambios: { configuracion: seccion, objetivo, cambios },
        opKey: `config:${seccion}:${objetivo}:${Date.now()}:${crypto.randomBytes(3).toString("hex")}`,
      });
    } catch (error: any) {
      strapi.log.error(`[configuracion] no se registró en la bitácora: ${error.message}`);
    }
  }

  /** Corre `fn` con la verificación de dirección y traduce errores de validación a 400. */
  async function conDireccion(ctx, fn: () => Promise<unknown>) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    if (!(await puedeConfigurar(strapi, user.id))) return ctx.forbidden("Solo dirección puede cambiar la configuración.");
    try {
      ctx.body = { data: await fn() };
    } catch (e: any) {
      if (e instanceof Invalido || e instanceof EstructuraInvalida || e instanceof DocxInvalido || e instanceof AcuerdoInvalido) return ctx.badRequest(e.message);
      throw e;
    }
  }

  async function personaDelEquipo(documentId: string) {
    const roles = (await rolesDelEquipo(strapi)).map((r) => r.id);
    return strapi.db.query(USER).findOne({
      where: { documentId, role: { id: { $in: roles.length ? roles : [-1] } } },
      select: CAMPOS_PERFIL,
      populate: { role: { select: ["id", "name"] } },
    });
  }

  /** Cuentas ya ligadas a una ficha de doctor (las que el sistema trata como doctor). */
  async function cuentasDeDoctor() {
    return strapi.db.query(USER).findMany({
      where: { doctor: { id: { $notNull: true } } },
      select: ["id", "documentId", "email", "blocked"],
      populate: { role: { select: ["id", "name"] }, doctor: { select: ["documentId", "doctorName"] } },
      limit: 2000,
    });
  }

  /** El rol del equipo que más usan los doctores ya activos; null si aún no hay ninguno. */
  function rolDeDoctores(cuentas: any[], roles: Array<{ id: number }>): number | null {
    const usos = new Map<number, number>();
    for (const c of cuentas) if (!c.blocked && roles.some((r) => r.id === c.role?.id)) usos.set(c.role.id, (usos.get(c.role.id) ?? 0) + 1);
    return [...usos].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  /**
   * Médicos que mandaron su registro y esperan activación. `ficha`: una con su mismo nombre y sin
   * cuenta (quizá es la suya); nunca se liga sola, dirección lo decide al activar.
   */
  async function solicitudesMedico(cuentas: any[]) {
    const tareas = await strapi.db.query(TAREA).findMany({ where: { opKey: { $startsWith: PREFIJO_SOLICITUD }, estado: { $ne: "cancelada" } }, select: ["opKey", "createdAt"], orderBy: { createdAt: "asc" }, limit: 500 });
    if (!tareas.length) return [];
    const desde = new Map<string, any>(tareas.map((t: any) => [String(t.opKey).slice(PREFIJO_SOLICITUD.length), t.createdAt]));
    const [roles, usuarios, fichas] = await Promise.all([
      rolesDelEquipo(strapi),
      strapi.db.query(USER).findMany({ where: { documentId: { $in: [...desde.keys()] }, blocked: { $ne: true } }, select: ["id", "documentId", "email", "confirmed", "whatsapp", "membreteMedico"], populate: { role: { select: ["id"] }, doctor: { select: ["id"] } }, limit: 500 }),
      strapi.db.query("api::doctor.doctor").findMany({ select: ["documentId", "doctorName"], limit: 4000 }),
    ]);
    const conCuenta = new Set(cuentas.map((c) => c.doctor?.documentId));
    return usuarios
      .filter((u: any) => !u.doctor && !roles.some((r) => r.id === u.role?.id) && u.membreteMedico?.cedula)
      .map((u: any) => {
        const m = u.membreteMedico;
        const f = fichas.find((x: any) => !conCuenta.has(x.documentId) && normalNombre(String(x.doctorName ?? "")) === normalNombre(m.nombre));
        return { documentId: u.documentId, email: u.email, confirmado: Boolean(u.confirmed), nombre: m.nombre, cedula: m.cedula, especialidad: m.especialidad ?? null, whatsapp: u.whatsapp ?? null, fecha: desde.get(u.documentId) ?? null, ficha: f ? { documentId: f.documentId, nombre: String(f.doctorName).trim() } : null };
      });
  }

  /** Integrantes activos del equipo (para asignar cada persona del documento a su cuenta). */
  async function equipoActivo() {
    const roles = (await rolesDelEquipo(strapi)).map((r) => r.id);
    return strapi.db.query(USER).findMany({
      where: { role: { id: { $in: roles.length ? roles : [-1] } }, blocked: { $ne: true } },
      select: CAMPOS_USUARIO,
      limit: 500,
    });
  }

  /** Perfil sugerido validado con las mismas reglas de Configuración › Equipo (lanza Invalido). */
  function perfilAplicable(nombre: string, p: PerfilSugerido | null) {
    if (!p) return null;
    try {
      const datos = perfilValido({
        ...(p.bloqueInicio !== undefined || p.bloqueFin !== undefined ? { bloqueInicio: p.bloqueInicio ?? null, bloqueFin: p.bloqueFin ?? null } : {}),
        ...(p.horasJornada !== undefined ? { horasJornada: p.horasJornada } : {}),
        ...(p.areas !== undefined ? { areas: p.areas } : {}),
        ...(p.nivel !== undefined ? { nivel: p.nivel } : {}),
        ...(p.veConfidencial !== undefined ? { veConfidencial: p.veConfidencial === true } : {}),
      });
      return Object.keys(datos).length ? datos : null;
    } catch (e: any) {
      throw new Invalido(`${nombre}: ${e.message}`);
    }
  }

  async function correoLibre(email: string, salvoId?: number) {
    const otro = await strapi.db.query(USER).findOne({ where: { email: { $eqi: email } }, select: ["id"] });
    return !otro || otro.id === salvoId;
  }

  /**
   * Guarda el documento de rutinas individuales (reemplaza el anterior) y, por
   * persona con `aplicarPerfil`, aplica su horario/áreas/nivel al perfil con las
   * reglas de Configuración › Equipo. La bitácora dice quién lo cargó y qué
   * perfiles cambió, sin copiar el contenido.
   */
  async function guardarFunciones(ctx) {
    return conDireccion(ctx, async () => {
      const n = normalizarEstructura(ctx.request.body?.data ?? {});
      const autorId = ctx.state.user.id;
      const filas = new Map<string, any>();
      for (const p of n.personas) {
        if (!p.persona) continue;
        const fila = await personaDelEquipo(p.persona);
        if (!fila) throw new Invalido(`${p.nombre}: esa cuenta no es del equipo.`);
        filas.set(p.persona, fila);
      }
      // Validar todos los perfiles antes de escribir nada.
      // Con una cuenta en varios perfiles, el horario/áreas/nivel se toma del
      // primero que pida aplicarse: así no se pisan entre sí.
      const yaAplicada = new Set<string>();
      const aplicar = n.personas.map((p, i) => {
        if (!n.aplicar[i] || !p.persona || yaAplicada.has(p.persona)) return null;
        yaAplicada.add(p.persona);
        const datos = perfilAplicable(p.nombre, n.perfiles[i]);
        const fila = filas.get(p.persona);
        if (datos && fila.id === autorId && datos.nivelEquipo && !["direccion", "direccion_medica"].includes(String(datos.nivelEquipo))) {
          throw new Invalido("No puedes quitarte el nivel de dirección a ti mismo.");
        }
        return datos ? { fila, datos, nombre: p.nombre } : null;
      });
      let perfiles = 0;
      for (const a of aplicar) {
        if (!a) continue;
        const antes = Object.fromEntries(Object.keys(a.datos).map((k) => [k, a.fila[k]]));
        await strapi.db.query(USER).update({ where: { id: a.fila.id }, data: { ...a.datos } });
        const cambios = soloCambios(antes, a.datos);
        if (Object.keys(cambios).length) {
          perfiles++;
          await registrar(autorId, "Funciones y horarios", a.fila.documentId, `${nombreDeUsuario(a.fila)}: ${Object.keys(cambios).join(", ")}`, cambios);
        }
      }
      await guardarAjustes(strapi, {
        rutinas: { documento: n.documento, titulo: n.titulo, cargado: new Date().toISOString(), lineamientos: n.lineamientos, personas: n.personas },
      });
      const asignadas = n.personas.filter((p) => p.persona).length;
      await registrar(
        autorId,
        "Funciones y horarios",
        n.documento || "documento",
        `${n.documento || "documento"} cargado: ${n.personas.length} personas (${asignadas} con cuenta), ${perfiles} perfiles actualizados`,
        { personas: n.personas.map((p) => ({ nombre: p.nombre, persona: p.persona, registros: p.registros })) },
      );
      return { personas: n.personas.length, perfiles };
    });
  }

  return {
    async leer(ctx) {
      return conDireccion(ctx, async () => {
        const roles = await rolesDelEquipo(strapi);
        const [equipo, agendas, doctores, proc, ajustes, entregas, cambios, funciones, cuentas] = await Promise.all([
          strapi.db.query(USER).findMany({
            where: { role: { id: { $in: roles.length ? roles.map((r) => r.id) : [-1] } } },
            select: CAMPOS_PERFIL,
            populate: { role: { select: ["id", "name"] } },
            orderBy: [{ firstName: "asc" }],
            limit: 500,
          }),
          strapi.db.query(AGENDA).findMany({ populate: { doctor: { select: ["documentId", "doctorName"] } }, limit: 1000 }),
          strapi.db.query("api::doctor.doctor").findMany({ where: { publishedAt: { $notNull: true } }, select: ["documentId", "doctorName"], orderBy: [{ doctorName: "asc" }], limit: 1000 }),
          strapi.db.query(PROC).findOne({
            where: { clave: CLAVE_TRIAGE },
            populate: { responsable: { select: ["documentId"] }, respaldo: { select: ["documentId"] } },
          }),
          leerAjustes(strapi),
          strapi.db.query("api::entrega.entrega").findMany({ where: SIN_AVISOS_MEDICO, select: ["opKey", "createdAt"], orderBy: [{ createdAt: "desc" }], limit: 1000 }),
          strapi.db.query("api::actividad.actividad").findMany({
            where: { tipo: "sistema", caso: { id: { $null: true } }, opKey: { $startsWith: "config:" } },
            orderBy: [{ fecha: "desc" }],
            limit: 30,
            select: ["texto", "fecha", "cambios"],
            populate: { autor: { select: CAMPOS_USUARIO } },
          }),
          leerFunciones(strapi),
          cuentasDeDoctor(),
        ]);
        // ¿Le llegó hoy el correo de las 8:00? (correo-hoy.ts)
        const correoHoy = await (async () => {
          const hoy = hoyLocal(new Date());
          const [quienes, filas] = await Promise.all([
            cargarEquipoConDireccion(strapi),
            strapi.db.query("api::entrega.entrega").findMany({ where: { tipo: "manana", fecha: hoy }, select: ["correo", "createdAt"], populate: { destinatario: { select: ["id"] } }, orderBy: [{ createdAt: "asc" }], limit: 500 }),
          ]);
          const r = estadoCorreoHoy(
            quienes.filter((m) => recibeCorreoManana(m)),
            filas.map((f: any) => ({ destinatarioId: f.destinatario?.id ?? null, correo: f.correo ?? null, creada: new Date(f.createdAt).toISOString() })),
            { cron: process.env.OPERACION_CRON === "true", smtp: Boolean(process.env.SMTP_HOST), correoApagado: correoApagadoEnServidor() || !ajustes.correoRutinas },
            (iso) => iso,
          );
          return { fecha: hoy, hora: horaManana(), ...r };
        })().catch((error: any) => {
          strapi.log.error(`[configuracion] estado del correo de hoy: ${error.message}`);
          return null;
        });
        const ultimaEntrega: Record<string, string> = {};
        for (const e of entregas) {
          const r = String(e.opKey ?? "").split(":")[0];
          if ((RUTINAS as readonly string[]).includes(r) && !ultimaEntrega[r]) ultimaEntrega[r] = new Date(e.createdAt).toISOString();
        }
        return {
          equipo: equipo.map(dtoPersona),
          roles,
          areas: AREAS,
          niveles: NIVELES,
          agendas: agendas.map((a: any) => ({
            documentId: a.documentId,
            doctor: a.doctor ? { documentId: a.doctor.documentId, nombre: a.doctor.doctorName } : null,
            tipo: a.tipo,
            calendarioId: a.calendarioId ?? null,
            enlaceDoctoralia: a.enlaceDoctoralia ?? null,
            whatsapp: a.whatsapp ?? null,
            duracionMin: a.duracionMin ?? 30,
            horario: a.horario ?? null,
            activo: a.activo !== false,
            notas: a.notas ?? null,
          })),
          doctores: doctores.map((d: any) => ({ documentId: d.documentId, nombre: d.doctorName })),
          // Cada cuenta dice si ya puede entrar o qué le falta (mismo diagnóstico que «Activar doctor»).
          cuentasDoctor: (
            await Promise.all(
              cuentas.map(async (c: any) => {
                const d = await diagnosticarCuenta(strapi, c.id);
                return { documentId: c.documentId, email: c.email ?? null, activo: !c.blocked, rol: c.role?.name ?? null, doctor: { documentId: c.doctor.documentId, nombre: c.doctor.doctorName }, perfilPublico: Boolean(d?.publicada), puedeEntrar: Boolean(d && !d.faltan.length), faltan: d?.faltan ?? [] };
              }),
            )
          )
            .sort((a: any, b: any) => String(a.doctor.nombre).localeCompare(String(b.doctor.nombre), "es")),
          rolDoctor: rolDeDoctores(cuentas, roles),
          solicitudesMedico: await solicitudesMedico(cuentas),
          asistentes: (
            await strapi.db.query(USER).findMany({ where: { asisteA: { id: { $notNull: true } } }, select: ["documentId", "email", "blocked", "firstName", "lastName"], populate: { role: { select: ["name"] }, asisteA: { select: ["documentId", "doctorName"] } }, limit: 500 })
          ).map((c: any) => ({ documentId: c.documentId, email: c.email ?? null, nombre: nombreDeUsuario(c), activo: !c.blocked, rol: c.role?.name ?? null, asisteA: { documentId: c.asisteA.documentId, nombre: c.asisteA.doctorName } })),
          triage: { responsable: proc?.responsable?.documentId ?? null, respaldo: proc?.respaldo?.documentId ?? null, configurado: Boolean(proc) },
          citas: await (async () => {
            const c = await strapi.db.query(PROC).findOne({ where: { clave: CLAVE_CITAS }, populate: { responsable: { select: ["documentId"] }, respaldo: { select: ["documentId"] } } });
            return { responsable: c?.responsable?.documentId ?? null, respaldo: c?.respaldo?.documentId ?? null, configurado: Boolean(c) };
          })(),
          rutinas: {
            correoRutinas: ajustes.correoRutinas,
            correoApagadoEnServidor: correoApagadoEnServidor(),
            automaticas: process.env.OPERACION_CRON === "true",
            ultimaRevision: ajustes.ultimasCorridas,
            ultimaEntrega,
            lista: RUTINAS,
            smtp: Boolean(process.env.SMTP_HOST),
            correoHoy,
          },
          bitacora: cambios.map((c: any) => ({ texto: c.texto, fecha: c.fecha, autor: c.autor ? nombreDeUsuario(c.autor) : null })),
          // Documento de rutinas individuales cargado (funciones y horarios); `rutinas` es el correo de las automáticas.
          rutinasIndividuales: funciones
            ? {
                documento: funciones.documento,
                titulo: funciones.titulo,
                cargado: funciones.cargado || null,
                personas: funciones.personas.map((p) => {
                  const u = p.persona ? equipo.find((x: any) => x.documentId === p.persona) : null;
                  return {
                    nombre: p.nombre,
                    puesto: p.puesto,
                    horarioTexto: p.horarioTexto,
                    persona: u ? { documentId: u.documentId, nombreCompleto: nombreDeUsuario(u) } : null,
                    registros: p.registros,
                  };
                }),
              }
            : null,
          tiposRegistro: CATALOGO_REGISTROS.map(({ tipo, etiqueta }) => ({ tipo, etiqueta })),
        };
      });
    },

    async altaPersona(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const email = texto(d.email, 120).toLowerCase();
        if (!CORREO.test(email)) throw new Invalido("Correo inválido.");
        const roles = await rolesDelEquipo(strapi);
        const rol = roles.find((r) => r.id === Number(d.rol)) ?? (roles.length === 1 ? roles[0] : null);
        if (!rol) throw new Invalido("Elige el rol del equipo.");
        const perfil = perfilValido({ ...d, email: undefined, activo: true }, false);
        const existente = await strapi.db.query(USER).findOne({ where: { email: { $eqi: email } }, select: CAMPOS_PERFIL, populate: { role: { select: ["id", "name"] } } });
        let contrasenaTemporal: string | null = null;
        let documentId: string;
        if (existente) {
          await strapi.db.query(USER).update({ where: { id: existente.id }, data: { ...perfil, role: rol.id } });
          documentId = existente.documentId;
        } else {
          contrasenaTemporal = crypto.randomBytes(9).toString("base64url");
          const base = email.split("@")[0].replace(/[^a-z0-9._-]/gi, "").slice(0, 30) || "equipo";
          let username = base;
          for (let i = 2; await strapi.db.query(USER).findOne({ where: { username }, select: ["id"] }); i++) username = `${base}${i}`;
          const creado = await strapi.plugin("users-permissions").service("user").add({
            username,
            email,
            password: contrasenaTemporal,
            provider: "local",
            confirmed: true,
            blocked: false,
            role: rol.id,
          });
          await strapi.db.query(USER).update({ where: { id: creado.id }, data: { ...perfil } });
          documentId = creado.documentId;
        }
        const fila = await personaDelEquipo(documentId);
        await registrar(ctx.state.user.id, "Equipo", documentId, `alta de ${dtoPersona(fila).nombreCompleto} (${email})${existente ? ", usuario existente" : ", usuario nuevo"}`, {
          rol: rol.nombre,
          ...soloCambios({}, perfil),
        });
        return { persona: dtoPersona(fila), creado: !existente, contrasenaTemporal };
      });
    },

    async guardarPersona(ctx) {
      return conDireccion(ctx, async () => {
        const fila = await personaDelEquipo(String(ctx.params.documentId ?? ""));
        if (!fila) throw new Invalido("Esa persona no es del equipo.");
        const d = ctx.request.body?.data ?? {};
        const perfil = perfilValido(d);
        if (fila.id === ctx.state.user.id && (perfil.blocked === true || (perfil.nivelEquipo && !["direccion", "direccion_medica"].includes(String(perfil.nivelEquipo))))) {
          throw new Invalido("No puedes desactivarte ni quitarte el nivel de dirección a ti mismo.");
        }
        if (perfil.email && !(await correoLibre(String(perfil.email), fila.id))) throw new Invalido("Ese correo ya lo usa otro usuario.");
        const antes = Object.fromEntries(Object.keys(perfil).map((k) => [k, fila[k]]));
        await strapi.db.query(USER).update({ where: { id: fila.id }, data: { ...perfil } });
        const cambios = soloCambios(antes, perfil);
        if (Object.keys(cambios).length) await registrar(ctx.state.user.id, "Equipo", fila.documentId, `${nombreDeUsuario(fila)}: ${Object.keys(cambios).join(", ")}`, cambios);
        return { persona: dtoPersona(await personaDelEquipo(fila.documentId)) };
      });
    },

    /**
     * Activa a un doctor: su cuenta (ya registrada) queda ligada a su ficha y con
     * rol del equipo, las dos cosas en una sola escritura. Nunca el rol sin la
     * ficha: sin `doctor`, `doctorDelUsuario` lo toma por coordinación y vería
     * los casos de todos los pacientes.
     */
    async activarDoctor(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const email = texto(d.email, 120).toLowerCase();
        if (!CORREO.test(email)) throw new Invalido("Correo inválido.");
        const ficha = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: String(d.doctor ?? ""), publishedAt: { $notNull: true } }, select: ["documentId", "doctorName"] });
        if (!ficha) throw new Invalido("Elige un médico publicado.");

        const [roles, cuentas] = await Promise.all([rolesDelEquipo(strapi), cuentasDeDoctor()]);
        let pedido = d.rol == null || d.rol === "" ? (rolDeDoctores(cuentas, roles) ?? (roles.length === 1 ? roles[0].id : null)) : Number(d.rol);

        // Dos cuentas pueden tener el mismo correo con distinta mayúscula: no se adivina cuál es.
        const halladas = await strapi.db.query(USER).findMany({
          where: { email: { $eqi: email } },
          select: ["id", "documentId", "email", "blocked", "confirmed", "nivelEquipo"],
          populate: { role: { select: ["id", "name", "type"] }, doctor: { select: ["documentId", "doctorName"] } },
          limit: 2,
        });
        if (!halladas.length) throw new Invalido("No hay ninguna cuenta con ese correo. Revisa que esté bien escrito o pide al doctor que se registre en lymbika.com.");
        if (halladas.length > 1) throw new Invalido("Hay más de una cuenta con ese correo; revísalas en el admin de Strapi.");
        const u = halladas[0];
        if (u.blocked) throw new Invalido("Esa cuenta está desactivada; actívala primero.");
        // Dirección que también atiende (28-dic-2026): ligar su ficha ya no le quita nada; ve todo en
        // dirección y solo lo suyo en su vista de médico (alcance.ts). Supervisión sí lo perdería.
        const dirige = ["direccion", "direccion_medica"].includes(u.nivelEquipo);
        if (u.nivelEquipo === "control") throw new Invalido("Esa cuenta es de supervisión: ligarla a un doctor le quitaría la vista de los demás casos.");
        // A dirección no se le cambia el rol: perdería lo que hoy usa. Solo se liga la ficha.
        if (dirige && u.role && roles.some((r) => r.id === u.role.id)) pedido = u.role.id;
        const rol = roles.find((r) => r.id === pedido);
        if (!rol) throw new Invalido("Elige el rol del doctor.");
        // Un rol de fuera del equipo (p. ej. Cajero del POS) se perdería al cambiarlo.
        if (u.role && !["authenticated", "public"].includes(u.role.type) && !roles.some((r) => r.id === u.role.id)) throw new Invalido(`Esa cuenta ya tiene el rol ${u.role.name}; cámbialo en el admin de Strapi si de verdad es del doctor.`);
        if (u.doctor && u.doctor.documentId !== ficha.documentId) throw new Invalido(`Esa cuenta ya está ligada a ${u.doctor.doctorName}.`);
        const otra = cuentas.find((c: any) => c.doctor.documentId === ficha.documentId && c.id !== u.id);
        if (otra) throw new Invalido(`${String(ficha.doctorName).trim()} ya tiene otra cuenta ligada (${otra.email}).`);

        // Ligarla da acceso a pacientes: el correo tiene que ser de quien dice. Si la cuenta no lo
        // confirmó, dirección puede confirmarlo aquí (26-dic-2026, Dr. Parra): la primera vez no se
        // escribe nada y se devuelve la pregunta; solo con `confirmarCorreo: true` se confirma, en la
        // misma escritura que liga la ficha, y queda en la bitácora con quién lo confirmó. Va después
        // de las demás revisiones para no preguntar por una cuenta que de todos modos se rechaza.
        const confirmarCorreo = !u.confirmed;
        if (confirmarCorreo && d.confirmarCorreo !== true) {
          return {
            documentId: u.documentId,
            email: u.email,
            doctor: { documentId: ficha.documentId, nombre: ficha.doctorName },
            requiereConfirmarCorreo: true,
            pregunta: "¿Confirmas que este correo es del doctor?",
            listo: false,
            faltan: [{ clave: "confirmar", texto: "No ha confirmado su correo." }],
          };
        }

        await strapi.documents(USER).update({ documentId: u.documentId, data: { doctor: ficha.documentId, role: rol.id, ...(confirmarCorreo ? { confirmed: true } : {}) } as any });
        if (confirmarCorreo) await registrar(ctx.state.user.id, "Doctores", u.documentId, `correo ${u.email} confirmado por dirección como de ${String(ficha.doctorName).trim()}`, soloCambios({ correoConfirmado: false }, { correoConfirmado: true }));
        const cambios = soloCambios({ doctor: u.doctor?.documentId, rol: u.role?.name }, { doctor: ficha.documentId, rol: rol.nombre });
        if (Object.keys(cambios).length) await registrar(ctx.state.user.id, "Doctores", u.documentId, `${String(ficha.doctorName).trim()} activado (${u.email})`, cambios);
        // «Listo» solo si el servidor comprueba que ya puede entrar (rol con casos y `me`, cuenta
        // confirmada y activa, ficha publicada y ligada); si no, qué falta y cómo resolverlo.
        const diagnostico = await diagnosticarCuenta(strapi, u.id);
        const faltan = diagnostico?.faltan ?? [{ clave: "ficha", texto: "No se pudo comprobar la cuenta después de ligarla; recarga e inténtalo de nuevo." }];
        return { documentId: u.documentId, email: u.email, doctor: { documentId: ficha.documentId, nombre: ficha.doctorName }, rol: rol.nombre, listo: faltan.length === 0, faltan };
      });
    },

    /**
     * Activa con un botón a un médico que mandó su registro corto: crea su ficha en borrador (sin
     * perfil público; o liga la que dirección eligió), le da el rol de los doctores y cierra la
     * tarea. `verificada: true` es dirección diciendo que revisó la cédula y que la cuenta es suya:
     * confirma el correo y queda en la bitácora con quién lo hizo.
     */
    async activarSolicitud(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const clave = String(ctx.params.documentId ?? "");
        if (d.verificada !== true) throw new Invalido("Confirma que revisaste su cédula.");
        if (activando.has(clave)) throw new Invalido("Ya se está activando.");
        activando.add(clave);
        try {
          const [roles, cuentas] = await Promise.all([rolesDelEquipo(strapi), cuentasDeDoctor()]);
          const s = (await solicitudesMedico(cuentas)).find((x: any) => x.documentId === clave);
          if (!s) throw new Invalido("Esa solicitud ya no está pendiente. Recarga la página.");
          if (texto(d.cedula, 20) !== s.cedula) throw new Invalido("Su cédula cambió desde que la revisaste. Recarga la página y verifícala otra vez.");
          if (s.ficha && d.ficha !== s.ficha.documentId && d.ficha !== "nueva") throw new Invalido(`Ya hay una ficha de ${s.ficha.nombre}. Elige si es la suya.`);
          const rolId = rolDeDoctores(cuentas, roles) ?? (roles.length === 1 ? roles[0].id : null);
          const rol = roles.find((r) => r.id === rolId);
          if (!rol) throw new Invalido("Aún no hay un rol de doctores. Activa al primero en «Activar a otro doctor».");

          let ficha: string | null = s.ficha && d.ficha === s.ficha.documentId ? s.ficha.documentId : null;
          if (!ficha) {
            const servicios = await strapi.db.query("api::service.service").findMany({ select: ["documentId", "serviceName"], limit: 500 });
            const servicio = servicios.find((x: any) => normalNombre(String(x.serviceName ?? "")) === normalNombre(s.especialidad ?? ""));
            let slug = slugDe(s.nombre);
            if (await strapi.db.query("api::doctor.doctor").findOne({ where: { slug }, select: ["id"] })) slug = `${slug}-${s.cedula.slice(-4)}`;
            const creada = await strapi.documents("api::doctor.doctor").create({
              status: "draft",
              data: { doctorName: s.nombre, slug, credentials: `${s.especialidad ?? "Medicina general"}. Cédula profesional ${s.cedula}`.slice(0, 250), ...(servicio ? { services: { connect: [{ documentId: servicio.documentId }] } } : {}) } as any,
            });
            ficha = creada.documentId as string;
          }
          const fila = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: ficha }, select: ["id"], orderBy: { publishedAt: "desc" } });
          const u = await strapi.db.query(USER).findOne({ where: { documentId: clave }, select: ["id"] });
          // Por id de fila: por documentId, Strapi busca la versión publicada y aquí puede no haber.
          await strapi.db.query(USER).update({ where: { id: u.id }, data: { doctor: fila.id, role: rol.id, confirmed: true } });
          await strapi.db.query(TAREA).updateMany({ where: { opKey: claveSolicitud(clave), estado: { $in: ["pendiente", "en_curso", "bloqueada"] } }, data: { estado: "hecha", completadaEn: new Date().toISOString(), evidencia: "Cédula verificada y cuenta activada." } });
          await registrar(ctx.state.user.id, "Doctores", clave, `${s.nombre} activado (${s.email}); cédula ${s.cedula} verificada por dirección`, soloCambios({ rol: null, correoConfirmado: s.confirmado }, { rol: rol.nombre, correoConfirmado: true }));
          const faltan = (await diagnosticarCuenta(strapi, u.id))?.faltan ?? [];
          return { documentId: clave, email: s.email, doctor: { documentId: ficha, nombre: s.nombre }, listo: faltan.length === 0, faltan };
        } finally {
          activando.delete(clave);
        }
      });
    },

    /**
     * «Asiste a» (23-dic-2026, Dr. Parra: la enfermera de RC Farma, operadora del POS, asiste al
     * Dr. Rodríguez y captura sus consultas, sin enterarse de otros casos). Liga la cuenta a la
     * ficha del doctor en `user.asisteA` (o la desliga con `doctor: null`): desde ahí ve y opera
     * solo los casos y consultas de ese doctor y sigue siendo del equipo (alcance.ts). No le
     * cambia el rol salvo que se pida uno del equipo; un rol del POS sin acceso a casos se
     * conserva y se avisa, porque cambiarlo le quitaría el POS.
     */
    async asisteA(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const email = texto(d.email, 120).toLowerCase();
        if (!CORREO.test(email)) throw new Invalido("Correo inválido.");
        const quitar = d.doctor === null || d.doctor === "";
        const ficha = quitar ? null : await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: String(d.doctor ?? ""), publishedAt: { $notNull: true } }, select: ["documentId", "doctorName"] });
        if (!quitar && !ficha) throw new Invalido("Elige un médico publicado.");

        const halladas = await strapi.db.query(USER).findMany({
          where: { email: { $eqi: email } },
          select: ["id", "documentId", "email", "blocked", "confirmed", "nivelEquipo"],
          populate: { role: { select: ["id", "name", "type"] }, doctor: { select: ["documentId"] }, asisteA: { select: ["documentId", "doctorName"] } },
          limit: 2,
        });
        if (!halladas.length) throw new Invalido("No hay ninguna cuenta con ese correo.");
        if (halladas.length > 1) throw new Invalido("Hay más de una cuenta con ese correo; revísalas en el admin de Strapi.");
        const u = halladas[0];
        if (u.blocked) throw new Invalido("Esa cuenta está desactivada; actívala primero.");
        if (!quitar && !u.confirmed) throw new Invalido("Esa cuenta no ha confirmado su correo.");
        if (u.doctor) throw new Invalido("Esa cuenta es de un doctor: un doctor no asiste a otro.");
        if (!quitar && ["direccion", "direccion_medica", "control"].includes(u.nivelEquipo)) throw new Invalido("Esa cuenta es de dirección o supervisión: ligarla a un doctor le quitaría la vista de los demás casos.");

        const roles = await rolesDelEquipo(strapi);
        let rol = u.role ? { id: u.role.id, nombre: u.role.name } : null;
        if (!quitar && d.rol != null && d.rol !== "") {
          const pedido = roles.find((r) => r.id === Number(d.rol));
          if (!pedido) throw new Invalido("Elige un rol del equipo.");
          if (u.role && !["authenticated", "public"].includes(u.role.type) && !roles.some((r) => r.id === u.role.id))
            throw new Invalido(`Esa cuenta tiene el rol ${u.role.name}; cambiarlo le quitaría lo que ese rol le da (p. ej. el POS). En el admin de Strapi dale a ese rol Case → find y update, o crea uno con las dos cosas.`);
          rol = pedido;
        }

        await strapi.documents(USER).update({ documentId: u.documentId, data: { asisteA: ficha ? ficha.documentId : null, ...(rol && rol.id !== u.role?.id ? { role: rol.id } : {}) } as any });
        const cambios = soloCambios({ asisteA: u.asisteA?.documentId ?? null, rol: u.role?.name ?? null }, { asisteA: ficha?.documentId ?? null, rol: rol?.nombre ?? null });
        if (Object.keys(cambios).length) await registrar(ctx.state.user.id, "Doctores", u.documentId, ficha ? `${u.email} asiste a ${String(ficha.doctorName).trim()}` : `${u.email} ya no asiste a ${String(u.asisteA?.doctorName ?? "su doctor").trim()}`, cambios);
        const veCasos = Boolean(rol && roles.some((r) => r.id === rol!.id));
        return {
          documentId: u.documentId,
          email: u.email,
          asisteA: ficha ? { documentId: ficha.documentId, nombre: ficha.doctorName } : null,
          rol: rol?.nombre ?? null,
          aviso: ficha && !veCasos ? `Su rol (${rol?.nombre ?? "sin rol"}) no tiene acceso a casos: hasta que tenga Case → find y update no verá las consultas de ${String(ficha.doctorName).trim()}.` : null,
        };
      });
    },

    async crearAgenda(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const doctor = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: String(d.doctor ?? ""), publishedAt: { $notNull: true } }, select: ["documentId", "doctorName"] });
        if (!doctor) throw new Invalido("Elige un médico publicado.");
        const ya = await strapi.db.query(AGENDA).findOne({ where: { doctor: { documentId: doctor.documentId } }, select: ["documentId"] });
        if (ya) throw new Invalido("Ese médico ya tiene agenda: edítala.");
        const datos = agendaValida({ duracionMin: 30, activo: true, ...d }, false);
        const creada = await strapi.documents(AGENDA).create({ data: { ...datos, doctor: doctor.documentId } as any });
        await registrar(ctx.state.user.id, "Agenda", creada.documentId, `agenda de ${doctor.doctorName} (${datos.tipo})`, soloCambios({}, datos));
        return { documentId: creada.documentId };
      });
    },

    async guardarAgenda(ctx) {
      return conDireccion(ctx, async () => {
        const fila = await strapi.db.query(AGENDA).findOne({ where: { documentId: String(ctx.params.documentId ?? "") }, populate: { doctor: { select: ["doctorName"] } } });
        if (!fila) throw new Invalido("Esa agenda no existe.");
        const datos = agendaValida({ ...(ctx.request.body?.data ?? {}), tipoActual: fila.tipo }, true);
        const final = { ...fila, ...datos };
        if (final.tipo === "google" && !final.calendarioId) throw new Invalido("Con Google Calendar, el calendario es obligatorio.");
        if (final.tipo === "doctoralia" && !final.enlaceDoctoralia) throw new Invalido("Con Doctoralia, el enlace es obligatorio.");
        if (final.tipo === "whatsapp" && !final.whatsapp) throw new Invalido("Con agenda por WhatsApp, el número del médico es obligatorio.");
        const antes = Object.fromEntries(Object.keys(datos).map((k) => [k, fila[k]]));
        await strapi.documents(AGENDA).update({ documentId: fila.documentId, data: { ...datos } as any });
        const cambios = soloCambios(antes, datos);
        if (Object.keys(cambios).length) await registrar(ctx.state.user.id, "Agenda", fila.documentId, `${fila.doctor?.doctorName ?? "médico"}: ${Object.keys(cambios).join(", ")}`, cambios);
        return { documentId: fila.documentId };
      });
    },

    /** Quién coordina las citas de especialidad: toda tarea `cita_especialidad` le llega (utils/citas.ts). */
    /**
     * Acuerdos con los médicos que Lymbika administra (acuerdos.ts): cuota por
     * consulta y por procedimiento. GET da los guardados (o los de arranque) y
     * los médicos que cobraron en esa farmacia en 60 días; PUT los guarda.
     * Honorarios: solo dirección (conDireccion).
     */
    async leerAcuerdos(ctx) {
      return conDireccion(ctx, async () => {
        const a = normalizarAcuerdos((await leerAjustes(strapi)).acuerdos);
        const ventas = await leerLineasPOS(strapi, `${sumarDias(hoyLocal(), -60)}T06:00:00.000Z`);
        const objetivo = a.farmacia.toLowerCase();
        const medicos = new Map<string, { doctor: string; nombre: string; lineas: number }>();
        for (const v of ventas) {
          if (!v.farmacia.toLowerCase().includes(objetivo) && !objetivo.includes(v.farmacia.toLowerCase())) continue;
          for (const l of v.lineas) {
            if (!l.doctorNombre) continue;
            const m = medicos.get(l.doctorNombre) ?? { doctor: l.doctorId ?? "", nombre: l.doctorNombre, lineas: 0 };
            m.lineas += l.cantidad;
            medicos.set(l.doctorNombre, m);
          }
        }
        return { acuerdos: a, medicosConCobros: [...medicos.values()].sort((x, y) => y.lineas - x.lineas) };
      });
    },

    async guardarAcuerdos(ctx) {
      return conDireccion(ctx, async () => {
        const a = normalizarAcuerdos(ctx.request.body?.data ?? {});
        await guardarAjustes(strapi, { acuerdos: a });
        return { acuerdos: a };
      });
    },

    async guardarCitas(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const resp = await personaDelEquipo(String(d.responsable ?? ""));
        if (!resp || resp.blocked) throw new Invalido("El responsable debe ser alguien activo del equipo.");
        const resp2 = d.respaldo ? await personaDelEquipo(String(d.respaldo)) : null;
        if (d.respaldo && (!resp2 || resp2.blocked)) throw new Invalido("El respaldo debe ser alguien activo del equipo.");
        if (resp2 && resp2.id === resp.id) throw new Invalido("El respaldo debe ser otra persona.");
        const proc = await strapi.db.query(PROC).findOne({ where: { clave: CLAVE_CITAS }, populate: { responsable: { select: ["documentId"] }, respaldo: { select: ["documentId"] } } });
        const datos = { responsable: resp.id, respaldo: resp2?.id ?? null };
        if (proc) {
          await strapi.documents(PROC).update({ documentId: proc.documentId, data: datos as any });
        } else {
          await strapi.documents(PROC).create({
            data: {
              clave: CLAVE_CITAS,
              titulo: "Coordinar citas de especialidad",
              area: "agenda",
              cuando: "Un paciente o contacto necesita agendar, confirmar o reprogramar una consulta con un especialista.",
              pasos: "1) Revisa la agenda del médico. 2) Confirma el horario con el paciente. 3) Deja la cita y el estado en el caso.",
              fuente: "Tareas del dashboard (tipo cita de especialidad).",
              escalamiento: "operativo",
              activo: true,
              confidencial: false,
              ...datos,
            } as any,
          });
        }
        await registrar(ctx.state.user.id, "Citas de especialidad", CLAVE_CITAS, `responsable ${nombreDeUsuario(resp)}${resp2 ? `, respaldo ${nombreDeUsuario(resp2)}` : ", sin respaldo"}`, {
          responsable: { de: proc?.responsable?.documentId ?? null, a: resp.documentId },
          respaldo: { de: proc?.respaldo?.documentId ?? null, a: resp2?.documentId ?? null },
        });
        return { responsable: resp.documentId, respaldo: resp2?.documentId ?? null };
      });
    },

    async guardarTriage(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const resp = await personaDelEquipo(String(d.responsable ?? ""));
        if (!resp || resp.blocked) throw new Invalido("El responsable debe ser alguien activo del equipo.");
        const resp2 = d.respaldo ? await personaDelEquipo(String(d.respaldo)) : null;
        if (d.respaldo && (!resp2 || resp2.blocked)) throw new Invalido("El respaldo debe ser alguien activo del equipo.");
        if (resp2 && resp2.id === resp.id) throw new Invalido("El respaldo debe ser otra persona.");
        // Bloques de horario de cada uno (opcional), con la misma validación del perfil.
        for (const [quien, fila] of [["bloqueResponsable", resp], ["bloqueRespaldo", resp2]] as const) {
          const b = d[quien];
          if (!b || !fila) continue;
          const perfil = perfilValido({ bloqueInicio: b.inicio ?? null, bloqueFin: b.fin ?? null });
          const antes = { bloqueInicio: fila.bloqueInicio, bloqueFin: fila.bloqueFin };
          await strapi.db.query(USER).update({ where: { id: fila.id }, data: { ...perfil } });
          const cambios = soloCambios(antes, perfil);
          if (Object.keys(cambios).length) await registrar(ctx.state.user.id, "Triage", fila.documentId, `bloque de ${nombreDeUsuario(fila)}`, cambios);
        }
        const proc = await strapi.db.query(PROC).findOne({ where: { clave: CLAVE_TRIAGE }, populate: { responsable: { select: ["documentId"] }, respaldo: { select: ["documentId"] } } });
        const datos = { responsable: resp.id, respaldo: resp2?.id ?? null };
        if (proc) {
          await strapi.documents(PROC).update({ documentId: proc.documentId, data: datos as any });
        } else {
          await strapi.documents(PROC).create({
            data: {
              clave: CLAVE_TRIAGE,
              titulo: "Atender un mensaje de WhatsApp que el asistente escaló",
              area: "agenda",
              cuando: "El asistente detectó síntomas, una queja, un precio o convenio no autorizado, o no tuvo certeza de qué pide el contacto.",
              pasos: "1) Lee el resumen de la tarea. 2) Revisa el chat en WhatsApp. 3) Si son síntomas, sigue el protocolo de alarma. 4) Responde tú al contacto y deja su estado en el caso.",
              fuente: "Tareas del dashboard (origen WhatsApp).",
              escalamiento: "operativo",
              activo: true,
              confidencial: false,
              ...datos,
            } as any,
          });
        }
        await registrar(ctx.state.user.id, "Triage", CLAVE_TRIAGE, `responsable ${nombreDeUsuario(resp)}${resp2 ? `, respaldo ${nombreDeUsuario(resp2)}` : ", sin respaldo"}`, {
          responsable: { de: proc?.responsable?.documentId ?? null, a: resp.documentId },
          respaldo: { de: proc?.respaldo?.documentId ?? null, a: resp2?.documentId ?? null },
        });
        return { responsable: resp.documentId, respaldo: resp2?.documentId ?? null };
      });
    },

    // ── Archivar tareas viejas ───────────────────────────────────────────
    // No borra: cancela con un motivo que guarda el lote y el estado anterior,
    // así «deshacer» las devuelve tal como estaban. Sin `confirmar` solo cuenta.

    async archivarTareas(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const antes = d.antes;
        if (!fechaValida(antes)) throw new Invalido("Indica la fecha de corte (AAAA-MM-DD).");
        if (antes > hoyLocal()) throw new Invalido("La fecha de corte no puede ser posterior a hoy.");
        const incluirClinicas = d.incluirClinicas === true;
        const filas = await strapi.db.query(TAREA).findMany({
          where: { estado: { $in: [...ABIERTAS] } },
          select: ["documentId", "estado", "tipoTrabajo", "createdAt"],
          populate: { responsable: { select: ["firstName", "lastName", "username", "email"] } },
          limit: 100000,
        });
        const tareas = filas.map((t: any) => ({ ...t, createdAt: new Date(t.createdAt).toISOString(), responsable: t.responsable ? nombreDeUsuario(t.responsable) : null }));
        const lote = seleccionar(tareas, antes, incluirClinicas);
        const clinicasQueQuedan = incluirClinicas ? 0 : seleccionar(tareas, antes, true).length - lote.length;
        if (d.confirmar !== true) return { antes, ...resumen(lote), clinicasQueQuedan, archivadas: 0 };
        const id = nuevoLote();
        for (const t of lote) {
          await strapi.documents(TAREA).update({ documentId: t.documentId, data: { estado: "cancelada", motivo: motivoArchivo(id, antes, t.estado) } as any });
        }
        await registrar(ctx.state.user.id, "Archivo de tareas", id, `${lote.length} tareas creadas antes del ${antes}`, { antes, total: lote.length, incluirClinicas });
        return { antes, lote: id, ...resumen(lote), clinicasQueQuedan, archivadas: lote.length };
      });
    },

    async deshacerArchivo(ctx) {
      return conDireccion(ctx, async () => {
        const lote = String(ctx.request.body?.data?.lote ?? "");
        if (!/^arch-\d{8}-\d{4}$/.test(lote)) throw new Invalido("Lote inválido.");
        const filas = await strapi.db.query(TAREA).findMany({
          where: { estado: "cancelada", motivo: { $startsWith: `Archivada en limpieza (${lote})` } },
          select: ["documentId", "motivo"],
          limit: 100000,
        });
        let n = 0;
        for (const t of filas) {
          const m = leerMotivo(t.motivo);
          if (!m || m.lote !== lote) continue;
          await strapi.documents(TAREA).update({ documentId: t.documentId, data: { estado: m.estado, motivo: null } as any });
          n++;
        }
        await registrar(ctx.state.user.id, "Archivo de tareas", lote, `deshecho: ${n} tareas recuperadas`, { recuperadas: n });
        return { lote, recuperadas: n };
      });
    },

    /**
     * Lee el documento de rutinas individuales (.docx o .json en base64) y
     * devuelve lo que se guardaría, con la cuenta sugerida de cada persona y su
     * perfil (bloque y horas del horario; en .json también áreas y nivel). No escribe.
     */
    async vistaPreviaRutinas(ctx) {
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        const nombre = texto(d.nombre, 200).toLowerCase();
        if (typeof d.contenido !== "string" || !d.contenido) throw new Invalido("Falta el archivo.");
        if (d.contenido.length > Math.ceil((2 * 1024 * 1024 * 4) / 3) + 4) throw new Invalido("El archivo pasa de 2 MB.");
        const buf = Buffer.from(d.contenido, "base64");
        let crudo: unknown;
        if (nombre.endsWith(".docx")) crudo = parsearRutinas(leerDocx(buf));
        else if (nombre.endsWith(".json")) {
          try {
            crudo = JSON.parse(buf.toString("utf8"));
          } catch {
            throw new Invalido("El .json no se pudo leer.");
          }
        } else throw new Invalido("Sube el documento en .docx o .json.");
        const n = normalizarEstructura(crudo);
        const equipo = await equipoActivo();
        // Sin código "LOS-…" en el documento, el nombre del archivo (sin extensión)
        // hace de nombre: la pantalla lo exige al guardar y no tiene dónde escribirlo.
        const delArchivo = texto(d.nombre, 200).replace(/\.(docx|json)$/i, "").trim().slice(0, 60);
        return {
          documento: n.documento || delArchivo || "Rutinas",
          titulo: n.titulo,
          lineamientos: n.lineamientos,
          personas: n.personas.map((p, i) => {
            const perfil = n.perfiles[i];
            perfilAplicable(p.nombre, perfil);
            const sugerido = p.persona && equipo.some((u: any) => u.documentId === p.persona) ? p.persona : coincidir(p.nombre, equipo);
            return { ...p, perfil, sugerido };
          }),
        };
      });
    },

    async guardarRutinas(ctx) {
      // Con personas: funciones y horarios del equipo (documento de rutinas individuales).
      if (Array.isArray(ctx.request.body?.data?.personas)) return guardarFunciones(ctx);
      return conDireccion(ctx, async () => {
        const d = ctx.request.body?.data ?? {};
        if (typeof d.correoRutinas !== "boolean") throw new Invalido("correoRutinas debe ser verdadero o falso.");
        const antes = await leerAjustes(strapi);
        await guardarAjustes(strapi, { correoRutinas: d.correoRutinas });
        if (antes.correoRutinas !== d.correoRutinas) {
          await registrar(ctx.state.user.id, "Rutinas", "correo", `correo de las rutinas ${d.correoRutinas ? "encendido" : "apagado"}`, { correoRutinas: { de: antes.correoRutinas, a: d.correoRutinas } });
        }
        return { correoRutinas: d.correoRutinas, correoApagadoEnServidor: correoApagadoEnServidor() };
      });
    },
  };
};
