/**
 * operacion controller (sin content type) — encargo LOS.
 *
 * - POST /operacion/rutinas/:rutina   disparo manual (prueba o recuperación).
 * - GET  /operacion/hoy               panel "Hoy" del usuario del JWT.
 * - GET  /operacion/equipo/carga      capacidad y carga por persona.
 * - GET  /operacion/equipo?area=      directorio: quién hace qué, horario y si está disponible ahora.
 * - POST /operacion/alertas           urgencia clínica: alerta inmediata.
 * - POST /operacion/escalar           bloqueo / decisión clínica / dirección.
 * - GET  /reportes/cirugias           contar_cirugias(desde, hasta).
 * - GET  /operacion/proyectos         proyectos sin caso con su avance.
 * - PUT  /operacion/proyectos/:clave  cerrar o reabrir (supervisión o dirección).
 *
 * Identidad siempre del JWT. El especialista solo cuenta las cirugías de sus
 * casos. Lo confidencial nunca sale hacia quien no lo ve.
 */

import { estadoEquipo } from "../utils/estado-equipo";
import { cargarPanorama } from "../utils/panorama";
import { cargarDatosPuntos, claveDe, leerPuntos, puntosDe, resolverNombres, resumenPunto, type Punto } from "../utils/puntos";
import { CAMPOS_USUARIO, FORMATO_OPKEY, casoVisible, nombreDeUsuario, doctorDelUsuario, esDoctor, esFechaValida, filtroCasoDeDoctor, filtroTareaDeAlcance } from "../../case/utils/alcance";
import { nombrePaciente } from "../utils/pacientes";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { alertarUrgencia, escalar, type TipoEscalamiento } from "../utils/alertas";
import { contarCirugias } from "../utils/cirugias";
import { cargarEquipo, dentroDeHorario, esSoloDoctor, miembroPorId } from "../utils/equipo";
import { completarConCaptura } from "../utils/captura";
import {
  ACCION_DE_CAPTURA,
  AVISO_SIN_AVANCE_MIN,
  aplicaCaptura,
  avanceDelDia,
  casosSinMovimiento,
  claveCaptura,
  contactosDelDia,
  cumplimientoPorPersona,
  esEscalamiento,
  esUrgente,
  listaRosa,
  minutosSinAvance,
  planCaptura,
  siguienteTarea,
  textoCorto,
} from "../utils/jornada";
import { AREAS } from "../utils/tipos";
import { RUTINAS, type Rutina, ejecutarRutina } from "../utils/reloj";
import { capacidadEquipo } from "../utils/rutinas";
import { cargarSnapshot } from "../utils/snapshot";
import { quienTeEspera, type Decision, type SugerenciaOp } from "../utils/decisiones";
import { guardarAjustes, leerAjustes, leerFunciones } from "../utils/ajustes";
import { esSupervision } from "../utils/equipo";
import { combinarProyectos, estadoProyecto, proyectosAbiertos, puedeCapturarProyecto, type EstadoProyecto } from "../utils/proyectos";
import { diasAtraso, pideCompromiso, pideDecision } from "../utils/vencidos";
import { rutinaParaPanel } from "../utils/mi-rutina";
import { preciosPorSucursal } from "../utils/precios";
import { citasApartadas, MAX_DIAS_APARTADAS } from "../utils/citas-apartadas";
import { quePedir } from "../utils/que-pedir";
import { analizarAtrasadas } from "../utils/atrasadas";
import { resolverSolas } from "../utils/deteccion";
import { cargarCortes } from "../utils/cortes";
import { cargarContradicciones } from "../utils/contradicciones";
import { SIN_AVISOS_MEDICO } from "../../entrega/utils/avisos-medico";

const PESO_PRIORIDAD: Record<string, number> = { urgente: 0, alta: 1, normal: 2 };
const ESCALAMIENTOS: TipoEscalamiento[] = ["operativo", "clinico", "precio", "direccion", "urgencia", "contacto"];
const MAX_DIAS = 400;

/** Pueden disparar rutinas a mano: control, datos/técnico y dirección. */
const puedeDisparar = (m: any) =>
  Boolean(m) && (m.areas.includes("control") || ["tecnico", "direccion", "direccion_medica"].includes(m.nivel));

/**
 * "¿Qué decido hoy?" de dirección: el cálculo puro más lo que no está en la
 * foto (sugerencias nuevas del equipo y el nombre corto del paciente). Si quien
 * entra está ligado a un médico, solo cuentan sus casos: el alcance de Strapi manda.
 */
async function decisionesDe(m: any, s: any, equipo: any[], hoy: string, ahora: Date, doctor: any) {
  let sugerencias: SugerenciaOp[] = [];
  if (m.nivel === "direccion") {
    const filas = await strapi.db.query("api::sugerencia.sugerencia").findMany({
      where: { estado: "nueva", createdAt: { $gte: `${sumarDias(hoy, -8)}T00:00:00.000Z` } },
      select: ["tipo", "texto", "createdAt"],
      populate: { autor: { select: ["id"] } },
      limit: 50,
    });
    sugerencias = filas.map((x: any) => ({
      autorId: x.autor?.id ?? null,
      tipo: x.tipo ?? "otro",
      texto: String(x.texto ?? ""),
      createdAt: x.createdAt instanceof Date ? x.createdAt.toISOString() : String(x.createdAt),
    }));
  }
  // Médico con nivel de dirección: el cálculo solo ve sus casos (lo sin caso sí).
  let foto = s;
  if (doctor) {
    const suyos = await strapi.db.query("api::case.case").findMany({ where: filtroCasoDeDoctor(doctor), select: ["documentId"] });
    const ve = new Set(suyos.map((c: any) => c.documentId));
    const deSuyos = (x: { casoDocumentId: string | null }) => !x.casoDocumentId || ve.has(x.casoDocumentId);
    foto = { ...s, casos: s.casos.filter((c: any) => ve.has(c.documentId)), tareas: s.tareas.filter(deSuyos), estudios: s.estudios.filter(deSuyos) };
  }
  const r = quienTeEspera(m, foto, equipo, hoy, ahora, sugerencias);
  const docs = [...new Set(r.items.map((i) => i.caso).filter(Boolean))] as string[];
  const casos = docs.length
    ? await strapi.db.query("api::case.case").findMany({
        where: { $and: [{ documentId: { $in: docs } }, filtroCasoDeDoctor(doctor)] },
        select: ["documentId", "fullName"],
        populate: { medical_service: { select: ["name"] } },
      })
    : [];
  const porDoc = new Map<string, any>(casos.map((c: any) => [c.documentId, c]));
  const items = r.items
    // Un caso que este usuario no ve (médico) no sale, ni siquiera su folio.
    .filter((i: Decision) => !i.caso || porDoc.has(i.caso))
    .map((i: Decision) => {
      const c = i.caso ? porDoc.get(i.caso) : null;
      return { ...i, paciente: c ? nombrePaciente(c.fullName) : null, servicio: c?.medical_service?.name ?? null };
    });
  return { ...r, items };
}

/** Avance de un proyecto para el panel: con el nombre de cada responsable, sin ids internos. */
function proyectoDto(p: EstadoProyecto, equipo: any[], puedeCapturar: boolean) {
  const nombre = (id: number | null) => (id == null ? null : (equipo.find((x) => x.id === id)?.nombre ?? null));
  return {
    clave: p.clave,
    nombre: p.nombre,
    estado: p.estado,
    total: p.total,
    hechas: p.hechas,
    abiertas: p.abiertas,
    vencidas: p.vencidas,
    sinEvidencia: p.sinEvidencia,
    cerrable: p.cerrable,
    puedeCapturar,
    tareas: p.tareas.map(({ responsableId, ...t }) => ({ ...t, responsable: nombre(responsableId) })),
  };
}

export default {
  /** Directorio para "¿a quién acudo?". Solo para el equipo; sin carga ni datos internos de jornada. */
  async equipo(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    // Correos y WhatsApp del personal: no son para el doctor de la red.
    if (await esSoloDoctor(strapi, user.id)) return ctx.forbidden("El directorio es solo para el equipo.");
    // Directorio: lo consulta cualquiera con `case.find` (lo exige la ruta),
    // tenga o no su jornada capturada. Solo lista a quien sí la tiene.
    const area = typeof ctx.query.area === "string" ? ctx.query.area : null;
    if (area && !(AREAS as readonly string[]).includes(area)) return ctx.badRequest("area inválida.");
    const ahora = new Date();
    const todos = await cargarEquipo(strapi);
    const equipo = todos.filter((m) => !area || (m.areas as string[]).includes(area));
    ctx.body = {
      data: equipo.map((m) => ({
        documentId: m.documentId,
        nombre: m.nombre,
        email: m.email,
        areas: m.areas,
        nivel: m.nivel,
        horario: m.horasJornada > 0 ? `${m.inicio}–${m.fin}` : null,
        disponibleAhora: m.horasJornada > 0 ? dentroDeHorario(m, ahora) : null,
        whatsapp: m.whatsapp,
      })),
      meta: {
        fuente: "Perfil de cada integrante (Strapi › Usuario).",
        ...(todos.length
          ? {}
          : { aviso: "Nadie tiene su jornada capturada: en el admin, Usuario › horasJornada, areasTrabajo y nivelEquipo de cada integrante." }),
      },
    };
  },

  async rutina(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!puedeDisparar(m)) return ctx.forbidden("Solo control, datos o dirección disparan rutinas a mano.");
    const rutina = ctx.params.rutina as Rutina;
    if (!(RUTINAS as readonly string[]).includes(rutina)) return ctx.badRequest(`rutina inválida (${RUTINAS.join(", ")}).`);
    const body = ctx.request.body ?? {};
    let ahora: Date | undefined;
    if (body.ahora !== undefined) {
      // Simular la hora solo fuera de producción (pruebas de horario).
      if (process.env.NODE_ENV === "production") return ctx.badRequest("ahora no se acepta en producción.");
      ahora = new Date(body.ahora);
      if (Number.isNaN(ahora.getTime())) return ctx.badRequest("ahora inválido.");
    }
    let soloUserId: number | null = null;
    if (typeof body.destinatario === "string") {
      const u = await strapi.db.query("plugin::users-permissions.user").findOne({ where: { documentId: body.destinatario }, select: ["id"] });
      if (!u) return ctx.badRequest("destinatario no encontrado.");
      soloUserId = u.id;
    }
    const r = await ejecutarRutina(strapi, rutina, {
      ahora,
      forzar: body.forzar !== false,
      repetir: body.repetir === true,
      reintentar: body.reintentar === true,
      soloUserId,
      // Planeador sin modelo (pruebas): solo fuera de producción.
      simular: process.env.NODE_ENV !== "production" && ["ok", "falla", "lento"].includes(body.simular) ? body.simular : null,
    });
    ctx.body = { data: r };
  },

  async hoy(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    const m = await miembroPorId(strapi, user.id);
    const ve = Boolean(m?.veConfidencial);
    const doctor = await doctorDelUsuario(strapi, user.id);

    // Ritmo y captura: con menos de 5 pendientes en su jornada, se completa su
    // día con tareas de captura (idempotente: una por tipo y día) antes de leer.
    const s = await cargarSnapshot(strapi, hoy);
    if (m && !esDoctor(doctor) && (await completarConCaptura(strapi, m, s, hoy, ahora))) {
      s.tareas = (await cargarSnapshot(strapi, hoy)).tareas;
    }

    const filtros: any[] = [
      { responsable: { id: { $eq: user.id } } },
      { estado: { $in: ["pendiente", "en_curso", "bloqueada"] } },
      { $or: [{ vencimiento: { $lte: hoy } }, { vencimiento: { $null: true } }, { aceptacion: "pendiente_aceptacion" }] },
    ];
    if (!ve) filtros.push({ confidencial: { $ne: true } });
    if (doctor) filtros.push(filtroTareaDeAlcance(doctor));
    const [tareas, entregas] = await Promise.all([
      strapi.db.query("api::tarea.tarea").findMany({
        where: { $and: filtros },
        orderBy: [{ vencimiento: "asc" }, { id: "asc" }],
        limit: 100,
        select: ["documentId", "titulo", "estado", "prioridad", "vencimiento", "aceptacion", "tipoTrabajo", "confidencial", "origen", "opKey", "createdAt", "fechaCompromiso", "proyecto"],
        populate: { caso: { select: ["documentId", "caseNumber", "fullName"], populate: { medical_service: { select: ["name"] } } } },
      }),
      strapi.db.query("api::entrega.entrega").findMany({
        where: { destinatario: { id: user.id }, fecha: { $gte: sumarDias(hoy, -6) }, ...SIN_AVISOS_MEDICO },
        orderBy: [{ createdAt: "desc" }],
        limit: 30,
        select: ["documentId", "tipo", "fecha", "titulo", "contenido", "respondidaEn", "createdAt"],
      }),
    ]);
    const dto = (t: any) => {
      const clave = claveCaptura(t.opKey);
      return {
        documentId: t.documentId,
        titulo: t.titulo,
        estado: t.estado,
        prioridad: t.prioridad,
        vencimiento: t.vencimiento,
        aceptacion: t.aceptacion,
        tipoTrabajo: t.tipoTrabajo,
        confidencial: Boolean(t.confidencial),
        origen: t.origen ?? null,
        // Escalamiento de vencidos: días de atraso siempre a la vista y, a los 7, su fecha de compromiso.
        diasAtraso: diasAtraso(t, hoy),
        fechaCompromiso: t.fechaCompromiso ?? null,
        pideCompromiso: pideCompromiso({ estado: t.estado, vencimiento: t.vencimiento ?? null, fechaCompromiso: t.fechaCompromiso ?? null, tipo: t.tipoTrabajo }, hoy),
        pideDecision: pideDecision({ estado: t.estado, vencimiento: t.vencimiento ?? null, tipo: t.tipoTrabajo }, hoy),
        proyecto: t.proyecto ?? null,
        ...(clave ? { captura: clave, accion: ACCION_DE_CAPTURA[clave] ?? null } : {}),
        // Nombre corto y procedimiento: para reconocer al paciente sin el folio.
        caso: t.caso ? { documentId: t.caso.documentId, caseNumber: t.caso.caseNumber, paciente: nombrePaciente(t.caso.fullName), servicio: t.caso.medical_service?.name ?? null } : null,
      };
    };
    const comoOp = (t: any) => ({ origen: t.origen ?? null, tipo: t.tipoTrabajo ?? "", prioridad: t.prioridad ?? "normal", titulo: t.titulo ?? "" });
    const ordenadas = [...tareas].sort((a: any, b: any) => (PESO_PRIORIDAD[a.prioridad] ?? 2) - (PESO_PRIORIDAD[b.prioridad] ?? 2));
    const porAceptar = ordenadas.filter((t: any) => t.aceptacion === "pendiente_aceptacion");
    const resto = ordenadas.filter((t: any) => t.aceptacion !== "pendiente_aceptacion");
    const escalados = resto.filter((t: any) => esEscalamiento(comoOp(t)));
    const confidenciales = resto.filter((t: any) => !escalados.includes(t) && t.confidencial);
    const bloqueadas = resto.filter((t: any) => !escalados.includes(t) && !confidenciales.includes(t) && t.estado === "bloqueada");
    const comunes = resto.filter((t: any) => !escalados.includes(t) && !confidenciales.includes(t) && !bloqueadas.includes(t));
    const ultimoBrief = entregas.find((e: any) => e.tipo === "brief") ?? null;
    const supervision = entregas.find((e: any) => e.tipo === "supervision" && e.fecha === hoy) ?? null;
    // Dirección general recibe el resumen del día en lugar del cierre (dic-2026): se muestra en el mismo lugar.
    const cierre = entregas.find((e: any) => e.tipo === "cierre" || e.tipo === "resumen_dia") ?? null;

    // Ritmo del día: en jornada, avance, 90 min sin avance y siguiente tarea.
    const enJornada = Boolean(m && m.horasJornada > 0 && dentroDeHorario(m, ahora));
    const sinAvanceMin = m ? minutosSinAvance(m, s, hoy, ahora) : null;
    const sig = m ? siguienteTarea(m, s, hoy) : null;
    const esControl = Boolean(m?.areas.includes("control"));
    const esDireccion = Boolean(m && ["direccion", "direccion_medica"].includes(m.nivel));
    const [equipo, funciones, rutina] = await Promise.all([
      esControl || esDireccion ? cargarEquipo(strapi) : [],
      esControl || esDireccion ? leerFunciones(strapi) : null,
      rutinaParaPanel(strapi, user.id, ahora),
    ]);
    const esperadas = funciones?.personas ?? [];
    const rosa = esControl || esDireccion ? listaRosa(equipo, s, hoy, ahora, esperadas) : [];
    const sinMov = esDireccion ? casosSinMovimiento(s, hoy) : [];
    const decisiones = esDireccion && m ? await decisionesDe(m, s, equipo, hoy, ahora, doctor) : null;
    // Proyectos abiertos (Regulatorio Farma RC): arriba del panel de supervisión y
    // de dirección, y de quien tenga requisitos asignados, hasta que se cierren.
    const proyectos = doctor
      ? []
      : proyectosAbiertos(s, hoy).filter((p) => esSupervision(m) || esDireccion || p.tareas.some((t) => t.responsableId === user.id));
    const puedeCapturar = puedeCapturarProyecto(m);

    ctx.body = {
      data: {
        fecha: hoy,
        // Para que lo guardado en el navegador (palomitas de "Tu día") sea de esta cuenta.
        yo: user.documentId ?? null,
        // Médico (usuario ligado a un doctor): la interfaz le muestra sus herramientas.
        especialista: Boolean(doctor),
        persona: m ? { nombre: m.nombre, horario: `${m.inicio}–${m.fin}`, areas: m.areas, nivel: m.nivel, veConfidencial: ve, enJornada } : null,
        // Función y rutina del documento de rutinas individuales: qué toca ahora y qué registrar.
        rutina,
        proyectos: proyectos.map((p) => proyectoDto(p, equipo, puedeCapturar)),
        escalados: escalados.map(dto),
        vencidas: comunes.filter((t: any) => t.vencimiento && t.vencimiento < hoy).map(dto),
        hoy: comunes.filter((t: any) => !t.vencimiento || t.vencimiento >= hoy).map(dto),
        bloqueadas: bloqueadas.map(dto),
        confidenciales: confidenciales.map(dto),
        porAceptar: porAceptar.map(dto),
        ultimoBrief,
        supervision: supervision ? { documentId: supervision.documentId, titulo: supervision.titulo, contenido: supervision.contenido } : null,
        cierre: cierre ? { documentId: cierre.documentId, titulo: cierre.titulo, fecha: cierre.fecha, contenido: cierre.contenido } : null,
        preguntasSinResponder: entregas.filter((e: any) => e.tipo === "pregunta" && !e.respondidaEn && e.fecha === hoy),
        entregas: entregas.map((e: any) => ({ documentId: e.documentId, tipo: e.tipo, fecha: e.fecha, titulo: e.titulo, respondida: Boolean(e.respondidaEn) })),
        avance: m && aplicaCaptura(m) ? (({ evidencia, ...a }) => a)(avanceDelDia(m, s, hoy)) : null,
        sinAvance:
          sinAvanceMin != null && sinAvanceMin >= AVISO_SIN_AVANCE_MIN
            ? { minutos: sinAvanceMin, siguiente: sig ? { documentId: sig.documentId, titulo: textoCorto(sig) } : null }
            : null,
        // "Nunca sin pendientes": lo que falta capturar, con su botón (también fuera de jornada, sin crear tareas).
        captura: m ? planCaptura(m, s).map((i) => ({ clave: i.clave, titulo: i.titulo, accion: i.accion })) : [],
        rosa: esControl ? rosa : null,
        direccion: esDireccion
          ? {
              cumplimiento: cumplimientoPorPersona(equipo, s, hoy, ahora).map(({ evidencia, ...c }) => ({ ...c, evidencia: evidencia.slice(0, 10) })),
              contactos: contactosDelDia(equipo, s, hoy),
              sinMovimiento: { total: sinMov.length, casos: sinMov.slice(0, 50) },
              faltaCaptura: rosa.filter((r) => r.clase === "falta_captura").map((r) => r.persona),
              // "¿Qué decido hoy?": quién espera algo de esta persona, ya ordenado (utils/decisiones.ts).
              decisiones,
            }
          : null,
      },
    };
  },

  /**
   * GET /operacion/avisos?desde=ISO — ligero, para el contador del menú y las
   * notificaciones del navegador (cada 2 min). Solo conteos y lo nuevo desde
   * `desde`, con folios. Fuera de jornada no hay "nuevos" (no se avisa).
   */
  async avisos(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    const m = await miembroPorId(strapi, user.id);
    const ve = Boolean(m?.veConfidencial);
    const doctor = await doctorDelUsuario(strapi, user.id);
    const desdeCrudo = typeof ctx.query.desde === "string" ? ctx.query.desde : "";
    const desde = !Number.isNaN(Date.parse(desdeCrudo)) ? new Date(desdeCrudo) : new Date(ahora.getTime() - 2 * 3600_000);
    const base: any[] = [{ responsable: { id: { $eq: user.id } } }, { estado: { $in: ["pendiente", "en_curso", "bloqueada"] } }];
    if (!ve) base.push({ confidencial: { $ne: true } });
    if (doctor) base.push(filtroTareaDeAlcance(doctor));
    const [pendientes, nuevas, preguntas, alertas] = await Promise.all([
      strapi.db.query("api::tarea.tarea").count({
        where: { $and: [...base, { $or: [{ vencimiento: { $lte: hoy } }, { vencimiento: { $null: true } }, { aceptacion: "pendiente_aceptacion" }] }] },
      }),
      strapi.db.query("api::tarea.tarea").findMany({
        where: { $and: [...base, { $or: [{ createdAt: { $gt: desde } }, { $and: [{ aceptacion: "pendiente_aceptacion" }, { updatedAt: { $gt: desde } }] }] }] },
        orderBy: [{ createdAt: "desc" }],
        limit: 20,
        select: ["documentId", "titulo", "prioridad", "tipoTrabajo", "origen", "confidencial", "createdAt"],
        populate: { caso: { select: ["documentId", "caseNumber", "fullName"] } },
      }),
      strapi.db.query("api::entrega.entrega").count({ where: { destinatario: { id: user.id }, tipo: "pregunta", fecha: hoy, respondidaEn: { $null: true } } }),
      strapi.db.query("api::entrega.entrega").findMany({
        where: { destinatario: { id: user.id }, tipo: "alerta", createdAt: { $gt: desde } },
        select: ["documentId", "titulo", "createdAt"],
        limit: 10,
      }),
    ]);
    const enJornada = Boolean(m && m.horasJornada > 0 && dentroDeHorario(m, ahora));
    const nuevos = enJornada
      ? [
          ...alertas.map((e: any) => ({ id: e.documentId, tipo: "alerta", titulo: e.titulo, folio: null, caso: null, urgente: true, en: e.createdAt })),
          ...nuevas.map((t: any) => {
            const op = { origen: t.origen ?? null, tipo: t.tipoTrabajo ?? "", prioridad: t.prioridad ?? "normal", titulo: t.titulo ?? "" };
            return {
              id: t.documentId,
              tipo: esEscalamiento(op) ? "escalamiento" : "tarea",
              titulo: t.confidencial ? "Tarea confidencial" : t.titulo,
              folio: t.caso?.caseNumber ?? null,
              paciente: t.confidencial ? null : nombrePaciente(t.caso?.fullName),
              caso: t.caso?.documentId ?? null,
              urgente: esUrgente(op),
              en: t.createdAt,
            };
          }),
        ]
      : [];
    ctx.body = { data: { ahora: ahora.toISOString(), enJornada, pendientes: pendientes + preguntas, preguntas, nuevos } };
  },

  async carga(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!m) return ctx.forbidden("Solo el equipo de operación.");
    const hoy = hoyLocal();
    const [equipo, s] = await Promise.all([cargarEquipo(strapi), cargarSnapshot(strapi, hoy)]);
    ctx.body = { data: { fecha: hoy, capacidad: capacidadEquipo(equipo, s, hoy), fuente: "Perfil de jornada y tareas abiertas vencidas o de hoy." } };
  },

  /** Estado de cada persona del equipo (estado-equipo.ts): dirección, dirección médica o supervisión. */
  async estadoEquipo(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!m || !(["direccion", "direccion_medica", "control"].includes(m.nivel))) return ctx.forbidden("Solo dirección o supervisión.");
    const hoy = hoyLocal();
    const [equipo, s] = await Promise.all([cargarEquipo(strapi), cargarSnapshot(strapi, hoy)]);
    const filas = await strapi.db.query("api::entrega.entrega").findMany({ where: { tipo: "grupo", fecha: hoy }, select: ["contenido"], populate: { destinatario: { select: ["id"] } } });
    const listas = new Map<number, any>(filas.filter((f: any) => f.destinatario?.id).map((f: any) => [f.destinatario.id, f.contenido?.lista ?? null]));
    ctx.body = { data: { fecha: hoy, equipo: estadoEquipo(s, equipo, hoy, listas), fuente: "Tareas, registros y respuestas del grupo de WhatsApp." } };
  },

  /**
   * Panorama de un vistazo (panorama.ts) con los puntos físicos (puntos.ts).
   * Dirección y dirección médica: todo. Supervisión: sin montos ni puntos (el
   * dinero de cada punto lo ven sus encargados con /operacion/puntos).
   */
  /** Cortes de caja del POS (cortes.ts): dirección y dirección médica todas; encargados de punto, las de su punto. Solo lectura. */
  async cortes(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    // Por el usuario, no por miembroPorId: dirección sin jornada capturada también entra.
    const m = await strapi.db.query("plugin::users-permissions.user").findOne({ where: { id: user.id, blocked: { $ne: true } }, select: ["id", "nivelEquipo"] });
    if (!m) return ctx.forbidden("Solo dirección, dirección médica y encargados de un punto ven los cortes de caja.");
    m.nivel = m.nivelEquipo ?? "operativo";
    // Dirección: todas. Encargado de un punto (responsables en ajuste-operacion.puntos): solo las farmacias de su punto.
    let solo: string[] | null = null;
    if (!["direccion", "direccion_medica"].includes(m.nivel)) {
      const suyos = leerPuntos((await leerAjustes(strapi)).puntos).filter((p) => p.responsables.includes(m.id));
      solo = [...new Set(suyos.flatMap((p) => p.farmacias))];
      if (!solo.length) return ctx.forbidden("Solo dirección, dirección médica y encargados de un punto con farmacia ven los cortes de caja.");
    }
    const dias = Number(ctx.query.dias ?? 1);
    const farmacia = typeof ctx.query.farmacia === "string" && ctx.query.farmacia.trim() ? ctx.query.farmacia.trim().slice(0, 60) : null;
    ctx.body = { data: await cargarCortes(strapi, hoyLocal(), Number.isFinite(dias) ? dias : 1, farmacia, solo) };
  },

  async panorama(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!m || !(["direccion", "direccion_medica", "control"].includes(m.nivel))) return ctx.forbidden("Solo dirección o supervisión.");
    const hoy = hoyLocal();
    const [equipo, snapshot, filas, ajustes] = await Promise.all([
      cargarEquipo(strapi),
      cargarSnapshot(strapi, hoy),
      strapi.db.query("api::entrega.entrega").findMany({ where: { tipo: "grupo", fecha: hoy }, select: ["contenido"], populate: { destinatario: { select: ["id"] } } }),
      leerAjustes(strapi),
    ]);
    const listas = new Map<number, any>(filas.filter((f: any) => f.destinatario?.id).map((f: any) => [f.destinatario.id, f.contenido?.lista ?? null]));
    const supervision = m.nivel === "control";
    const puntos = leerPuntos(ajustes.puntos);
    const [p0, datos, contradicciones] = await Promise.all([
      cargarPanorama(strapi, hoy, { snapshot, equipo, listas }),
      !supervision && puntos.length ? cargarDatosPuntos(strapi, hoy, snapshot) : null,
      // Lo que el sistema cree y ya no es cierto (contradicciones.ts): solo se señala.
      cargarContradicciones(strapi, snapshot.tareas, hoy, m.veConfidencial),
    ]);
    const p = { ...p0, contradicciones };
    if (supervision) {
      // Supervisión ve qué se hizo y lo de farmacia (días sin venta, cajas), no el dinero.
      const sinMonto = (x: { ventas: number }) => ({ ventas: x.ventas });
      ctx.body = {
        data: {
          ...p,
          ventas: { total: { hoy: sinMonto(p.ventas.total.hoy), ayer: sinMonto(p.ventas.total.ayer), semana: sinMonto(p.ventas.total.semana) }, consumo: p.ventas.consumo ? { hoy: sinMonto(p.ventas.consumo.hoy), ayer: sinMonto(p.ventas.consumo.ayer), semana: sinMonto(p.ventas.consumo.semana) } : null, farmacias: p.ventas.farmacias.map((f) => ({ farmacia: f.farmacia, soloProveeduria: f.soloProveeduria, hoy: sinMonto(f.hoy), semana: sinMonto(f.semana), diasSinVenta: f.diasSinVenta, rachaSinVenta: f.rachaSinVenta, cadencia: f.cadencia, ultimoPedido: f.ultimoPedido, diasDesdePedido: f.diasDesdePedido, pedidoAtrasado: f.pedidoAtrasado, cajaAbiertaHoy: f.cajaAbiertaHoy, cajasSinCorte: f.cajasSinCorte })), utilidad: null, liquidacion: null },
          personalCaja: p.personalCaja.map((x) => ({ persona: x.persona, farmacias: x.farmacias, hoy: sinMonto(x.hoy), semana: sinMonto(x.semana), ultimaVenta: x.ultimaVenta, abrioHoy: x.abrioHoy, cortes7: x.cortes7 })),
          puntos: null,
          // Estado y operaciones, sin montos (verdad operativa sin dinero).
          verdad: Object.fromEntries(
            Object.entries(p.verdad).map(([k, m]) => [k, { periodo: m.periodo, operaciones: m.operaciones, estado: m.estado, motivoEstado: m.motivoEstado, porFarmacia: m.porFarmacia.map((f) => ({ farmacia: f.farmacia, operaciones: f.operaciones, estado: f.estado, motivo: f.motivo })), fuente: m.fuente }]),
          ),
        },
      };
      return;
    }
    ctx.body = { data: { ...p, puntos: datos ? puntos.map((x) => resumenPunto(x, datos, hoy)) : [] } };
  },

  /**
   * GET /operacion/semana/pedir — qué pedirle a cada persona del equipo esta
   * semana (que-pedir.ts): lo chueco en lo suyo, con su dato y el texto listo
   * para WhatsApp. Dirección, dirección médica o supervisión; nada sale solo.
   */
  async quePedirSemana(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!m || !["direccion", "direccion_medica", "control"].includes(m.nivel)) return ctx.forbidden("Solo dirección o supervisión.");
    const hoy = hoyLocal();
    const [equipo, s, ajustes] = await Promise.all([cargarEquipo(strapi), cargarSnapshot(strapi, hoy), leerAjustes(strapi)]);
    const puntos = leerPuntos(ajustes.puntos);
    const datos = puntos.length ? await cargarDatosPuntos(strapi, hoy, s) : null;
    const paraPedir = datos
      ? puntos.map((p) => {
          const r = resumenPunto(p, datos, hoy);
          // Se espera pedido semanal si el punto tiene farmacia o ya dictó pedidos (puntos sin POS, como Wiebe).
          return { punto: p.nombre, responsables: p.responsables, resurtido: r.resurtido, consultas: { semana: r.consultas.semana }, esperaPedidos: r.resurtido != null };
        })
      : [];
    const personas = quePedir(s, equipo.filter((x) => x.documentId !== m.documentId), hoy, paraPedir);
    ctx.body = { data: { fecha: hoy, personas, fuente: "Tareas, casos, estudios, registros y puntos. «Sin registro» no quiere decir que no se hizo." } };
  },

  /**
   * GET /operacion/atrasadas — las vencidas explicadas (atrasadas.ts): cuántas son
   * avisos viejos del sistema que se depuran, cuántas avisos vigentes y, de
   * personas, cada una con lo que hace el asistente. Dirección, dirección médica
   * y supervisión ven las de todos; los demás, las suyas.
   */
  async atrasadas(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!m) return ctx.forbidden("Solo el equipo.");
    const hoy = hoyLocal();
    const [equipo, s] = await Promise.all([cargarEquipo(strapi), cargarSnapshot(strapi, hoy)]);
    const todas = ["direccion", "direccion_medica", "control"].includes(m.nivel);
    ctx.body = { data: analizarAtrasadas(s, equipo, hoy, m, todas) };
  },

  /**
   * POST /operacion/atrasadas/depurar — cancela ya los avisos del sistema que no
   * aplican (los mismos que la detección depura cada 2 h), con la razón.
   * Dirección, dirección médica o supervisión. Solo avisos del sistema: nunca
   * toca una tarea de una persona.
   */
  async depurarAtrasadas(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!m || !["direccion", "direccion_medica", "control"].includes(m.nivel)) return ctx.forbidden("Solo dirección o supervisión.");
    const hoy = hoyLocal();
    const s = await cargarSnapshot(strapi, hoy);
    const depuradas = await resolverSolas(strapi, s, hoy);
    ctx.body = { data: { depuradas } };
  },

  /** GET /operacion/puntos — dirección y dirección médica: todos; cada encargado: el suyo, con su dinero. */
  /**
   * GET /operacion/precios?buscar=&farmacia= — precio de un producto (o consulta)
   * en cada sucursal, como lo cobra el POS, con existencia. Cualquier persona del
   * equipo: son precios de lista que ya ve en el POS.
   */
  async citasApartadas(ctx) {
    // GET /operacion/citas/apartadas?doctor=<documentId>&desde=ISO&hasta=ISO — horas ya
    // apartadas del médico, para que el asistente no ofrezca ni agende encima.
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    if (!(await miembroPorId(strapi, user.id))) return ctx.forbidden("Solo el equipo.");
    const q = ctx.query ?? {};
    const doctor = typeof q.doctor === "string" ? q.doctor.trim() : "";
    const desde = new Date(String(q.desde ?? ""));
    const hasta = new Date(String(q.hasta ?? ""));
    if (!/^[A-Za-z0-9]{10,40}$/.test(doctor) || Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || hasta <= desde) {
      return ctx.badRequest("Indica el médico (documentId) y un rango válido.");
    }
    if (hasta.getTime() - desde.getTime() > MAX_DIAS_APARTADAS * 864e5) return ctx.badRequest(`El rango es de máximo ${MAX_DIAS_APARTADAS} días.`);
    ctx.body = { data: await citasApartadas(strapi, doctor, desde, hasta) };
  },

  async precios(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    if (!(await miembroPorId(strapi, user.id))) return ctx.forbidden("Solo el equipo.");
    const buscar = typeof ctx.query?.buscar === "string" ? ctx.query.buscar.trim() : "";
    if (buscar.length < 2) return ctx.badRequest("Dime qué producto o consulta buscar.");
    const farmacia = typeof ctx.query?.farmacia === "string" && ctx.query.farmacia.trim() ? ctx.query.farmacia.trim().slice(0, 60) : null;
    ctx.body = { data: await preciosPorSucursal(strapi, buscar, farmacia) };
  },

  async puntos(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    const todos = leerPuntos((await leerAjustes(strapi)).puntos);
    const visibles = m && (m.nivel === "direccion" || m.nivel === "direccion_medica") ? todos : puntosDe(todos, user.id);
    if (!visibles.length) return ctx.forbidden(todos.length ? "No tienes un punto asignado." : "Aún no hay puntos configurados.");
    const hoy = hoyLocal();
    const s = await cargarSnapshot(strapi, hoy);
    const datos = await cargarDatosPuntos(strapi, hoy, s);
    ctx.body = { data: { fecha: hoy, puntos: visibles.map((p) => resumenPunto(p, datos, hoy)), configuracion: visibles, fuente: "POS (ventas y cajas), consultas, casos y estudios. Semana = últimos 7 días contra los 7 anteriores." } };
  },

  /**
   * PUT /operacion/puntos — solo dirección. { data: { nombre, farmacias?, doctores?, responsables?, origen? } }
   * con NOMBRES (el asistente los pasa tal cual los dice dirección); { data: { borrar: clave } } lo quita.
   * Un nombre que no coincide con exactamente un registro no se adivina: no se guarda y se dice cuál.
   */
  async configurarPunto(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (m?.nivel !== "direccion") return ctx.forbidden("Solo dirección configura los puntos.");
    const d = ctx.request.body?.data ?? {};
    const ajustes = await leerAjustes(strapi);
    const lista = leerPuntos(ajustes.puntos);
    if (typeof d.borrar === "string") {
      const resto = lista.filter((p) => p.clave !== d.borrar);
      if (resto.length === lista.length) return ctx.notFound("Ese punto no existe.");
      await guardarAjustes(strapi, { puntos: resto });
      ctx.body = { data: { borrado: d.borrar, puntos: resto } };
      return;
    }
    const nombre = typeof d.nombre === "string" ? d.nombre.trim().slice(0, 80) : "";
    const clave = claveDe(nombre);
    if (!nombre || clave.length < 2) return ctx.badRequest("Falta el nombre del punto.");
    const arr = (x: unknown) => (Array.isArray(x) ? x.filter((v) => typeof v === "string" && v.trim()).map((v: string) => v.trim()).slice(0, 30) : null);
    const previo = lista.find((p) => p.clave === clave);
    const [farmacias, doctores, usuarios] = await Promise.all([
      strapi.db.query("api::pharmacy.pharmacy").findMany({ select: ["documentId", "nombre"], limit: 500 }),
      strapi.db.query("api::doctor.doctor").findMany({ select: ["documentId", "doctorName"], limit: 2000 }),
      strapi.db.query("plugin::users-permissions.user").findMany({ where: { blocked: { $ne: true }, role: { type: { $notIn: ["authenticated", "public"] } } }, select: CAMPOS_USUARIO, limit: 1000 }),
    ]);
    const f = arr(d.farmacias) ? resolverNombres(arr(d.farmacias)!, farmacias, (x: any) => x.nombre ?? "") : null;
    const dr = arr(d.doctores) ? resolverNombres(arr(d.doctores)!, doctores, (x: any) => x.doctorName ?? "") : null;
    const r = arr(d.responsables) ? resolverNombres(arr(d.responsables)!, usuarios, (x: any) => nombreDeUsuario(x)) : null;
    const noEncontrados = [...(f?.noEncontrados ?? []).map((x) => `farmacia ${x}`), ...(dr?.noEncontrados ?? []).map((x) => `doctor ${x}`), ...(r?.noEncontrados ?? []).map((x) => `responsable ${x}`)];
    if (noEncontrados.length) return ctx.badRequest(`No se guardó: no identifiqué ${noEncontrados.join("; ")}. Dime el nombre como está en el sistema.`);
    const punto: Punto = {
      clave,
      nombre,
      farmacias: f ? f.ok.map((x: any) => x.documentId) : previo?.farmacias ?? [],
      doctores: dr ? dr.ok.map((x: any) => x.documentId) : previo?.doctores ?? [],
      responsables: r ? r.ok.map((x: any) => x.id) : previo?.responsables ?? [],
      origen: arr(d.origen) ? arr(d.origen)!.map((x) => x.toLowerCase()).slice(0, 10) : previo?.origen ?? [],
    };
    const nueva = [...lista.filter((p) => p.clave !== clave), punto];
    await guardarAjustes(strapi, { puntos: nueva });
    ctx.body = {
      data: {
        punto: nombre,
        farmacias: f ? f.ok.map((x: any) => x.nombre) : null,
        doctores: dr ? dr.ok.map((x: any) => x.doctorName) : null,
        responsables: r ? r.ok.map((x: any) => nombreDeUsuario(x)) : null,
        origen: punto.origen,
        nuevo: !previo,
      },
    };
  },

  async alerta(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const data = ctx.request.body?.data ?? {};
    const fuente = typeof data.fuente === "string" ? data.fuente.slice(0, 60) : "asistente";
    let casoDocumentId: string | null = null;
    if (data.caso != null) {
      const doctor = await doctorDelUsuario(strapi, user.id);
      const caso = await casoVisible(strapi, data.caso, doctor);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      casoDocumentId = caso.documentId;
    }
    const marca = typeof data.opKey === "string" && FORMATO_OPKEY.test(data.opKey) ? data.opKey : undefined;
    const r = await alertarUrgencia(strapi, { casoDocumentId, fuente, marca });
    ctx.body = { data: { folio: r.folio, notificados: r.notificados, tarea: r.tarea?.documentId ?? null } };
  },

  async escalar(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const data = ctx.request.body?.data ?? {};
    if (!ESCALAMIENTOS.includes(data.tipo)) return ctx.badRequest(`tipo inválido (${ESCALAMIENTOS.join(", ")}).`);
    const motivo = typeof data.motivo === "string" ? data.motivo.trim() : "";
    if (!motivo) return ctx.badRequest("motivo es obligatorio.");
    if (typeof data.opKey !== "string" || !FORMATO_OPKEY.test(data.opKey)) return ctx.badRequest("opKey inválido.");
    const doctor = await doctorDelUsuario(strapi, user.id);
    if (data.caso != null && !(await casoVisible(strapi, data.caso, doctor))) return ctx.notFound("Caso no encontrado.");
    if (data.tarea != null) {
      const m = await miembroPorId(strapi, user.id);
      const t = await strapi.db.query("api::tarea.tarea").findOne({ where: { documentId: data.tarea }, select: ["confidencial"] });
      if (!t || (t.confidencial && !m?.veConfidencial)) return ctx.notFound("Tarea no encontrada.");
    }
    const r: any = await escalar(strapi, {
      tipo: data.tipo,
      tareaDocumentId: data.tarea ?? null,
      casoDocumentId: data.caso ?? null,
      motivo,
      autorId: user.id,
      opKey: data.opKey,
    });
    if (r.error) return ctx.notFound("Tarea no encontrada.");
    if (r.contacto) {
      ctx.body = { data: { tipo: "contacto", tarea: r.contacto.tarea.documentId, folio: r.contacto.folio, destino: r.contacto.destino } };
      return;
    }
    ctx.body = { data: r.urgencia ? { tipo: "urgencia", folio: r.urgencia.folio, notificados: r.urgencia.notificados } : { tipo: data.tipo, tarea: r.tarea.documentId, destino: r.destino } };
  },

  async proyectos(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    if (await doctorDelUsuario(strapi, user.id)) return ctx.forbidden("Solo el equipo de operación.");
    const hoy = hoyLocal();
    const [m, s, equipo] = await Promise.all([miembroPorId(strapi, user.id), cargarSnapshot(strapi, hoy), cargarEquipo(strapi)]);
    const todos = (s.proyectos ?? []).map((p) => estadoProyecto(p, s.tareas, hoy));
    ctx.body = { data: todos.map((p) => proyectoDto(p, equipo, puedeCapturarProyecto(m))) };
  },

  /** PUT /operacion/proyectos/:clave — { data: { estado: "cerrado" | "abierto" } }. Cerrar exige requisitos y ninguno abierto. */
  async estadoProyecto(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const m = await miembroPorId(strapi, user.id);
    if (!puedeCapturarProyecto(m)) return ctx.forbidden("Solo supervisión o dirección abren o cierran un proyecto.");
    const estado = ctx.request.body?.data?.estado;
    if (!["abierto", "cerrado"].includes(estado)) return ctx.badRequest("estado debe ser abierto o cerrado.");
    const ajustes = await leerAjustes(strapi);
    const lista = combinarProyectos(ajustes.proyectos);
    const p = lista.find((x) => x.clave === ctx.params.clave);
    if (!p) return ctx.notFound("Proyecto no encontrado.");
    const hoy = hoyLocal();
    if (estado === "cerrado" && p.estado !== "cerrado") {
      const s = await cargarSnapshot(strapi, hoy);
      const e = estadoProyecto(p, s.tareas, hoy);
      if (!e.cerrable) {
        ctx.status = 409;
        ctx.body = { error: { status: 409, code: "CONFLICT", message: e.total ? `Quedan ${e.abiertas} requisitos abiertos.` : "El proyecto no tiene requisitos capturados." } };
        return;
      }
    }
    p.estado = estado;
    p.cerradoEn = estado === "cerrado" ? new Date().toISOString() : null;
    await guardarAjustes(strapi, { proyectos: lista.map(({ clave, estado: e, cerradoEn }) => ({ clave, estado: e, cerradoEn: cerradoEn ?? null })) });
    strapi.log.info(`[operacion] proyecto ${p.clave} ${estado} por el usuario ${user.id}`);
    ctx.body = { data: { clave: p.clave, estado: p.estado, cerradoEn: p.cerradoEn } };
  },

  async cirugias(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const hoy = hoyLocal();
    const desde = ctx.query.desde ?? sumarDias(hoy, -30);
    const hasta = ctx.query.hasta ?? hoy;
    if (!esFechaValida(desde) || !esFechaValida(hasta) || desde > hasta) return ctx.badRequest("desde/hasta deben ser YYYY-MM-DD y desde <= hasta.");
    if (desde < sumarDias(hasta, -MAX_DIAS)) return ctx.badRequest(`Rango máximo: ${MAX_DIAS} días.`);
    const doctor = await doctorDelUsuario(strapi, user.id);
    ctx.body = { data: await contarCirugias(strapi, desde, hasta, doctor ? filtroCasoDeDoctor(doctor) : null) };
  },
};
