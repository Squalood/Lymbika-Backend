/**
 * «Mi trabajo» y el recorrido especialista → equipo → especialista.
 *
 * - GET  /operacion/mi-trabajo                  pendientes de quien entra (+ «Nuevos de especialistas», «Mis casos» o escalados).
 * - GET  /operacion/trabajo/caso/:documentId    el caso abierto: paciente, pendientes, estudios y actividad.
 * - POST /operacion/coordinar                   el especialista pide trabajo al equipo (una tarea por necesidad, en paralelo).
 * - POST /operacion/trabajo/:id/tomar           alguien del equipo toma un pendiente.
 * - POST /operacion/trabajo/:id/borrador        prepara (o edita) el mensaje para el paciente: «Borrador listo».
 * - POST /operacion/trabajo/:id/enviado         la persona confirma que lo envió (el canal no está conectado).
 * - POST /operacion/trabajo/:id/resolver        hecho (o decisión registrada).
 * - POST /operacion/estudios/:id/incorporar     el equipo incorpora el estudio → al médico le aparece «Estudio disponible».
 * - POST /operacion/trabajo/:id/indicacion      el médico deja su indicación → el equipo recibe la siguiente acción.
 *
 * Toda escritura lleva `opKey` del cliente: repetirla no duplica caso, tarea,
 * envío ni bitácora. La identidad sale del JWT; un especialista solo opera sus
 * casos (`casoVisible`), y lo confidencial solo lo ve quien tiene `veConfidencial`.
 * Ninguna respuesta pensada para mostrarse lleva folio.
 */

import { CAMPOS_USUARIO, FORMATO_OPKEY, casoVisible, doctorDelUsuario, filtroCasoDeDoctor, nombreDeUsuario } from "../../case/utils/alcance";
import { ConflictoOpKey } from "../../actividad/services/actividad";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { cargarEquipo, miembroPorId, type Miembro } from "../utils/equipo";
import { nombrePaciente } from "../utils/pacientes";
import { crearTareaServidor } from "../utils/tareas";
import { ESTADOS_ABIERTOS, type TipoTrabajo } from "../utils/tipos";
import {
  ETIQUETA_ETAPA,
  POPULATE_TAREA,
  SELECT_TAREA,
  TAREA,
  aPendiente,
  enlaceWhatsapp,
  esperasPorCaso,
  ordenar,
  requiereDecision,
  sinFolio,
  textoBorrador,
} from "../utils/trabajo";

const CASO = "api::case.case";
const ESTUDIO = "api::estudio.estudio";
const ACT = "api::actividad.actividad";
const USER = "plugin::users-permissions.user";
const DOC_ID = /^[a-z0-9]{20,32}$/;
const DIAS_NUEVOS = 14;

/** Lo que el médico puede pedir al equipo y en qué se convierte. */
const NECESIDADES: Record<string, { tipo: TipoTrabajo; accion: (d: string) => string }> = {
  disponibilidad: { tipo: "agenda", accion: (d) => (d ? `Confirmar disponibilidad: ${d}` : "Confirmar disponibilidad del paciente") },
  estudio: { tipo: "estudio", accion: (d) => `Recuperar estudio: ${d || "estudio pendiente"}` },
  cotizacion: { tipo: "cotizacion", accion: (d) => (d ? `Preparar cotización: ${d}` : "Preparar cotización") },
  agenda: { tipo: "agenda", accion: (d) => (d ? `Agendar: ${d}` : "Agendar cita") },
  cirugia: { tipo: "logistica_quirurgica", accion: (d) => (d ? `Coordinar cirugía: ${d}` : "Coordinar cirugía") },
  seguimiento: { tipo: "seguimiento", accion: (d) => (d ? `Dar seguimiento: ${d}` : "Dar seguimiento al paciente") },
};
const SIGUIENTES = ["cotizacion", "agenda", "estudio", "cirugia", "seguimiento", "ninguno"] as const;

const esDireccion = (m: Miembro | null) => m?.nivel === "direccion" || m?.nivel === "direccion_medica";
const esControl = (m: Miembro | null) => m?.nivel === "control" || Boolean(m?.areas.includes("control"));
const textoLimpio = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

class ErrorHttp extends Error {
  constructor(public estado: number, mensaje: string) {
    super(mensaje);
  }
}
const prohibido = (m = "No puedes hacer esto con este pendiente.") => new ErrorHttp(403, m);
const noEncontrado = () => new ErrorHttp(404, "No encontré ese pendiente.");
const invalido = (m: string) => new ErrorHttp(400, m);

function responder(ctx: any, e: unknown) {
  if (e instanceof ErrorHttp) {
    ctx.status = e.estado;
    ctx.body = { data: null, error: { status: e.estado, name: e.estado === 404 ? "NotFoundError" : e.estado === 403 ? "ForbiddenError" : "ValidationError", message: e.message } };
    return;
  }
  if (e instanceof ConflictoOpKey) {
    ctx.status = 409;
    ctx.body = { data: null, error: { status: 409, name: "ConflictError", message: "Esta operación ya se registró con otro contenido. Recarga e intenta de nuevo." } };
    return;
  }
  throw e;
}

function opKeyDe(body: any): string {
  const k = body?.opKey;
  if (typeof k !== "string" || !FORMATO_OPKEY.test(k)) throw invalido("Falta opKey (8–200 caracteres: letras, números, : _ . -).");
  return k;
}

async function quienSoy(strapi: any, user: any) {
  const [m, doctor] = await Promise.all([miembroPorId(strapi, user.id), doctorDelUsuario(strapi, user.id)]);
  // Coordinación médica delega y da seguimiento a todos los casos: aunque sea especialista, ve cualquier caso.
  const coordina = Boolean(m?.areas.includes("coordinacion_medica"));
  return { m, doctor, ve: Boolean(m?.veConfidencial), coordina, alcance: coordina ? null : doctor };
}

/** Tarea con lo necesario para operarla, si quien la pide puede verla. */
async function cargarTarea(strapi: any, id: unknown, yo: { userId: number; doctor: any; ve: boolean; alcance?: any }) {
  if (typeof id !== "string" || !DOC_ID.test(id)) throw noEncontrado();
  const t = await strapi.db.query(TAREA).findOne({
    where: { documentId: id },
    select: [...SELECT_TAREA, "opKey", "evidencia"],
    populate: {
      ...POPULATE_TAREA,
      caso: { ...POPULATE_TAREA.caso, select: [...POPULATE_TAREA.caso.select, "phone", "estado"] },
    },
  });
  if (!t) throw noEncontrado();
  if (t.confidencial && !yo.ve) throw noEncontrado();
  const alcance = yo.alcance === undefined ? yo.doctor : yo.alcance;
  if (alcance) {
    if (!t.caso || !(await casoVisible(strapi, t.caso.documentId, alcance))) throw noEncontrado();
  }
  return t;
}

async function bitacora(strapi: any, datos: { casoDocumentId: string; autorId: number; tipo: "nota" | "captura" | "sistema"; texto: string; opKey: string; tipoRegistro?: string }) {
  return strapi.service(ACT).registrar(datos);
}

const abierta = (t: any) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);

/** Usuario del médico del caso (el que revisa el estudio), si tiene cuenta. */
async function usuarioDelMedico(strapi: any, casoDocumentId: string): Promise<number | null> {
  const c = await strapi.db.query(CASO).findOne({ where: { documentId: casoDocumentId }, populate: { selected_doctor: { select: ["documentId"] } } });
  const d = c?.selected_doctor?.documentId;
  if (!d) return null;
  const u = await strapi.db.query(USER).findOne({ where: { doctor: { documentId: d }, blocked: { $ne: true } }, select: ["id"] });
  return u?.id ?? null;
}

export default ({ strapi }) => ({
  // ── Lectura ──────────────────────────────────────────────────────────────
  async miTrabajo(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const hoy = hoyLocal();
    const { m, doctor, ve, coordina, alcance } = await quienSoy(strapi, user);
    // Escalados: los ve quien coordina; dirección médica solo si nadie tiene coordinación médica (respaldo).
    const veEscalados =
      coordina || m?.nivel === "direccion" || (m?.nivel === "direccion_medica" && !(await cargarEquipo(strapi)).some((x) => x.areas.includes("coordinacion_medica")));

    const filtros: any[] = [{ responsable: { id: { $eq: user.id } } }, { estado: { $in: [...ESTADOS_ABIERTOS] } }];
    if (!ve) filtros.push({ confidencial: { $ne: true } });
    if (alcance) filtros.push({ caso: filtroCasoDeDoctor(alcance) });
    const mias = await strapi.db.query(TAREA).findMany({ where: { $and: filtros }, select: SELECT_TAREA, populate: POPULATE_TAREA, orderBy: [{ vencimiento: "asc" }, { id: "asc" }], limit: 100 });

    // Nuevos de especialistas: lo que pidieron los consultorios y nadie ha tomado (todo el equipo lo ve).
    const nuevos = doctor
      ? []
      : await strapi.db.query(TAREA).findMany({
          where: {
            $and: [
              { origen: "medico" },
              { estado: { $in: [...ESTADOS_ABIERTOS] } },
              { createdAt: { $gte: new Date(Date.parse(`${sumarDias(hoy, -DIAS_NUEVOS)}T00:00:00Z`)).toISOString() } },
              { $or: [{ responsable: { id: { $null: true } } }, { aceptacion: "pendiente_aceptacion" }] },
              ...(ve ? [] : [{ confidencial: { $ne: true } }]),
            ],
          },
          select: SELECT_TAREA,
          populate: POPULATE_TAREA,
          orderBy: [{ createdAt: "desc" }],
          limit: 50,
        });

    // Dirección: todo lo escalado del equipo, con responsable actual y a quién se espera.
    const escaladas = veEscalados
      ? (
          await strapi.db.query(TAREA).findMany({
            where: {
              $and: [
                { estado: { $in: [...ESTADOS_ABIERTOS] } },
                { $or: [{ origen: "escalamiento" }, { tipoTrabajo: { $in: ["decision_clinica", "decision_direccion"] } }, { titulo: { $startsWith: "Cirugía en riesgo" } }] },
                ...(ve ? [] : [{ confidencial: { $ne: true } }]),
              ],
            },
            select: SELECT_TAREA,
            populate: POPULATE_TAREA,
            orderBy: [{ createdAt: "desc" }],
            limit: 50,
          })
        ).filter(requiereDecision)
      : [];

    const casoIds = [...new Set([...mias, ...nuevos, ...escaladas].map((t: any) => t.caso?.id).filter(Boolean))] as number[];
    const esperas = await esperasPorCaso(strapi, casoIds, ve);
    const a = (t: any) => aPendiente(t, user.id, hoy, esperas);

    // Mis casos (especialista): cada caso con quién lo lleva y el siguiente paso.
    let misCasos: any[] | null = null;
    if (doctor) {
      const casos = await strapi.db.query(CASO).findMany({
        where: { $and: [filtroCasoDeDoctor(doctor), { estado: { $notIn: ["closed_won", "closed_lost"] } }] },
        select: ["id", "documentId", "fullName", "estado", "nextAction", "surgeryDate", "updatedAt"],
        populate: { medical_service: { select: ["name"] }, coordinator: { select: CAMPOS_USUARIO } },
        orderBy: [{ updatedAt: "desc" }],
        limit: 40,
      });
      const abiertas = casos.length
        ? await strapi.db.query(TAREA).findMany({
            where: { $and: [{ caso: { id: { $in: casos.map((c: any) => c.id) } } }, { estado: { $in: [...ESTADOS_ABIERTOS] } }, { confidencial: { $ne: true } }] },
            select: SELECT_TAREA,
            populate: POPULATE_TAREA,
            limit: 300,
          })
        : [];
      misCasos = casos.map((c: any) => {
        const suyas = abiertas.filter((t: any) => t.caso?.documentId === c.documentId).map(a);
        return {
          documentId: c.documentId,
          paciente: nombrePaciente(c.fullName),
          procedimiento: c.medical_service?.name ?? null,
          etapa: ETIQUETA_ETAPA[c.estado] ?? c.estado,
          siguientePaso: sinFolio(c.nextAction) || suyas.find((p) => p.responsable?.documentId !== user.documentId)?.accion || null,
          coordinador: c.coordinator ? nombreDeUsuario(c.coordinator) : null,
          estudioDisponible: suyas.some((p) => p.estado === "estudio_disponible"),
          pendientes: suyas.map((p) => ({
            id: p.id,
            accion: p.accion,
            quien: p.responsable ? p.responsable.nombre : `Por asignar · ${p.area}`,
            tomado: Boolean(p.responsable) && p.aceptacion !== "pendiente_aceptacion",
            estado: p.estado,
          })),
        };
      });
    }

    ctx.body = {
      data: {
        fecha: hoy,
        persona: m ? { nombre: m.nombre, nivel: m.nivel, areas: m.areas } : { nombre: nombreDeUsuario(user), nivel: doctor ? "medico" : "operativo", areas: [] },
        perfil: doctor ? "medico" : esDireccion(m) ? "direccion" : "equipo",
        pendientes: ordenar(mias.map(a)),
        nuevosEspecialistas: doctor ? null : nuevos.map(a),
        escalados: veEscalados ? escaladas.map(a) : null,
        misCasos,
      },
    };
  },

  async caso(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const { doctor, ve, alcance } = await quienSoy(strapi, user);
      const id = ctx.params.documentId;
      if (typeof id !== "string" || !DOC_ID.test(id) || !(await casoVisible(strapi, id, alcance))) throw new ErrorHttp(404, "No encontré ese caso.");
      const c = await strapi.db.query(CASO).findOne({
        where: { documentId: id },
        select: ["id", "documentId", "fullName", "estado", "estadoContacto", "nextAction", "nextActionDue", "surgeryDate", "updatedAt"],
        populate: {
          medical_service: { select: ["name"] },
          hospital: { select: ["hospitalName"] },
          selected_doctor: { select: ["doctorName"] },
          coordinator: { select: CAMPOS_USUARIO },
          documents: { select: ["id", "name", "url", "mime", "createdAt"] },
        },
      });
      const hoy = hoyLocal();
      const [tareas, estudios, actividad] = await Promise.all([
        strapi.db.query(TAREA).findMany({
          where: { $and: [{ caso: { id: c.id } }, { estado: { $in: [...ESTADOS_ABIERTOS] } }, ...(ve ? [] : [{ confidencial: { $ne: true } }])] },
          select: SELECT_TAREA,
          populate: POPULATE_TAREA,
          limit: 50,
        }),
        strapi.db.query(ESTUDIO).findMany({
          where: { caso: { id: c.id }, estado: { $ne: "cancelado" } },
          select: ["documentId", "tipo", "estado", "nota", "motivoRevision", "documentoId", "fechaResultado", "revisadoEn", "fechaPrometida"],
          orderBy: [{ updatedAt: "desc" }],
          limit: 20,
        }),
        strapi.db.query(ACT).findMany({
          where: { caso: { id: c.id } },
          select: ["tipo", "texto", "fecha", "tipoRegistro"],
          populate: { autor: { select: CAMPOS_USUARIO } },
          orderBy: [{ fecha: "desc" }],
          limit: 12,
        }),
      ]);
      const esperas = await esperasPorCaso(strapi, [c.id], ve);
      const docs = (c.documents ?? []).map((d: any) => ({ id: d.id, nombre: d.name, url: d.url, tipo: d.mime ?? null }));
      // Último contacto con el paciente: solo mensajes registrados, no cualquier movimiento del caso.
      const contacto = actividad.find((x: any) => x.tipoRegistro === "mensajes");
      ctx.body = {
        data: {
          caso: {
            documentId: c.documentId,
            paciente: nombrePaciente(c.fullName),
            procedimiento: c.medical_service?.name ?? null,
            hospital: c.hospital?.hospitalName ?? null,
            consultorio: c.selected_doctor?.doctorName ?? null,
            fechaCirugia: c.surgeryDate ? String(c.surgeryDate).slice(0, 10) : null,
            etapa: ETIQUETA_ETAPA[c.estado] ?? c.estado,
            siguientePaso: sinFolio(c.nextAction) || null,
            coordinador: c.coordinator ? nombreDeUsuario(c.coordinator) : null,
            esperandoRespuesta: c.estadoContacto === "esperando_respuesta",
            ultimoContacto: contacto ? { texto: sinFolio(contacto.texto), fecha: contacto.fecha } : null,
          },
          pendientes: ordenar(tareas.map((t: any) => aPendiente(t, user.id, hoy, esperas))),
          estudios: estudios.map((e: any) => ({
            documentId: e.documentId,
            tipo: e.tipo,
            estado: e.estado,
            nota: e.nota ?? null,
            motivoRevision: e.motivoRevision ?? null,
            fechaResultado: e.fechaResultado ?? null,
            revisadoEn: e.revisadoEn ?? null,
            documento: docs.find((d: any) => d.id === e.documentoId) ?? null,
          })),
          documentos: docs,
          actividad: actividad.map((x: any) => ({ tipo: x.tipo, texto: sinFolio(x.texto), fecha: x.fecha, autor: x.autor ? nombreDeUsuario(x.autor) : null })),
        },
      };
    } catch (e) {
      responder(ctx, e);
    }
  },

  // ── Especialista: «Coordinar este caso» ─────────────────────────────────
  async coordinar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const body = ctx.request.body ?? {};
      const opKey = opKeyDe(body);
      const { m, doctor, alcance, coordina } = await quienSoy(strapi, user);
      if (!doctor && !coordina) throw prohibido("«Coordinar este caso» es para el especialista o coordinación médica.");
      const quien = doctor?.doctorName ?? m?.nombre ?? "Coordinación médica";
      const caso = await casoVisible(strapi, body.caso, alcance);
      if (!caso) throw new ErrorHttp(404, "No encontré ese caso.");
      const lista = Array.isArray(body.necesidades) ? body.necesidades : [];
      if (!lista.length || lista.length > 5) throw invalido("Indica de 1 a 5 cosas que necesitas del equipo.");
      const necesidades = lista.map((n: any) => ({ tipo: String(n?.tipo ?? ""), detalle: textoLimpio(n?.detalle, 200) }));
      if (necesidades.some((n) => !NECESIDADES[n.tipo])) throw invalido("Necesidad desconocida.");
      const nota = textoLimpio(body.nota, 500);

      const creadas: string[] = [];
      for (const [i, n] of necesidades.entries()) {
        const def = NECESIDADES[n.tipo];
        let estudioDocumentId: string | null = null;
        if (n.tipo === "estudio") {
          const clave = `${opKey}:estudio:${i}`;
          const previo = await strapi.db.query(ESTUDIO).findOne({ where: { opKey: clave }, select: ["documentId"] });
          estudioDocumentId =
            previo?.documentId ??
            (await strapi.documents(ESTUDIO).create({ data: { caso: caso.documentId, tipo: n.detalle || "Estudio", estado: "solicitado", opKey: clave } as any })).documentId;
        }
        const r = await crearTareaServidor(strapi, {
          casoDocumentId: caso.documentId,
          titulo: def.accion(n.detalle),
          tipo: def.tipo,
          origen: "medico",
          opKey: `${opKey}:${i}`,
          motivo: `${quien} pidió: ${n.detalle || def.accion("")}${nota ? `. Nota: ${nota}` : ""}`,
          estudioDocumentId,
          porAceptar: true,
          autorId: user.id,
          vencimiento: sumarDias(hoyLocal(), 1),
        });
        creadas.push(r.documentId);
      }
      await bitacora(strapi, {
        casoDocumentId: caso.documentId,
        autorId: user.id,
        tipo: "nota",
        texto: `${quien} pidió al equipo: ${necesidades.map((n) => NECESIDADES[n.tipo].accion(n.detalle).toLowerCase()).join("; ")}${nota ? `. Nota: ${nota}` : ""}`,
        opKey: `${opKey}:nota`,
        tipoRegistro: "solicitud_medico",
      });
      if (caso.estado === "new") await strapi.documents(CASO).update({ documentId: caso.documentId, data: { estado: "in_coordination" } as any });
      ctx.body = { data: { caso: caso.documentId, pendientes: creadas } };
    } catch (e) {
      responder(ctx, e);
    }
  },

  // ── Equipo ────────────────────────────────────────────────────────────────
  async tomar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const yo = await quienSoy(strapi, user);
      if (yo.doctor) throw prohibido("Los pendientes del equipo los toma el equipo.");
      const t = await cargarTarea(strapi, ctx.params.id, { userId: user.id, ...yo });
      if (!abierta(t)) throw invalido("Este pendiente ya está cerrado.");
      const yaEsMio = t.responsable?.id === user.id && t.aceptacion === "aceptada";
      if (!yaEsMio) {
        await strapi.documents(TAREA).update({
          documentId: t.documentId,
          data: { responsable: user.id, aceptacion: "aceptada", ...(t.responsable && t.responsable.id !== user.id ? { responsableAnterior: t.responsable.id } : {}) } as any,
        });
      }
      if (t.caso) {
        await bitacora(strapi, { casoDocumentId: t.caso.documentId, autorId: user.id, tipo: "sistema", texto: `${nombreDeUsuario(user)} tomó: ${sinFolio(t.titulo)}`, opKey: `tomar:${t.documentId}:${user.id}` });
      }
      ctx.body = { data: { id: t.documentId, duplicado: yaEsMio } };
    } catch (e) {
      responder(ctx, e);
    }
  },

  async borrador(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const body = ctx.request.body ?? {};
      const yo = await quienSoy(strapi, user);
      if (yo.doctor) throw prohibido();
      const t = await cargarTarea(strapi, ctx.params.id, { userId: user.id, ...yo });
      if (t.responsable?.id !== user.id) throw prohibido("Solo quien tiene el pendiente prepara el mensaje.");
      if (!t.caso) throw invalido("Este pendiente no tiene paciente.");
      const previo = t.borrador && typeof t.borrador.texto === "string" ? t.borrador : null;
      const editado = textoLimpio(body.texto, 1500);
      let b = previo;
      if (!previo || (editado && previo.estado !== "enviado" && editado !== previo.texto)) {
        b = { estado: "listo", texto: editado || textoBorrador(t, (yo.m?.nombre ?? nombreDeUsuario(user)).split(" ")[0]), canal: "whatsapp", preparadoEn: new Date().toISOString(), enviadoEn: null };
        await strapi.documents(TAREA).update({ documentId: t.documentId, data: { borrador: b } as any });
      }
      ctx.body = { data: { estado: b.estado, texto: b.texto, enlace: enlaceWhatsapp(t.caso.phone, b.texto), canalConectado: false } };
    } catch (e) {
      responder(ctx, e);
    }
  },

  async enviado(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const yo = await quienSoy(strapi, user);
      if (yo.doctor) throw prohibido();
      const t = await cargarTarea(strapi, ctx.params.id, { userId: user.id, ...yo });
      if (t.responsable?.id !== user.id) throw prohibido();
      const b = t.borrador && typeof t.borrador.texto === "string" ? t.borrador : null;
      if (!b) throw invalido("Primero prepara el mensaje.");
      const duplicado = b.estado === "enviado";
      if (!duplicado) {
        await strapi.documents(TAREA).update({ documentId: t.documentId, data: { borrador: { ...b, estado: "enviado", enviadoEn: new Date().toISOString() } } as any });
        if (t.caso && t.caso.estadoContacto !== "agendado") {
          await strapi.documents(CASO).update({ documentId: t.caso.documentId, data: { estadoContacto: "esperando_respuesta" } as any });
        }
      }
      await bitacora(strapi, {
        casoDocumentId: t.caso.documentId,
        autorId: user.id,
        tipo: "captura",
        texto: `Mensaje al paciente enviado por WhatsApp (lo confirmó ${nombreDeUsuario(user)}): ${sinFolio(t.titulo)}`,
        opKey: `borrador:${t.documentId}:enviado`,
        tipoRegistro: "mensajes",
      });
      ctx.body = { data: { id: t.documentId, duplicado } };
    } catch (e) {
      responder(ctx, e);
    }
  },

  async resolver(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const body = ctx.request.body ?? {};
      opKeyDe(body);
      const yo = await quienSoy(strapi, user);
      const t = await cargarTarea(strapi, ctx.params.id, { userId: user.id, ...yo });
      const decision = requiereDecision(t);
      const puede = t.responsable?.id === user.id || (decision && (esDireccion(yo.m) || yo.coordina)) || (!yo.doctor && esControl(yo.m));
      if (!puede) throw prohibido();
      const evidencia = textoLimpio(body.evidencia, 500);
      if (decision && !evidencia) throw invalido("Escribe la decisión.");
      const duplicado = t.estado === "hecha";
      if (!duplicado) {
        if (!abierta(t)) throw invalido("Este pendiente ya está cerrado.");
        await strapi.documents(TAREA).update({ documentId: t.documentId, data: { estado: "hecha", completadaEn: new Date().toISOString(), evidencia: evidencia || null } as any });
      }
      if (t.caso) {
        await bitacora(strapi, {
          casoDocumentId: t.caso.documentId,
          autorId: user.id,
          tipo: decision ? "nota" : "sistema",
          texto: `${decision ? "Decisión" : "Hecho"}: ${sinFolio(t.titulo)}${evidencia || t.evidencia ? ` — ${evidencia || t.evidencia}` : ""}`,
          opKey: `resolver:${t.documentId}`,
          ...(decision ? { tipoRegistro: "decision" } : {}),
        });
      }
      ctx.body = { data: { id: t.documentId, duplicado } };
    } catch (e) {
      responder(ctx, e);
    }
  },

  async incorporar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const body = ctx.request.body ?? {};
      const opKey = opKeyDe(body);
      const yo = await quienSoy(strapi, user);
      if (yo.doctor) throw prohibido("El estudio lo incorpora el equipo.");
      const id = ctx.params.id;
      if (typeof id !== "string" || !DOC_ID.test(id)) throw new ErrorHttp(404, "No encontré ese estudio.");
      const e = await strapi.db.query(ESTUDIO).findOne({
        where: { documentId: id },
        select: ["documentId", "tipo", "estado"],
        populate: { caso: { select: ["documentId"], populate: { documents: { select: ["id"] } } } },
      });
      if (!e?.caso) throw new ErrorHttp(404, "No encontré ese estudio.");
      const nota = textoLimpio(body.nota, 600);
      const motivo = textoLimpio(body.motivoRevision, 300);
      if (!motivo) throw invalido("Escribe el motivo de la revisión para el especialista.");
      const documentoId = body.documentoId == null || body.documentoId === "" ? null : Number(body.documentoId);
      if (documentoId != null && !(e.caso.documents ?? []).some((d: any) => d.id === documentoId)) throw invalido("Ese documento no es de este caso.");

      if (e.estado !== "resultado_recibido") {
        await strapi.documents(ESTUDIO).update({
          documentId: e.documentId,
          data: { estado: "resultado_recibido", fechaResultado: hoyLocal(), nota: nota || null, motivoRevision: motivo, documentoId } as any,
        });
      }
      const medicoId = await usuarioDelMedico(strapi, e.caso.documentId);
      const r = await crearTareaServidor(strapi, {
        casoDocumentId: e.caso.documentId,
        titulo: `Revisar estudio: ${e.tipo}`,
        tipo: "revision_estudio",
        origen: "estudio",
        opKey: `estudio:${e.documentId}:revision`,
        motivo,
        estudioDocumentId: e.documentId,
        responsableFijoId: medicoId,
        autorId: user.id,
        vencimiento: sumarDias(hoyLocal(), 1),
      });
      // El pendiente del equipo que pedía recuperar este estudio queda hecho.
      const delEquipo = await strapi.db.query(TAREA).findMany({ where: { estudio: { documentId: e.documentId }, tipoTrabajo: "estudio", estado: { $in: [...ESTADOS_ABIERTOS] } }, select: ["documentId"] });
      for (const x of delEquipo) {
        await strapi.documents(TAREA).update({ documentId: x.documentId, data: { estado: "hecha", completadaEn: new Date().toISOString(), evidencia: "Estudio incorporado" } as any });
      }
      await bitacora(strapi, { casoDocumentId: e.caso.documentId, autorId: user.id, tipo: "captura", texto: `Estudio incorporado para revisión del especialista: ${e.tipo}`, opKey: `estudio:${e.documentId}:incorporado:${opKey}`.slice(0, 200), tipoRegistro: "estudio" });
      ctx.body = { data: { estudio: e.documentId, revision: r.documentId, medicoConCuenta: Boolean(medicoId), duplicado: !r.creada } };
    } catch (err) {
      responder(ctx, err);
    }
  },

  // ── Especialista: indicación tras revisar el estudio ───────────────────
  async indicacion(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    try {
      const body = ctx.request.body ?? {};
      const opKey = opKeyDe(body);
      const yo = await quienSoy(strapi, user);
      if (!yo.doctor) throw prohibido("La indicación la registra el especialista.");
      const t = await cargarTarea(strapi, ctx.params.id, { userId: user.id, ...yo });
      if (t.tipoTrabajo !== "revision_estudio" || t.responsable?.id !== user.id) throw prohibido();
      const indicacion = textoLimpio(body.indicacion, 1000);
      if (!indicacion) throw invalido("Escribe tu indicación.");
      const siguiente = String(body.siguiente ?? "ninguno");
      if (!(SIGUIENTES as readonly string[]).includes(siguiente)) throw invalido("Siguiente paso desconocido.");
      const detalle = textoLimpio(body.detalle, 200);

      // La indicación se registra tal como la dio el médico (el sistema no la sugiere ni la interpreta).
      await bitacora(strapi, { casoDocumentId: t.caso.documentId, autorId: user.id, tipo: "nota", texto: `Indicación de ${yo.doctor.doctorName}: ${indicacion}`, opKey: `${opKey}:indicacion`, tipoRegistro: "decision" });
      if (t.estudio?.documentId) await strapi.documents(ESTUDIO).update({ documentId: t.estudio.documentId, data: { revisadoEn: new Date().toISOString() } as any });
      if (abierta(t)) {
        await strapi.documents(TAREA).update({ documentId: t.documentId, data: { estado: "hecha", completadaEn: new Date().toISOString(), evidencia: indicacion.slice(0, 500) } as any });
      }
      let siguientePendiente: string | null = null;
      if (siguiente !== "ninguno") {
        const def = NECESIDADES[siguiente];
        let estudioDocumentId: string | null = null;
        if (siguiente === "estudio") {
          const clave = `${opKey}:estudio`;
          const previo = await strapi.db.query(ESTUDIO).findOne({ where: { opKey: clave }, select: ["documentId"] });
          estudioDocumentId = previo?.documentId ?? (await strapi.documents(ESTUDIO).create({ data: { caso: t.caso.documentId, tipo: detalle || "Estudio", estado: "solicitado", opKey: clave } as any })).documentId;
        }
        const r = await crearTareaServidor(strapi, {
          casoDocumentId: t.caso.documentId,
          titulo: def.accion(detalle),
          tipo: def.tipo,
          origen: "medico",
          opKey: `${opKey}:siguiente`,
          motivo: `Indicación de ${yo.doctor.doctorName}: ${indicacion}`.slice(0, 1000),
          estudioDocumentId,
          porAceptar: true,
          autorId: user.id,
          vencimiento: sumarDias(hoyLocal(), 1),
        });
        siguientePendiente = r.documentId;
      }
      ctx.body = { data: { id: t.documentId, siguiente: siguientePendiente } };
    } catch (e) {
      responder(ctx, e);
    }
  },
});
