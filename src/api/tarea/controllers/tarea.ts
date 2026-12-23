/**
 * tarea controller
 *
 * Listar, crear, actualizar y aceptar tareas. Reglas (encargo LOS 6, 9, 18):
 * - Estados: pendiente, en_curso, bloqueada (con motivo), hecha (= completado,
 *   con evidencia opcional), cancelada (con motivo obligatorio).
 * - Traspaso: si cambia el responsable, la tarea queda `pendiente_aceptacion`
 *   hasta que la nueva persona la acepte (PUT /tareas/:id/aceptar).
 * - Confidenciales (facturación, pagos, depósitos, conciliación, honorarios,
 *   nómina, contratos): solo existen para quien tiene `veConfidencial` en su
 *   perfil. Para los demás no aparecen ni se pueden leer, editar ni crear.
 * - El especialista solo opera las de sus casos (mismo criterio que `case`).
 * - El autor es siempre el usuario del JWT. `opKey` hace idempotente el alta.
 * - Con `origen: "agente"` se respeta la capacidad de la jornada: si el
 *   responsable no tiene tiempo, la tarea queda sin responsable y con
 *   `responsableSugerido` (sobrecarga para control).
 * - Supervisión (nivel control, Rosa) no recibe tareas operativas: ni al
 *   crearlas ni por traspaso; solo control y regulatorio (equipo.ts).
 * - Requisitos de un proyecto (`proyecto`, p. ej. Regulatorio Farma RC): los
 *   capturan supervisión o dirección, siempre con fecha, y se cierran solo
 *   con evidencia (operacion/utils/proyectos.ts).
 * - Vencidas: la persona responsable fija su fecha de compromiso
 *   (PUT /tareas/:id/compromiso); reprogramar o traspasar reinicia los avisos
 *   (operacion/utils/vencidos.ts).
 */

import { asignarSiguiente } from "../../operacion/utils/captura";
import { datoDePacienteSinFechas, nombresPacientes, norm } from "../../operacion/utils/planeador";
import { contextoVigente, objetivosDe } from "../../contexto-empresa/utils/contexto";
import { createHash } from "node:crypto";
import { factories } from "@strapi/strapi";
import {
  CAMPOS_USUARIO,
  FORMATO_OPKEY,
  casoVisible,
  doctorDelUsuario,
  esFechaValida,
  filtroCasoDeDoctor,
  filtroTareaDeAlcance,
  miembro,
  miembrosDelEquipo,
  paginacion,
} from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { leerAjustes } from "../../operacion/utils/ajustes";
import { combinarProyectos, puedeCapturarProyecto, responsableDelProyecto } from "../../operacion/utils/proyectos";
import { diasAtraso, pideCompromiso } from "../../operacion/utils/vencidos";
import { nombrePaciente } from "../../operacion/utils/pacientes";
import { responsableDeCitas } from "../../operacion/utils/citas";
import { cargarEquipo, cargarTareasAbiertas, elegirResponsable, esOperativo, miembroPorId, puedeRecibir } from "../../operacion/utils/equipo";
import { AREA_POR_TIPO, MINUTOS_POR_TIPO, TIPOS_SIN_CASO, TIPOS_TRABAJO, esConfidencial, type TipoTrabajo } from "../../operacion/utils/tipos";

const UID = "api::tarea.tarea";
const ESTADOS = ["pendiente", "en_curso", "bloqueada", "hecha", "cancelada"] as const;
const ABIERTOS = ["pendiente", "en_curso", "bloqueada"];
const PRIORIDADES = ["normal", "alta", "urgente"];
// "compromiso": lo que el equipo acordó («quedamos en…» o un chat pegado en /asistente), aprobado con el botón.
const ORIGENES = ["manual", "agente", "deteccion", "seguimiento_paciente", "estudio", "whatsapp", "escalamiento", "medico", "compromiso"];
const MAX_TITULO = 200;
/** Hasta cuántos días adelante se acepta una fecha de compromiso. */
const MAX_DIAS_COMPROMISO = 30;
const NO_RECIBE = "Supervisión no recibe tareas operativas: solo de control o regulatorio. Asígnala a alguien del área.";

const POPULATE = {
  caso: { select: ["documentId", "caseNumber"] },
  responsable: { select: CAMPOS_USUARIO },
  responsableAnterior: { select: CAMPOS_USUARIO },
  responsableSugerido: { select: CAMPOS_USUARIO },
  autor: { select: CAMPOS_USUARIO },
};


/**
 * Clave para reconocer al mismo paciente en casos distintos (duplicados): los
 * últimos 10 dígitos del teléfono o, sin teléfono, el nombre normalizado. Va
 * cifrada (hash) para no mandar el teléfono ni el nombre completo al navegador.
 */
function clavePaciente(telefono: unknown, nombre: unknown) {
  const digitos = String(telefono ?? "").replace(/\D/g, "").slice(-10);
  const limpio = String(nombre ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  const base = digitos.length === 10 ? `t:${digitos}` : limpio.split(" ").length >= 2 ? `n:${limpio}` : null;
  return base ? createHash("sha256").update(base).digest("hex").slice(0, 16) : null;
}

/** Datos de los casos para la bandeja, en 2 consultas (casos y su último movimiento). */
async function detallesDeCasos(ids: string[]) {
  const mapa = new Map<string, any>();
  const unicos = [...new Set(ids)];
  if (!unicos.length) return mapa;
  const casos = await strapi.db.query("api::case.case").findMany({
    where: { documentId: { $in: unicos } },
    select: ["documentId", "caseNumber", "fullName", "phone", "estado", "nextAction", "nextActionDue", "quoteAmount", "quotePresented", "surgeryDate"],
    populate: {
      medical_service: { select: ["name"] },
      hospital: { select: ["hospitalName"] },
      selected_doctor: { select: ["doctorName"] },
      nextActionOwner: { select: CAMPOS_USUARIO },
    },
  });
  const actividades = await strapi.db.query("api::actividad.actividad").findMany({
    where: { caso: { documentId: { $in: unicos } }, tipo: { $in: ["nota", "captura", "cambio_etapa", "resumen"] } },
    select: ["texto", "tipo", "fecha", "datos"],
    populate: { caso: { select: ["documentId"] } },
    orderBy: [{ fecha: "desc" }],
    limit: unicos.length * 5,
  });
  const ultimo = new Map<string, any>();
  for (const a of actividades) {
    const id = a.caso?.documentId;
    // Un registro confidencial no se muestra (C2).
    if (!id || ultimo.has(id) || (a.datos as any)?.confidencial === true) continue;
    ultimo.set(id, { texto: String(a.texto ?? "").replace(/\s+/g, " ").slice(0, 140), fecha: a.fecha });
  }
  for (const c of casos) {
    mapa.set(c.documentId, {
      paciente: nombrePaciente(c.fullName),
      pacienteClave: clavePaciente(c.phone, c.fullName),
      servicio: c.medical_service?.name ?? null,
      hospital: c.hospital?.hospitalName ?? null,
      doctor: c.selected_doctor?.doctorName ?? null,
      estado: c.estado ?? null,
      siguientePaso: c.nextAction ?? null,
      fechaSiguiente: c.nextActionDue ?? null,
      responsableCaso: miembro(c.nextActionOwner),
      cotizacion: c.quoteAmount != null ? { monto: Number(c.quoteAmount), presentada: Boolean(c.quotePresented) } : null,
      cirugia: c.surgeryDate ?? null,
      ultimoMovimiento: ultimo.get(c.documentId) ?? null,
    });
  }
  return mapa;
}

export function dtoTarea(fila) {
  if (!fila) return null;
  return {
    documentId: fila.documentId,
    titulo: fila.titulo,
    estado: fila.estado,
    tipoTrabajo: fila.tipoTrabajo ?? "seguimiento",
    confidencial: Boolean(fila.confidencial),
    prioridad: fila.prioridad ?? "normal",
    origen: fila.origen ?? "manual",
    minutosEstimados: fila.minutosEstimados ?? 30,
    vencimiento: fila.vencimiento ?? null,
    aceptacion: fila.aceptacion ?? "aceptada",
    motivo: fila.motivo ?? null,
    evidencia: fila.evidencia ?? null,
    completadaEn: fila.completadaEn ?? null,
    bloqueadaDesde: fila.bloqueadaDesde ?? null,
    opKey: fila.opKey,
    proyecto: fila.proyecto ?? null,
    // Del planeador: a qué objetivo del contexto aporta y cuándo cuenta como terminada.
    objetivo: fila.objetivo ?? null,
    criterio: fila.criterio ?? null,
    fechaCompromiso: fila.fechaCompromiso ?? null,
    diasAtraso: diasAtraso({ estado: fila.estado, vencimiento: fila.vencimiento ?? null }, hoyLocal()),
    pideCompromiso: pideCompromiso({ estado: fila.estado, vencimiento: fila.vencimiento ?? null, fechaCompromiso: fila.fechaCompromiso ?? null, tipo: fila.tipoTrabajo }, hoyLocal()),
    caso: fila.caso ? { documentId: fila.caso.documentId, caseNumber: fila.caso.caseNumber } : null,
    responsable: miembro(fila.responsable),
    responsableAnterior: miembro(fila.responsableAnterior),
    responsableSugerido: miembro(fila.responsableSugerido),
    autor: miembro(fila.autor),
    createdAt: fila.createdAt,
    updatedAt: fila.updatedAt,
  };
}

function conflicto(ctx, message: string) {
  ctx.status = 409;
  ctx.body = { error: { status: 409, code: "CONFLICT", message } };
}

export default factories.createCoreController(UID, ({ strapi }) => {
  /** Quién pregunta: doctor (especialista) y si ve lo confidencial. */
  async function alcance(user) {
    const [doctor, perfil] = await Promise.all([doctorDelUsuario(strapi, user.id), miembroPorId(strapi, user.id)]);
    return { doctor, veConfidencial: Boolean(perfil?.veConfidencial) };
  }

  function filtrosDeAlcance(a: { doctor; veConfidencial: boolean }) {
    const f: any[] = [];
    if (a.doctor) f.push(filtroTareaDeAlcance(a.doctor));
    if (!a.veConfidencial) f.push({ confidencial: { $ne: true } });
    return f;
  }

  /** documentId de un miembro del equipo, null para "sin responsable", o error. */
  async function resolverResponsable(valor: unknown, userDocumentId: string) {
    if (valor === undefined) return { omitido: true as const };
    if (valor === null || valor === "") return { id: null };
    if (valor === "yo") valor = userDocumentId;
    const equipo = await miembrosDelEquipo(strapi);
    if (typeof valor !== "string" || !equipo.some((m) => m.documentId === valor)) {
      return { error: "El responsable no es parte del equipo." };
    }
    const usuario = await strapi.db.query("plugin::users-permissions.user").findOne({
      where: { documentId: valor },
      select: ["id", "veConfidencial", "nivelEquipo"],
    });
    return { id: usuario.id as number, veConfidencial: Boolean(usuario.veConfidencial), nivel: (usuario.nivelEquipo as string) ?? "operativo" };
  }

  async function tareaVisible(documentId: unknown, a) {
    if (typeof documentId !== "string") return null;
    return strapi.db.query(UID).findOne({
      where: { $and: [{ documentId: { $eq: documentId } }, ...filtrosDeAlcance(a)] },
      populate: POPULATE,
    });
  }

  return {
    // GET /tareas?estado=&responsable=yo|ninguno|<documentId>&caso=&vencidas=true&hoy=true&aceptacion=&page=&pageSize=
    /**
     * POST /tareas/reparto — { data: { tareas: [documentId] } }. Solo sugiere,
     * no escribe: a quién pasar cada pendiente, con reglas fijas (sin IA):
     * 1) quien ya lleva el caso; 2) si no, quien tiene el área del trabajo y más
     * espacio en su jornada hoy ("Asignar responsable…" cuenta como seguimiento).
     * Cada sugerencia suma a la carga de esa persona, para repartir y no apilar.
     */
    async reparto(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const ids = ctx.request.body?.data?.tareas;
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || !ids.every((x) => typeof x === "string")) {
        return ctx.badRequest("tareas: lista de 1 a 100 documentId.");
      }
      const a = await alcance(user);
      const filas = await strapi.db.query(UID).findMany({
        where: { $and: [...filtrosDeAlcance(a), { documentId: { $in: ids } }, { estado: { $in: ABIERTOS } }] },
        select: ["documentId", "titulo", "tipoTrabajo", "minutosEstimados", "confidencial"],
        populate: { responsable: { select: ["id"] }, caso: { select: ["documentId"], populate: { nextActionOwner: { select: ["id"] } } } },
      });
      const [equipo, carga, citas] = await Promise.all([cargarEquipo(strapi), cargarTareasAbiertas(strapi), responsableDeCitas(strapi)]);
      const hoy = hoyLocal();
      const data = filas.map((f: any) => {
        const asignarCaso = /^Asignar responsable/i.test(f.titulo ?? "");
        const tipo = (asignarCaso ? "seguimiento" : f.tipoTrabajo) as TipoTrabajo;
        const minutos = f.minutosEstimados ?? MINUTOS_POR_TIPO[tipo] ?? 30;
        const duenoCaso = asignarCaso ? undefined : equipo.find((m) => m.id === f.caso?.nextActionOwner?.id);
        let elegido = null;
        let motivo = "Nadie del área tiene su jornada capturada.";
        const deCitas = tipo === "cita_especialidad" ? citas : null;
        if (deCitas) {
          elegido = equipo.find((m) => m.id === deCitas.id) ?? { id: deCitas.id, documentId: deCitas.documentId, nombre: deCitas.nombre, veConfidencial: false };
          motivo = "coordina las citas de especialidad";
        } else if (duenoCaso && esOperativo(duenoCaso) && puedeRecibir(duenoCaso, tipo)) {
          elegido = duenoCaso;
          motivo = "ya lleva el caso";
        } else {
          const e = elegirResponsable(equipo, carga, tipo, minutos, { hoy });
          elegido = e.responsable ?? e.sugerido ?? null;
          if (elegido) motivo = e.responsable ? `${AREA_POR_TIPO[tipo]}, con espacio hoy` : `${AREA_POR_TIPO[tipo]}; todos llenos, es quien tiene más espacio`;
        }
        if (elegido && f.confidencial && !elegido.veConfidencial) {
          elegido = null;
          motivo = "Nadie con acceso a lo confidencial en esa área.";
        }
        const mismo = Boolean(elegido && elegido.id === f.responsable?.id);
        if (elegido && !mismo) carga.push({ responsableId: elegido.id, minutos, vencimiento: hoy, estado: "pendiente" });
        return {
          tarea: f.documentId,
          persona: elegido ? { documentId: elegido.documentId, nombre: elegido.nombre } : null,
          motivo: mismo ? "ya la tiene" : motivo,
        };
      });
      ctx.body = { data };
    },

    async find(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const a = await alcance(user);
      const { page, pageSize, offset } = paginacion(ctx.query);
      const q = ctx.query;
      const hoy = hoyLocal();

      const filtros: any[] = filtrosDeAlcance(a);
      if (typeof q.caso === "string") filtros.push({ caso: { documentId: { $eq: q.caso } } });
      if (typeof q.estado === "string") {
        const estados = q.estado === "abiertas" ? ABIERTOS : q.estado.split(",");
        if (!estados.every((e) => (ESTADOS as readonly string[]).includes(e))) return ctx.badRequest("estado inválido.");
        filtros.push({ estado: { $in: estados } });
      }
      if (q.responsable === "yo") filtros.push({ responsable: { id: { $eq: user.id } } });
      else if (q.responsable === "ninguno") filtros.push({ responsable: { id: { $null: true } } });
      else if (typeof q.responsable === "string") filtros.push({ responsable: { documentId: { $eq: q.responsable } } });
      if (q.vencidas === "true") filtros.push({ vencimiento: { $lt: hoy } });
      if (q.hoy === "true") filtros.push({ vencimiento: { $lte: hoy } });
      if (q.aceptacion === "pendiente_aceptacion") filtros.push({ aceptacion: { $eq: "pendiente_aceptacion" } });
      if (typeof q.tipo === "string") filtros.push({ tipoTrabajo: { $in: q.tipo.split(",") } });
      // "Resuelto hoy" de la bandeja: lo cerrado desde la medianoche de Juárez
      // (MST, -07:00; en horario de verano queda 1 h corrido, suficiente para la vista).
      if (q.completadasHoy === "true") filtros.push({ completadaEn: { $gte: new Date(`${hoy}T00:00:00-07:00`).toISOString() } });
      const where = { $and: filtros };

      const [filas, total] = await Promise.all([
        strapi.db.query(UID).findMany({
          where,
          orderBy: [{ vencimiento: "asc" }, { id: "asc" }],
          offset,
          limit: pageSize,
          populate: POPULATE,
        }),
        strapi.db.query(UID).count({ where }),
      ]);
      // ?detalle=caso: lo necesario para reconocer el caso sin memorizar el folio
      // (bandeja del asistente). Nombre corto del paciente, procedimiento,
      // hospital, médico, responsable del caso, cotización y el último
      // movimiento real de la bitácora. El alcance ya lo filtró `filtrosDeAlcance`.
      const detalles = q.detalle === "caso" ? await detallesDeCasos(filas.map((f: any) => f.caso?.documentId).filter(Boolean)) : null;
      ctx.body = {
        data: filas.map((f: any) => ({ ...dtoTarea(f), ...(detalles ? { detalleCaso: f.caso?.documentId ? detalles.get(f.caso.documentId) ?? null : null } : {}) })),
        meta: { pagination: { page, pageSize, total, pageCount: Math.ceil(total / pageSize) } },
      };
    },

    // POST /tareas — { data: { caso?, titulo, responsable?, vencimiento?, opKey, tipoTrabajo?, prioridad?, minutosEstimados?, origen? } }
    async create(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const a = await alcance(user);
      const data = ctx.request.body?.data ?? {};

      const titulo = typeof data.titulo === "string" ? data.titulo.trim() : "";
      if (titulo.length === 0 || titulo.length > MAX_TITULO) {
        return ctx.badRequest(`titulo es obligatorio y de máximo ${MAX_TITULO} caracteres.`);
      }
      if (data.vencimiento != null && !esFechaValida(data.vencimiento)) {
        return ctx.badRequest("vencimiento debe ser YYYY-MM-DD.");
      }
      if (typeof data.opKey !== "string" || !FORMATO_OPKEY.test(data.opKey)) {
        return ctx.badRequest("opKey inválido (8 a 200 caracteres: letras, números, : _ . -).");
      }
      // Requisito de un proyecto: lo capturan supervisión o dirección, siempre con
      // fecha, del tipo del proyecto y (salvo otro responsable) a quien lo lleva.
      let proyecto: ReturnType<typeof combinarProyectos>[number] | null = null;
      if (data.proyecto != null) {
        proyecto = combinarProyectos((await leerAjustes(strapi)).proyectos).find((p) => p.clave === data.proyecto) ?? null;
        if (!proyecto) return ctx.badRequest("proyecto inválido.");
        if (proyecto.estado !== "abierto") return conflicto(ctx, "El proyecto ya está cerrado.");
        if (!puedeCapturarProyecto(await miembroPorId(strapi, user.id))) return ctx.forbidden("Los requisitos del proyecto los capturan supervisión o dirección.");
        if (!data.vencimiento) return ctx.badRequest("Cada requisito del proyecto lleva fecha (vencimiento).");
        if (data.tipoTrabajo != null && data.tipoTrabajo !== proyecto.tipo) return ctx.badRequest(`Las tareas del proyecto son de tipo ${proyecto.tipo}.`);
      }
      const tipo = proyecto?.tipo ?? data.tipoTrabajo ?? "seguimiento";
      if (!(TIPOS_TRABAJO as readonly string[]).includes(tipo)) return ctx.badRequest("tipoTrabajo inválido.");
      const confidencial = esConfidencial(tipo);
      const prioridad = data.prioridad ?? "normal";
      if (!PRIORIDADES.includes(prioridad)) return ctx.badRequest("prioridad inválida.");
      const origen = data.origen ?? "manual";
      if (!ORIGENES.includes(origen)) return ctx.badRequest("origen inválido.");
      // Quien no ve lo confidencial no crea trabajo confidencial a mano. La
      // excepción es la importación de un chat (origen whatsapp): el pago que
      // detecta se vuelve una tarea para administración, a ciegas para quien
      // la generó (no la vuelve a ver ni puede asignarla).
      const aCiegas = confidencial && !a.veConfidencial;
      if (aCiegas && origen !== "whatsapp") {
        return ctx.forbidden("Solo quien tiene acceso a lo confidencial puede crear este tipo de tarea.");
      }
      if (aCiegas && data.responsable != null) return ctx.badRequest("Esta tarea la asigna el sistema.");
      // Compromiso del equipo: sin caso, con fecha y sin datos de pacientes (el
      // texto viene de una conversación o de un chat pegado: nunca se guarda
      // nada que identifique a un paciente).
      let objetivo: string | null = null;
      if (origen === "compromiso") {
        if (data.caso != null) return ctx.badRequest("Un compromiso del equipo no va ligado a un caso.");
        if (!data.vencimiento) return ctx.badRequest("Un compromiso lleva fecha (vencimiento).");
        const dato = datoDePacienteSinFechas(titulo, await nombresPacientes(strapi));
        if (dato) return ctx.badRequest(`No se guarda: ${dato} Escríbelo sin datos del paciente.`);
        // El objetivo solo se guarda si es uno del contexto de empresa vigente (copiado tal cual).
        if (typeof data.objetivo === "string" && data.objetivo.trim()) {
          const ctxEmpresa = await contextoVigente(strapi);
          const o = ctxEmpresa ? objetivosDe(ctxEmpresa.secciones).find((x) => norm(x.texto) === norm(data.objetivo)) : null;
          objetivo = o?.texto ?? null;
        }
      }
      const minutos = Number.isInteger(data.minutosEstimados) ? data.minutosEstimados : (MINUTOS_POR_TIPO[tipo] ?? 30);
      if (minutos < 1 || minutos > 480) return ctx.badRequest("minutosEstimados debe estar entre 1 y 480.");

      let caso = null;
      if (data.caso != null) {
        caso = await casoVisible(strapi, data.caso, a.doctor);
        if (!caso) return ctx.notFound("Caso no encontrado.");
      } else if (!(TIPOS_SIN_CASO as readonly string[]).includes(tipo)) {
        return ctx.badRequest("Este tipo de tarea necesita un caso.");
      }

      const responsable = await resolverResponsable(data.responsable, user.documentId);
      if ("error" in responsable) return ctx.badRequest(responsable.error);
      if ("nivel" in responsable && responsable.id && !puedeRecibir({ nivel: responsable.nivel! }, tipo)) return ctx.badRequest(NO_RECIBE);
      let responsableId = "id" in responsable ? responsable.id : null;
      if (proyecto && responsableId == null) responsableId = responsableDelProyecto(await cargarEquipo(strapi), proyecto)?.id ?? null;
      // Citas de especialidad sin responsable explícito: a su dueño configurado
      // (Configuración › Citas de especialidad), sin pasar por el reparto por carga.
      let deCitas = false;
      if (tipo === "cita_especialidad" && responsableId == null) {
        const r = await responsableDeCitas(strapi);
        if (r) {
          responsableId = r.id;
          deCitas = true;
        }
      }
      if (confidencial && responsableId && !("veConfidencial" in responsable && responsable.veConfidencial)) {
        return ctx.badRequest("Una tarea confidencial solo se asigna a quien ve lo confidencial.");
      }

      // Capacidad: el agente no asigna más de lo que cabe en la jornada.
      let sugeridoId: number | null = null;
      // Un compromiso es de quien quedó en hacerlo: no se reparte por carga.
      const acordado = origen === "compromiso" && responsableId != null;
      if (origen !== "manual" && !deCitas && !proyecto && !acordado) {
        const [equipo, tareas] = await Promise.all([cargarEquipo(strapi), cargarTareasAbiertas(strapi)]);
        const e = elegirResponsable(equipo, tareas, tipo, minutos, { preferidoId: responsableId });
        if (e.responsable) responsableId = e.responsable.id;
        else {
          sugeridoId = responsableId ?? e.sugerido?.id ?? null;
          responsableId = null;
        }
        if (confidencial && responsableId && !equipo.find((m) => m.id === responsableId)?.veConfidencial) {
          sugeridoId = responsableId;
          responsableId = null;
        }
      }
      const vencimiento = data.vencimiento ?? null;

      const mismaTarea = (fila) =>
        (fila.caso?.documentId ?? null) === (caso?.documentId ?? null) &&
        fila.titulo === titulo &&
        (fila.vencimiento ?? null) === vencimiento &&
        fila.autor?.id === user.id;

      const previa = await strapi.db.query(UID).findOne({ where: { opKey: data.opKey }, populate: POPULATE });
      if (previa) {
        if (!mismaTarea(previa)) return conflicto(ctx, "La clave de operación ya se usó con otra tarea.");
        ctx.body = { data: aCiegas ? { documentId: previa.documentId, confidencial: true } : dtoTarea(previa), meta: { duplicado: true } };
        return;
      }
      // La misma tarea ya abierta (mismo caso y mismo título, sin importar
      // mayúsculas) no se duplica aunque se pida otro día o con otra clave:
      // se devuelve la que ya existe.
      const igual = await strapi.db.query(UID).findOne({
        where: { titulo: { $eqi: titulo }, estado: { $in: ABIERTOS }, caso: caso ? { id: caso.id } : { id: { $null: true } } },
        populate: POPULATE,
      });
      if (igual) {
        ctx.body = { data: aCiegas ? { documentId: igual.documentId, confidencial: true } : dtoTarea(igual), meta: { duplicado: true, yaAbierta: true } };
        return;
      }

      try {
        const creada = await strapi.documents(UID).create({
          data: {
            caso: caso?.documentId ?? null,
            titulo,
            responsable: responsableId,
            responsableSugerido: sugeridoId,
            vencimiento,
            estado: "pendiente",
            aceptacion: "aceptada",
            tipoTrabajo: tipo,
            confidencial,
            prioridad,
            origen,
            minutosEstimados: minutos,
            opKey: data.opKey,
            autor: user.id,
            proyecto: proyecto?.clave ?? null,
            objetivo,
          } as any,
        });
        const fila = await strapi.db.query(UID).findOne({ where: { id: creada.id }, populate: POPULATE });
        ctx.status = 201;
        ctx.body = {
          data: aCiegas ? { documentId: fila.documentId, confidencial: true, caso: dtoTarea(fila)!.caso } : dtoTarea(fila),
          meta: { duplicado: false, sobrecarga: Boolean(sugeridoId && !responsableId) },
        };
      } catch (error) {
        const ganadora = await strapi.db.query(UID).findOne({ where: { opKey: data.opKey }, populate: POPULATE });
        if (!ganadora) throw error;
        if (!mismaTarea(ganadora)) return conflicto(ctx, "La clave de operación ya se usó con otra tarea.");
        ctx.body = { data: aCiegas ? { documentId: ganadora.documentId, confidencial: true } : dtoTarea(ganadora), meta: { duplicado: true } };
      }
    },

    // PUT /tareas/:id — { data: { estado?, motivo?, evidencia?, titulo?, responsable?, vencimiento?, prioridad? } }
    async update(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const a = await alcance(user);
      const tarea = await tareaVisible(ctx.params.id, a);
      if (!tarea) return ctx.notFound("Tarea no encontrada.");

      const data = ctx.request.body?.data ?? {};
      const cambios: Record<string, unknown> = {};
      const motivo = typeof data.motivo === "string" ? data.motivo.trim().slice(0, 1000) : "";
      if (tarea.proyecto && data.estado === "hecha") {
        // Requisito de proyecto: no se cierra sin evidencia (folio de trámite, oficio, comprobante…).
        const evidencia = typeof data.evidencia === "string" ? data.evidencia.trim() : data.evidencia === undefined ? (tarea.evidencia ?? "") : "";
        if (!evidencia) return ctx.badRequest("Este requisito del proyecto se cierra con evidencia (folio, oficio, comprobante o enlace).");
      }
      if (tarea.proyecto && data.vencimiento === null) return ctx.badRequest("Los requisitos del proyecto llevan fecha.");
      if (data.estado !== undefined) {
        if (!(ESTADOS as readonly string[]).includes(data.estado)) return ctx.badRequest("estado inválido.");
        if (data.estado === "cancelada" && !motivo) return ctx.badRequest("Para cancelar una tarea indica el motivo.");
        if (data.estado === "bloqueada" && !motivo) return ctx.badRequest("Para bloquear una tarea indica qué la bloquea.");
        cambios.estado = data.estado;
        if (motivo) cambios.motivo = motivo;
        cambios.bloqueadaDesde = data.estado === "bloqueada" ? (tarea.bloqueadaDesde ?? new Date().toISOString()) : null;
        cambios.completadaEn = data.estado === "hecha" ? new Date().toISOString() : null;
        // "Empezar" cuenta como avance de la jornada (ritmo: 90 min / 3 h sin avance).
        if (data.estado === "en_curso" && !tarea.iniciadaEn) cambios.iniciadaEn = new Date().toISOString();
      }
      if (data.evidencia !== undefined) {
        cambios.evidencia = typeof data.evidencia === "string" ? data.evidencia.trim().slice(0, 2000) || null : null;
      }
      if (data.titulo !== undefined) {
        const titulo = typeof data.titulo === "string" ? data.titulo.trim() : "";
        if (titulo.length === 0 || titulo.length > MAX_TITULO) return ctx.badRequest("titulo inválido.");
        cambios.titulo = titulo;
      }
      if (data.vencimiento !== undefined) {
        if (data.vencimiento !== null && !esFechaValida(data.vencimiento)) {
          return ctx.badRequest("vencimiento debe ser YYYY-MM-DD.");
        }
        cambios.vencimiento = data.vencimiento;
        // Fecha nueva acordada: los avisos de vencida empiezan de cero.
        if (data.vencimiento !== tarea.vencimiento) {
          cambios.fechaCompromiso = null;
          cambios.avisoVencido = null;
        }
      }
      if (data.prioridad !== undefined) {
        if (!PRIORIDADES.includes(data.prioridad)) return ctx.badRequest("prioridad inválida.");
        cambios.prioridad = data.prioridad;
      }
      const responsable = await resolverResponsable(data.responsable, user.documentId);
      if ("error" in responsable) return ctx.badRequest(responsable.error);
      if ("id" in responsable) {
        if (tarea.confidencial && responsable.id && !responsable.veConfidencial) {
          return ctx.badRequest("Una tarea confidencial solo se asigna a quien ve lo confidencial.");
        }
        const anterior = tarea.responsable?.id ?? null;
        if (responsable.id && responsable.id !== anterior && !puedeRecibir({ nivel: responsable.nivel! }, tarea.tipoTrabajo ?? "seguimiento")) {
          return ctx.badRequest(NO_RECIBE);
        }
        if (responsable.id !== anterior) {
          // La persona nueva recibe sus propios avisos de vencida.
          cambios.fechaCompromiso = null;
          cambios.avisoVencido = null;
          cambios.responsable = responsable.id;
          cambios.responsableAnterior = anterior;
          // Traspaso: queda pendiente hasta que la nueva persona la acepte
          // (si se la asigna a sí misma, ya está aceptada).
          cambios.aceptacion = responsable.id && responsable.id !== user.id ? "pendiente_aceptacion" : "aceptada";
          cambios.responsableSugerido = null;
        }
      }
      if (Object.keys(cambios).length === 0) return ctx.badRequest("Nada que actualizar.");

      await strapi.documents(UID).update({ documentId: tarea.documentId, data: cambios as any });
      const fila = await strapi.db.query(UID).findOne({ where: { documentId: tarea.documentId }, populate: POPULATE });
      // Ritmo: al completar una tarea propia, la siguiente de su área (o captura) sin esperar.
      const siguiente =
        cambios.estado === "hecha" && tarea.estado !== "hecha" && fila?.responsable?.id === user.id ? await asignarSiguiente(strapi, user.id) : null;
      ctx.body = { data: dtoTarea(fila), ...(siguiente ? { meta: { siguiente } } : {}) };
    },

    /**
     * PUT /tareas/:id/compromiso — { data: { fecha: "YYYY-MM-DD" } }. Solo la
     * persona responsable, para una tarea suya vencida. La fecha va de hoy a
     * 30 días. No borra los días de atraso (se cuentan desde el vencimiento
     * original): detiene la presión hasta esa fecha; si también se pasa,
     * dirección vuelve a verla y se le pide otra.
     */
    async compromiso(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const a = await alcance(user);
      const tarea = await tareaVisible(ctx.params.id, a);
      if (!tarea) return ctx.notFound("Tarea no encontrada.");
      if (tarea.responsable?.id !== user.id) return ctx.forbidden("Solo la persona responsable pone su fecha de compromiso.");
      const hoy = hoyLocal();
      if (!diasAtraso({ estado: tarea.estado, vencimiento: tarea.vencimiento ?? null }, hoy)) return conflicto(ctx, "La tarea no está vencida.");
      const fecha = ctx.request.body?.data?.fecha;
      if (!esFechaValida(fecha) || fecha < hoy || fecha > sumarDias(hoy, MAX_DIAS_COMPROMISO)) {
        return ctx.badRequest(`fecha debe ser YYYY-MM-DD, de hoy a ${MAX_DIAS_COMPROMISO} días.`);
      }
      await strapi.documents(UID).update({ documentId: tarea.documentId, data: { fechaCompromiso: fecha } as any });
      const fila = await strapi.db.query(UID).findOne({ where: { documentId: tarea.documentId }, populate: POPULATE });
      ctx.body = { data: dtoTarea(fila) };
    },

    // PUT /tareas/:id/aceptar — solo la persona a quien se traspasó.
    async aceptar(ctx) {
      const user = ctx.state.user;
      if (!user) return ctx.unauthorized();
      const a = await alcance(user);
      const tarea = await tareaVisible(ctx.params.id, a);
      if (!tarea) return ctx.notFound("Tarea no encontrada.");
      if (tarea.responsable?.id !== user.id) return ctx.forbidden("Solo la persona asignada puede aceptar la tarea.");
      if (tarea.aceptacion !== "pendiente_aceptacion") {
        ctx.body = { data: dtoTarea(tarea), meta: { yaAceptada: true } };
        return;
      }
      await strapi.documents(UID).update({ documentId: tarea.documentId, data: { aceptacion: "aceptada" } as any });
      const fila = await strapi.db.query(UID).findOne({ where: { documentId: tarea.documentId }, populate: POPULATE });
      ctx.body = { data: dtoTarea(fila) };
    },
  };
});
