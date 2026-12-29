/**
 * Avisos del agente proactivo del médico (fase 1, 28-dic-2026, Dr. Parra).
 *
 * - GET  /avisos-medico                    sus avisos de hoy (máx. 3) y su estado real.
 * - POST /avisos-medico/:id/responder      «Sí, hazlo», «Cambiar» (fecha o quién) o «Ahora no».
 * - POST /avisos-medico/:id/revisado       «Ya lo revisé» de un estudio de cirugía (solo el cirujano).
 * - POST /avisos-medico/:id/enterado       cierra un aviso que ya terminó.
 *
 * Detrás de un interruptor por médico, apagado: `AGENTE_PROACTIVO_MEDICOS` = slugs de los doctores
 * (separados por coma). Sin la variable, nadie lo tiene y las rutas responden `activo: false`/404.
 *
 * Solo el médico ve sus avisos (destinatario = su usuario). Quien le asiste (`asisteA`) no los ve
 * en esta fase. Lo que «Sí, hazlo» ejecuta pasa por los controllers que ya existen, con la sesión
 * del médico (`llamar`), o por `crearTareaServidor` (tarea del equipo con responsable y fecha).
 * Nada sale al paciente: los encargos son para el equipo de Lymbika.
 */

import { doctorDelUsuario, filtroCasoDeDoctor, nombreDeUsuario, type DoctorAsignado } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { contextoDeAsignacion, crearTareaServidor } from "../../operacion/utils/tareas";
import { llamar } from "../utils/llamar";
import { preguntarRealizada, type Registro } from "../utils/cirugia-pasada";
import {
  TIPO_AVISO,
  cirugiaCercana,
  fechaCorta,
  interruptorActivo,
  leerRespuesta,
  normalizar,
  nuevosDeHoy,
  opKeyAviso,
  pospuesto,
  seguimientoTarea,
  visibles,
  type AvisoGuardado,
  type Candidato,
  type EstadoAviso,
  type Perfil,
} from "../utils/avisos-medico";

const UID = "api::entrega.entrega" as any;
const CASE = "api::case.case" as any;
const TAREA = "api::tarea.tarea" as any;
const ESTUDIO = "api::estudio.estudio" as any;
const CONSULTA = "api::consulta.consulta" as any;
const USER = "plugin::users-permissions.user";
const PAQUETES = "api::paquete-cirugia.paquete-cirugia";
const ID = /^[a-z0-9]{20,32}$/;
/** Casos con paquete que se revisan por médico en cada lectura (cada uno es una vista del caso). */
const MAX_CASOS_CIRUGIA = 10;

const corto = (nombre: string | null | undefined) => {
  const p = String(nombre ?? "").trim().split(/\s+/).filter(Boolean);
  return p.length ? p.slice(0, 2).join(" ") : "tu paciente";
};
/**
 * Para cuándo conseguir un requisito: en 2 días, pero nunca el día de la cirugía o después
 * (un día antes; si la cirugía es mañana u hoy, hoy mismo).
 */
export function fechaObjetivo(cirugia: string | null | undefined, hoy: string) {
  const normal = sumarDias(hoy, 2);
  if (!cirugia) return normal;
  const antes = sumarDias(cirugia.slice(0, 10), -1);
  return antes < normal ? (antes > hoy ? antes : hoy) : normal;
}

const rutaCirugia = (caso: string) => `/dashboard/asistente/cirugia/${caso}`;
const rutaCaso = (caso: string) => `/dashboard/asistente/pacientes?caso=${caso}`;

type Acceso = { userId: number; doctor: DoctorAsignado; slug: string | null; nombre: string };

/**
 * Candado por aviso (una instancia en Render, como el de citas): dos toques simultáneos en
 * «Sí, hazlo» se atienden uno tras otro; el segundo encuentra el aviso ya respondido.
 */
const candados = new Map<string, Promise<unknown>>();
export async function enFila<T>(clave: string, fn: () => Promise<T>): Promise<T> {
  const previo = candados.get(clave) ?? Promise.resolve();
  const actual = previo.catch(() => undefined).then(fn);
  candados.set(clave, actual);
  try {
    return await actual;
  } finally {
    if (candados.get(clave) === actual) candados.delete(clave);
  }
}

function motor(strapi: any) {
  async function acceso(ctx): Promise<Acceso | null | "apagado"> {
    const user = ctx.state.user;
    if (!user) {
      ctx.unauthorized();
      return null;
    }
    const doctor = await doctorDelUsuario(strapi, user.id);
    // Solo el médico: el equipo y quien le asiste no tienen avisos propios en esta fase.
    if (!doctor || doctor.asistente) return "apagado";
    const doc = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctor.documentId }, select: ["slug"] });
    if (!interruptorActivo(doc?.slug)) return "apagado";
    return { userId: user.id, doctor, slug: doc?.slug ?? null, nombre: doctor.doctorName };
  }

  async function perfilDe(a: Acceso): Promise<Perfil> {
    try {
      const r = await llamar(strapi, PAQUETES, "miPerfil", { id: a.userId });
      const p = r.status === 200 ? r.body?.data?.perfil : null;
      if (p === "general" || p === "especialista" || p === "cirujano") return p;
    } catch (error: any) {
      strapi.log.warn(`[aviso-medico] perfil: ${error.message}`);
    }
    return "general";
  }

  // ── Detección (reglas fijas sobre datos que ya existen) ─────────────────────────────────

  /** Vistas de los casos con paquete donde él opera, con la sesión del médico. */
  async function vistasDeCirugia(a: Acceso, hoy: string) {
    const casos = await strapi.db.query(CASE).findMany({
      where: {
        $and: [
          { selected_doctor: { documentId: { $eq: a.doctor.documentId } } },
          { paqueteCirugia: { id: { $notNull: true } } },
          { estado: { $notIn: ["closed_lost", "in_follow_up"] } },
          { cirugiaRealizadaEn: { $null: true } },
          process.env.NODE_ENV === "production" ? { isTest: { $ne: true } } : {},
        ],
      },
      select: ["id", "documentId", "caseNumber", "fullName", "surgeryDate", "cirugiaRealizadaEn", "estado"],
      orderBy: [{ surgeryDate: "asc" }, { id: "desc" }],
      limit: MAX_CASOS_CIRUGIA,
    });
    const vistas = await Promise.all(
      casos.map(async (c: any) => {
        try {
          const r = await llamar(strapi, PAQUETES, "verCaso", { id: a.userId }, { caso: c.documentId });
          return r.status === 200 ? { caso: c, vista: r.body?.data } : null;
        } catch (error: any) {
          strapi.log.warn(`[aviso-medico] vista del caso ${c.caseNumber}: ${error.message}`);
          return null;
        }
      }),
    );
    const out = vistas.filter(Boolean).map((x: any) => ({ ...x, cirugia: x.caso.surgeryDate ? String(x.caso.surgeryDate).slice(0, 10) : null, pasada: false, preguntar: false })) as Array<{ caso: any; vista: any; cirugia: string | null; pasada: boolean; preguntar: boolean }>;
    // Fecha pasada sin «realizada»: no es atraso, es una pregunta («¿Ya se realizó?»).
    for (const x of out) {
      if (!x.cirugia || x.cirugia >= hoy) continue;
      x.pasada = true;
      const registro = (await strapi.db.query("api::actividad.actividad").findMany({ where: { caso: x.caso.id, opKey: { $startsWith: `cirugia-realizada:${x.caso.documentId}:` } }, select: ["datos"], limit: 50 })).map((f: any) => f.datos as Registro);
      x.preguntar = preguntarRealizada({ ...x.caso, registro }, hoy);
    }
    return out;
  }

  function candidatosCirugia(vistas: Awaited<ReturnType<typeof vistasDeCirugia>>, hoy: string): Candidato[] {
    const out: Candidato[] = [];
    for (const { caso, vista, cirugia, pasada, preguntar } of vistas) {
      if (pasada) {
        if (preguntar)
          out.push({
            clave: `realizada:${caso.documentId}:${cirugia}`,
            caso: caso.documentId,
            folio: caso.caseNumber ?? null,
            paciente: corto(caso.fullName),
            texto: `¿Ya se realizó la cirugía de ${corto(caso.fullName)}?`,
            detalle: `Estaba programada para el ${fechaCorta(cirugia!)}.`,
            preparado: "Si ya se hizo, el caso pasa a seguimiento y te propongo cerrar lo que solo servía antes de operar.",
            accion: { tipo: "realizada" },
            href: rutaCirugia(caso.documentId),
            cirugia,
            prioridad: 3,
            // La fecha ya pasó y el caso queda detenido hasta saberlo: sale aunque ya haya 3.
            urgente: true,
          });
        // Sus requisitos no se avisan como atrasados mientras no se sepa si ya se operó.
        continue;
      }
      const reqs = (vista?.requisitos ?? []).filter((r: any) => r.aplica !== "no");
      const pendientes = reqs.filter((r: any) => r.estado !== "revisado" && r.estado !== "no_aplica");
      const cuando = cirugia ? `Cirugía el ${fechaCorta(cirugia)}.` : "Sin fecha de cirugía todavía.";
      for (const r of reqs) {
        const base = { caso: caso.documentId, folio: caso.caseNumber ?? null, paciente: corto(caso.fullName), href: rutaCirugia(caso.documentId), cirugia, requisito: r.clave };
        if (r.estado === "falta") {
          out.push({
            ...base,
            clave: `req:${caso.documentId}:${r.clave}`,
            texto: `Falta ${r.nombre.charAt(0).toLowerCase()}${r.nombre.slice(1)} de ${base.paciente}`,
            detalle: `${cuando}${pendientes.length === 1 ? " Es lo único que falta para tu autorización." : ""}`,
            preparado: `Preparé: Lymbika lo consigue para el ${fechaCorta(fechaObjetivo(cirugia, hoy))} y te aviso cuando llegue.`,
            accion: { tipo: "conseguir", requisito: r.clave },
            prioridad: cirugiaCercana(cirugia, hoy) ? 3 : 2,
            urgente: cirugiaCercana(cirugia, hoy),
          });
        } else if (r.estado === "recibido") {
          out.push({
            ...base,
            clave: `rev:${caso.documentId}:${r.clave}`,
            texto: `Llegó ${r.nombre.charAt(0).toLowerCase()}${r.nombre.slice(1)} de ${base.paciente}`,
            detalle: `${cuando} Falta que lo revises.`,
            preparado: "Te lo abro en su cirugía para que lo revises.",
            accion: { tipo: "abrir" },
            prioridad: cirugiaCercana(cirugia, hoy) ? 3 : 2,
            urgente: cirugiaCercana(cirugia, hoy),
          });
        }
      }
    }
    return out;
  }

  /** Clínico: estudios con resultado sin revisar (no de cirugía) y pacientes que no volvieron. */
  async function candidatosClinico(a: Acceso, hoy: string): Promise<Candidato[]> {
    const out: Candidato[] = [];
    const estudios = await strapi.db.query(ESTUDIO).findMany({
      where: { $and: [{ estado: "resultado_recibido" }, { revisadoEn: { $null: true } }, { requisito: { $null: true } }, { caso: filtroCasoDeDoctor(a.doctor) }] },
      select: ["documentId", "tipo", "fechaResultado"],
      populate: { caso: { select: ["documentId", "caseNumber", "fullName"] } },
      orderBy: [{ fechaResultado: "asc" }],
      limit: 20,
    });
    for (const e of estudios) {
      if (!e.caso?.documentId) continue;
      out.push({
        clave: `est:${e.documentId}`,
        caso: e.caso.documentId,
        folio: e.caso.caseNumber ?? null,
        paciente: corto(e.caso.fullName),
        texto: `Llegaron los resultados de ${corto(e.caso.fullName)}`,
        detalle: `${e.tipo ?? "Estudio"}, sin revisar.`,
        preparado: "Te los abro en su expediente.",
        accion: { tipo: "abrir" },
        href: rutaCaso(e.caso.documentId),
        cirugia: null,
        prioridad: 2,
      });
    }
    // Pacientes que no volvieron: seguimiento vencido hace 2+ días sin una consulta posterior suya.
    const consultas = await strapi.db.query(CONSULTA).findMany({
      where: { $and: [{ doctor: { documentId: { $eq: a.doctor.documentId } } }, { esEjemplo: { $ne: true } }, { fecha: { $gte: `${sumarDias(hoy, -120)}T00:00:00.000Z` } }] },
      select: ["documentId", "folio", "fecha", "pacienteNombre", "seguimientos"],
      populate: { caso: { select: ["documentId"] } },
      orderBy: [{ fecha: "desc" }],
      limit: 300,
    });
    const limite = sumarDias(hoy, -2);
    for (const c of consultas) {
      const segs = (Array.isArray(c.seguimientos) ? c.seguimientos : []).filter((s: any) => typeof s?.fecha === "string" && s.fecha <= limite && s.fecha >= sumarDias(hoy, -60));
      if (!segs.length) continue;
      const s = segs[segs.length - 1];
      const mismo = (o: any) => (c.caso?.documentId && o.caso?.documentId === c.caso.documentId) || (normalizar(o.pacienteNombre) && normalizar(o.pacienteNombre) === normalizar(c.pacienteNombre));
      const volvio = consultas.some((o: any) => o.documentId !== c.documentId && mismo(o) && String(o.fecha).slice(0, 10) >= String(c.fecha).slice(0, 10) && String(o.fecha) > String(c.fecha));
      if (volvio) continue;
      out.push({
        clave: `seg:${c.documentId}:${s.fecha}`,
        caso: c.caso?.documentId ?? "",
        folio: c.folio ?? null,
        paciente: corto(c.pacienteNombre),
        texto: `${corto(c.pacienteNombre)} no volvió a su control`,
        detalle: `Era para el ${fechaCorta(s.fecha)}.`,
        preparado: "Preparé: Lymbika le llama para que agende contigo.",
        accion: { tipo: "tarea", tipoTrabajo: "seguimiento", titulo: `Llamar a ${corto(c.pacienteNombre)} para agendar su control con ${a.nombre} (consulta ${c.folio})` },
        href: `/dashboard/asistente/consulta?id=${c.documentId}`,
        cirugia: null,
        prioridad: 1,
      });
    }
    return out;
  }

  /** General: en qué van los pacientes que refirió. */
  async function candidatosGeneral(a: Acceso, hoy: string): Promise<Candidato[]> {
    const out: Candidato[] = [];
    const casos = await strapi.db.query(CASE).findMany({
      where: {
        $and: [
          { doctorReferente: { documentId: { $eq: a.doctor.documentId } } },
          { estado: { $ne: "closed_lost" } },
          { createdAt: { $gte: new Date(Date.parse(`${sumarDias(hoy, -90)}T12:00:00Z`)).toISOString() } },
          process.env.NODE_ENV === "production" ? { isTest: { $ne: true } } : {},
        ],
      },
      select: ["documentId", "caseNumber", "fullName", "estado", "citaConsulta", "cirugiaRealizadaEn", "createdAt"],
      populate: { selected_doctor: { select: ["documentId", "doctorName"] }, medical_service: { select: ["name"] } },
      orderBy: [{ createdAt: "desc" }],
      limit: 60,
    });
    for (const c of casos) {
      // Si él mismo lo atiende, no es un referido.
      if (c.selected_doctor?.documentId === a.doctor.documentId) continue;
      const base = { caso: c.documentId, folio: c.caseNumber ?? null, paciente: corto(c.fullName), href: rutaCaso(c.documentId), cirugia: null };
      const desde = String(c.createdAt).slice(0, 10);
      const cita = c.citaConsulta ? String(c.citaConsulta).slice(0, 10) : null;
      const operado = c.cirugiaRealizadaEn ? String(c.cirugiaRealizadaEn).slice(0, 10) : null;
      if (operado && operado >= sumarDias(hoy, -14) && operado <= hoy) {
        out.push({
          ...base,
          clave: `ref-operado:${c.documentId}`,
          texto: `${base.paciente} ya se operó`,
          detalle: `${fechaCorta(operado)}${c.medical_service?.name ? ` · ${c.medical_service.name}` : ""}.`,
          preparado: "Preparé: Lymbika le agenda su revisión contigo.",
          accion: { tipo: "tarea", tipoTrabajo: "seguimiento", titulo: `Agendar la revisión de ${base.paciente} con ${a.nombre} (su médico de origen) después de su cirugía` },
          prioridad: 2,
        });
      } else if (cita && cita < hoy && cita >= sumarDias(hoy, -14) && !operado) {
        out.push({
          ...base,
          clave: `ref-valorado:${c.documentId}`,
          texto: `${base.paciente} ya fue a su valoración`,
          detalle: `${fechaCorta(cita)}${c.selected_doctor?.doctorName ? ` con ${c.selected_doctor.doctorName}` : ""}.`,
          preparado: "Preparé: le pido al especialista su nota para tu expediente.",
          accion: { tipo: "tarea", tipoTrabajo: "seguimiento", titulo: `Pedir la nota de valoración de ${base.paciente} para ${a.nombre}` },
          prioridad: 1,
        });
      } else if (!cita && !operado && ["new", "in_coordination"].includes(c.estado) && desde <= sumarDias(hoy, -2)) {
        out.push({
          ...base,
          clave: `ref-sin-cita:${c.documentId}`,
          texto: `${base.paciente} aún no tiene cita`,
          detalle: `Lo referiste el ${fechaCorta(desde)}.`,
          preparado: "Preparé: Lymbika le llama y le aparta la cita.",
          accion: { tipo: "tarea", tipoTrabajo: "cita_especialidad", titulo: `Llamar a ${base.paciente} (referido por ${a.nombre}) para apartar su cita` },
          prioridad: 2,
        });
      }
    }
    return out;
  }

  // ── Lectura y estado de los avisos guardados ───────────────────────────────────────────

  async function guardados(a: Acceso): Promise<AvisoGuardado[]> {
    const filas = await strapi.db.query(UID).findMany({
      where: { tipo: TIPO_AVISO, destinatario: { id: a.userId } },
      select: ["documentId", "opKey", "fecha", "estadoAviso", "pospuestoHasta", "respondidaEn", "contenido", "createdAt"],
      populate: { tarea: { select: ["documentId", "estado", "vencimiento", "fechaCompromiso", "titulo"], populate: { responsable: { select: ["id", "firstName", "lastName", "username"] } } } },
      orderBy: [{ id: "desc" }],
      limit: 300,
    });
    return filas.map((f: any) => ({
      documentId: f.documentId,
      opKey: f.opKey,
      fecha: f.fecha,
      estado: f.estadoAviso ?? null,
      pospuestoHasta: f.pospuestoHasta ?? null,
      respondidaEn: f.respondidaEn ?? null,
      contenido: f.contenido ?? {},
      createdAt: f.createdAt,
      tarea: f.tarea
        ? { documentId: f.tarea.documentId, estado: f.tarea.estado, vencimiento: f.tarea.vencimiento ?? null, fechaCompromiso: f.tarea.fechaCompromiso ?? null, responsable: f.tarea.responsable ? (f.tarea.responsable.firstName || nombreDeUsuario(f.tarea.responsable)) : null, responsableId: f.tarea.responsable?.id ?? null, titulo: f.tarea.titulo }
        : null,
    })) as AvisoGuardado[];
  }

  const guardar = (documentId: string, data: Record<string, unknown>) => strapi.db.query(UID).update({ where: { documentId }, data });
  const cerrar = (g: AvisoGuardado, respuesta: string) => guardar(g.documentId, { respondidaEn: new Date().toISOString(), respuesta });

  /**
   * Tarea vencida: primero al responsable y a dirección (alerta en su panel, una vez por fecha
   * vencida); el médico ve «Va retrasado» con la nueva fecha si el responsable ya la puso.
   */
  async function escalarRetraso(g: AvisoGuardado, a: Acceso, hoy: string) {
    const t: any = g.tarea;
    if (!t || !t.vencimiento || t.vencimiento >= hoy || ["hecha", "cancelada"].includes(t.estado)) return;
    const direccion = await strapi.db.query(USER).findMany({ where: { nivelEquipo: "direccion", blocked: { $ne: true } }, select: ["id"], limit: 20 });
    const destinos = new Set<number>([...(t.responsableId ? [t.responsableId] : []), ...direccion.map((u: any) => u.id)]);
    for (const id of destinos) {
      const opKey = `aviso-medico:retraso:${t.documentId}:${t.vencimiento}:${id}`;
      if (await strapi.db.query(UID).findOne({ where: { opKey }, select: ["id"] })) continue;
      try {
        await strapi.db.query(UID).create({
          data: {
            tipo: "alerta",
            destinatario: id,
            fecha: hoy,
            titulo: `Va retrasado: ${t.titulo ?? "encargo del médico"}`.slice(0, 200),
            texto: `Lo pidió ${a.nombre} desde su Inicio. Vencía el ${fechaCorta(t.vencimiento)}. El médico ya lo ve como retrasado; pon una fecha de compromiso.`,
            contenido: { tarea: t.documentId, caso: g.contenido?.caso ?? null, origen: TIPO_AVISO },
            correo: "solo_panel",
            opKey,
          },
        });
      } catch (error: any) {
        if (!/unique/i.test(String(error?.message))) strapi.log.warn(`[aviso-medico] alerta de retraso: ${error.message}`);
      }
    }
  }

  /** Pone al día cada aviso abierto con lo que pasó en el caso, la tarea o el estudio. */
  async function actualizar(lista: AvisoGuardado[], candidatos: Map<string, Candidato>, vistas: Map<string, any>, a: Acceso, hoy: string, pasadas: Set<string>) {
    // Casos ya operados (o perdidos): lo de antes de operar ya no se avisa.
    const deCirugia = [...new Set(lista.filter((g) => !g.respondidaEn && g.contenido?.caso && (g.contenido.requisito || g.contenido.accion?.tipo === "realizada")).map((g) => g.contenido.caso as string))];
    const terminados = new Set<string>(
      deCirugia.length
        ? (await strapi.db.query(CASE).findMany({ where: { documentId: { $in: deCirugia }, $or: [{ cirugiaRealizadaEn: { $notNull: true } }, { estado: "closed_lost" }] }, select: ["documentId"] })).map((x: any) => x.documentId)
        : [],
    );
    for (const g of lista) {
      if (g.respondidaEn) continue;
      const c = g.contenido ?? {};
      const accion = c.accion?.tipo;
      const estado = g.estado as EstadoAviso | null;
      if (terminados.has(c.caso) && (c.requisito || accion === "realizada")) {
        await cerrar(g, "La cirugía ya se realizó.");
        continue;
      }
      // Cirugía con fecha pasada sin registrar: nada de «Va retrasado» ni escalar; se pregunta antes.
      const pasada = pasadas.has(c.caso) && accion !== "realizada";
      // Requisito de cirugía: su estado real sale de la vista del caso.
      if (c.requisito && c.caso) {
        const v = vistas.get(c.caso);
        const r = v?.requisitos?.find((x: any) => x.clave === c.requisito);
        if (v && (!r || r.estado === "revisado" || r.estado === "no_aplica" || r.aplica === "no")) {
          await cerrar(g, r?.estado === "revisado" ? "Revisado por el médico." : "Ya no hace falta.");
          continue;
        }
        if (accion === "conseguir" && r?.estado === "recibido" && estado !== "terminado") {
          if (g.tarea && !["hecha", "cancelada"].includes(g.tarea.estado)) {
            await strapi.db.query(TAREA).update({ where: { documentId: g.tarea.documentId }, data: { estado: "hecha", completadaEn: new Date().toISOString(), evidencia: "El estudio llegó (marcado como recibido en el caso)." } });
          }
          await guardar(g.documentId, { estadoAviso: "terminado", contenido: { ...c, resultado: `Llegó ${String(c.requisitoNombre ?? "el estudio").toLowerCase()}. Falta que lo revises.` } });
          g.estado = "terminado";
          continue;
        }
      } else if (accion === "abrir" && c.estudio) {
        const e = await strapi.db.query(ESTUDIO).findOne({ where: { documentId: c.estudio }, select: ["revisadoEn", "estado"] });
        if (!e || e.revisadoEn || e.estado !== "resultado_recibido") {
          await cerrar(g, e?.revisadoEn ? "Revisado por el médico." : "Ya no hace falta.");
          continue;
        }
      }
      // Encargo al equipo: cuando la tarea termina, el aviso dice cómo terminó.
      if (g.tarea && accion !== "conseguir" && estado !== "terminado" && ["hecha", "cancelada"].includes(g.tarea.estado)) {
        // Lo que llenó otro por él (p. ej. indicaciones): lo revisa antes de darlo por bueno.
        const hecho = c.revision ? `${String(g.tarea.responsable || "Lymbika").split(/\s+/)[0]} llenó ${c.que ?? "lo que pediste"}. Falta que lo revises.` : "Listo: Lymbika lo resolvió.";
        await guardar(g.documentId, { estadoAviso: "terminado", contenido: { ...c, resultado: g.tarea.estado === "hecha" ? hecho : "El equipo lo canceló." } });
        g.estado = "terminado";
        continue;
      }
      if (g.tarea && !pasada) await escalarRetraso(g, a, hoy);
      // Propuesto que ya no hace falta (el dato cambió solo): se quita sin molestar.
      const sinTarea = !g.tarea && (estado === "propuesto" || estado === "cambiado" || estado === "ahora_no");
      const clave = String(g.opKey).split(":").slice(2).join(":");
      if (sinTarea && !pasada && !candidatos.has(clave) && accion !== "abrir") await cerrar(g, "Ya no hace falta.");
    }
  }

  function dto(g: AvisoGuardado, hoy: string) {
    const c = g.contenido ?? {};
    const seguimiento = seguimientoTarea(g.tarea, hoy);
    return {
      id: g.documentId,
      estado: g.estado,
      texto: c.texto ?? "",
      detalle: c.detalle ?? "",
      preparado: c.preparado ?? "",
      href: c.href ?? null,
      accion: c.accion?.tipo ?? null,
      caso: c.caso || null,
      paciente: c.paciente ?? null,
      cirugia: c.cirugia ?? null,
      requisito: c.requisito ?? null,
      resultado: c.resultado ?? null,
      seguimiento: g.estado === "terminado" ? null : seguimiento,
      porEquipo: Boolean(c.porEquipo),
      urgente: Boolean(c.urgente),
      /** Terminado por otro (asistente o Lymbika): pide «Ya lo revisé» en vez de «Entendido». */
      revisar: Boolean(c.revision) && g.estado === "terminado" && g.tarea?.estado === "hecha",
    };
  }

  async function asistenteDe(a: Acceso) {
    return strapi.db.query(USER).findOne({ where: { asisteA: { documentId: a.doctor.documentId }, blocked: { $ne: true } }, select: ["id", "firstName", "lastName", "username"] });
  }

  async function estadoActual(a: Acceso) {
    const hoy = hoyLocal();
    const perfil = await perfilDe(a);
    const vistasLista = perfil === "cirujano" ? await vistasDeCirugia(a, hoy) : [];
    const vistas = new Map(vistasLista.map((x) => [x.caso.documentId, x.vista]));
    const lista =
      perfil === "cirujano" ? candidatosCirugia(vistasLista, hoy) : perfil === "especialista" ? await candidatosClinico(a, hoy) : await candidatosGeneral(a, hoy);
    const candidatos = new Map(lista.map((c) => [c.clave, c]));
    const pasadas = new Set(vistasLista.filter((x) => x.pasada).map((x) => x.caso.documentId as string));
    let previos = await guardados(a);
    await actualizar(previos, candidatos, vistas, a, hoy, pasadas);
    // Nuevos de hoy (máx. 3 al día, contando los ya creados hoy).
    for (const c of nuevosDeHoy(lista, previos, a.doctor.documentId, hoy)) {
      const req = c.requisito ? vistas.get(c.caso)?.requisitos?.find((r: any) => r.clave === c.requisito) : null;
      try {
        await strapi.db.query(UID).create({
          data: {
            tipo: TIPO_AVISO,
            destinatario: a.userId,
            fecha: hoy,
            titulo: c.texto.slice(0, 200),
            contenido: { ...c, requisitoNombre: req?.nombre ?? null, estudio: c.clave.startsWith("est:") ? c.clave.slice(4) : null },
            correo: "solo_panel",
            estadoAviso: "propuesto",
            opKey: opKeyAviso(a.doctor.documentId, c.clave),
          },
        });
      } catch (error: any) {
        // Doble lectura al mismo tiempo: la otra ya lo creó.
        if (!/unique/i.test(String(error?.message))) throw error;
      }
    }
    previos = await guardados(a);
    // Mientras no se sepa si ya se operó, lo de antes de operar no sale (solo la pregunta).
    const lista2 = previos.filter((g) => !(pasadas.has(g.contenido?.caso) && g.contenido?.accion?.tipo !== "realizada"));
    return { hoy, perfil, lista: lista2 };
  }

  async function avisoPropio(a: Acceso, id: unknown) {
    if (typeof id !== "string" || !ID.test(id)) return null;
    const [g] = (await guardados(a)).filter((x) => x.documentId === id);
    return g ?? null;
  }

  async function responderAviso(ctx: any, a: Acceso) {
    const g = await avisoPropio(a, ctx.params.id);
    if (!g) return ctx.notFound("Aviso no encontrado.");
    const hoy = hoyLocal();
    const r = leerRespuesta(ctx.request.body?.data, hoy);
    if ("error" in r) return ctx.badRequest(r.error);
    // Doble toque o respuesta repetida: ya se hizo; se devuelve como está, sin repetir nada.
    const pendiente = !g.respondidaEn && (g.estado === "propuesto" || g.estado === "cambiado" || (g.estado === "ahora_no" && !g.tarea));
    if (!pendiente) {
      ctx.body = { data: dto(g, hoy), repetido: true };
      return;
    }
    const c = g.contenido ?? {};
    const accion = c.accion ?? {};
    // «¿Ya se realizó?» tiene sus propias respuestas (POST /cirugia-realizada/:caso); aquí solo «Ahora no».
    if (accion.tipo === "realizada" && r.accion !== "ahora_no") return ctx.badRequest("Responde con: Sí, ese día · Sí, otra fecha · Se reprogramó · Se canceló.");

    if (r.accion === "ahora_no") {
      let tarea: string | null = null;
      // Con la cirugía a 72 h o menos, el pendiente no se queda esperando: pasa al equipo.
      if (cirugiaCercana(c.cirugia, hoy)) {
        const alta = await crearTareaServidor(
          strapi,
          {
            casoDocumentId: c.caso || null,
            titulo: `Cirugía del ${fechaCorta(c.cirugia)}: ${c.texto}`.slice(0, 200),
            tipo: "logistica_quirurgica",
            vencimiento: hoy,
            prioridad: "urgente",
            origen: "medico",
            motivo: `${a.nombre} lo pospuso desde su Inicio y la cirugía es en 72 h o menos. Resolverlo con el médico hoy.`.slice(0, 1000),
            opKey: `aviso-medico:equipo:${g.documentId}`,
            autorId: a.userId,
          },
          await contextoDeAsignacion(strapi, hoy),
        );
        tarea = alta.documentId;
      }
      const data: any = { estadoAviso: "ahora_no", pospuestoHasta: sumarDias(hoy, 1), respuesta: "Ahora no", contenido: { ...c, porEquipo: Boolean(tarea) } };
      if (tarea) data.tarea = await strapi.db.query(TAREA).findOne({ where: { documentId: tarea }, select: ["id"] }).then((t: any) => t?.id ?? null);
      await guardar(g.documentId, data);
      ctx.body = { data: dto((await avisoPropio(a, g.documentId))!, hoy) };
      return;
    }

    // «Que lo haga mi asistente»: solo si tiene a alguien registrado que le asiste.
    let asistenteId: number | null = null;
    if (r.quien === "asistente") {
      const asis = await asistenteDe(a);
      if (!asis) return ctx.badRequest("No tienes asistente registrado. Lo puede hacer Lymbika.");
      asistenteId = asis.id;
    }

    let tareaId: string | null = null;
    let estadoNuevo: EstadoAviso = r.accion === "cambiar" ? "cambiado" : "en_curso";
    if (accion.tipo === "conseguir") {
      // «Que Lymbika lo consiga», con la sesión del médico: mismos permisos y mismo registro.
      const res = await llamar(strapi, PAQUETES, "conseguir", { id: a.userId }, { caso: c.caso, clave: accion.requisito });
      if (res.status !== 200) return ctx.badRequest(res.mensaje ?? "No se pudo pedir. No se hizo nada.");
      tareaId = res.body?.tarea ?? null;
      // «Que Lymbika lo consiga» pone 2 días; con la cirugía cerca, antes (o la fecha que eligió).
      const fecha = r.fecha ?? fechaObjetivo(c.cirugia, hoy);
      if (tareaId && (fecha !== sumarDias(hoy, 2) || asistenteId)) {
        await strapi.db.query(TAREA).update({ where: { documentId: tareaId }, data: { vencimiento: fecha, ...(asistenteId ? { responsable: asistenteId } : {}) } });
        const t = await strapi.db.query(TAREA).findOne({ where: { documentId: tareaId }, populate: { estudio: { select: ["documentId"] } } });
        if (t?.estudio?.documentId) await strapi.db.query(ESTUDIO).update({ where: { documentId: t.estudio.documentId }, data: { fechaPrometida: fecha, ...(asistenteId ? { responsable: asistenteId } : {}) } });
      }
    } else if (accion.tipo === "tarea") {
      const alta = await crearTareaServidor(
        strapi,
        {
          casoDocumentId: c.caso || null,
          titulo: String(accion.titulo ?? c.texto).slice(0, 200),
          tipo: accion.tipoTrabajo,
          vencimiento: r.fecha ?? sumarDias(hoy, 2),
          origen: "medico",
          motivo: `Lo pidió ${a.nombre} desde su Inicio («${c.texto}»).`.slice(0, 1000),
          opKey: `aviso-medico:tarea:${g.documentId}`,
          autorId: a.userId,
          ...(asistenteId ? { responsableFijoId: asistenteId } : {}),
        },
        await contextoDeAsignacion(strapi, hoy),
      );
      tareaId = alta.documentId;
    } else {
      // «Abrir»: es del médico (revisar); se cierra solo cuando lo marca revisado.
      estadoNuevo = "aceptado";
    }
    const data: any = { estadoAviso: estadoNuevo, respuesta: r.accion === "cambiar" ? `Cambió${r.fecha ? ` la fecha al ${r.fecha}` : ""}${r.quien ? `; lo hace ${r.quien === "asistente" ? "su asistente" : "Lymbika"}` : ""}` : "Sí, hazlo" };
    if (tareaId) data.tarea = await strapi.db.query(TAREA).findOne({ where: { documentId: tareaId }, select: ["id"] }).then((t: any) => t?.id ?? null);
    await guardar(g.documentId, data);
    ctx.body = { data: dto((await avisoPropio(a, g.documentId))!, hoy) };
  }

  /** Acceso del médico por su slug (para la tarea programada: no hay sesión). */
  async function accesoPorSlug(slug: string): Promise<Acceso | null> {
    const u = await strapi.db.query(USER).findOne({ where: { doctor: { slug: { $eqi: slug } }, blocked: { $ne: true } }, select: ["id"] });
    if (!u) return null;
    const doctor = await doctorDelUsuario(strapi, u.id);
    if (!doctor || doctor.asistente) return null;
    return { userId: u.id, doctor, slug, nombre: doctor.doctorName };
  }

  /** Una sola cuenta a la vez por médico (Inicio y la tarea programada): nada se calcula dos veces. */
  const calcular = (a: Acceso) => enFila(`estado:${a.userId}`, () => estadoActual(a));

  const acciones = {
    /** Solo pruebas locales (`AGENTE_PROACTIVO_PRUEBAS=true`, nunca en producción): corre la tarea programada. */
    async programado(ctx) {
      if (process.env.NODE_ENV === "production" || process.env.AGENTE_PROACTIVO_PRUEBAS !== "true") return ctx.notFound();
      ctx.body = { data: await avisosProgramados(strapi) };
    },

    async listar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (a === "apagado") {
        ctx.body = { data: { activo: false, perfil: null, avisos: [] } };
        return;
      }
      const { hoy, perfil, lista } = await calcular(a);
      const asistente = await asistenteDe(a);
      ctx.body = { data: { activo: true, perfil, hoy, asistente: asistente ? asistente.firstName || nombreDeUsuario(asistente) : null, avisos: visibles(lista, hoy).map((g) => dto(g, hoy)) } };
    },

    async responder(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (a === "apagado") return ctx.notFound("Aviso no encontrado.");
      return enFila(`aviso:${String(ctx.params.id)}`, () => responderAviso(ctx, a));
    },

    /** «Ya lo revisé»: el requisito pasa a Revisado con la sesión del médico (solo el cirujano puede). */
    async revisado(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (a === "apagado") return ctx.notFound("Aviso no encontrado.");
      const g = await avisoPropio(a, ctx.params.id);
      if (!g) return ctx.notFound("Aviso no encontrado.");
      const c = g.contenido ?? {};
      if (g.respondidaEn) {
        ctx.body = { data: { cerrado: true }, repetido: true };
        return;
      }
      if (c.requisito && c.caso) {
        const res = await llamar(strapi, PAQUETES, "requisito", { id: a.userId }, { caso: c.caso, clave: c.requisito }, { estado: "revisado" });
        if (res.status === 403) return ctx.forbidden(res.mensaje ?? "Lo marca revisado el cirujano del caso.");
        if (res.status !== 200) return ctx.badRequest(res.mensaje ?? "No se pudo marcar.");
      } else if (c.estudio) {
        const e = await strapi.db.query(ESTUDIO).findOne({ where: { documentId: c.estudio, caso: filtroCasoDeDoctor(a.doctor) }, select: ["id"] });
        if (!e) return ctx.notFound("Estudio no encontrado.");
        await strapi.db.query(ESTUDIO).update({ where: { id: e.id }, data: { revisadoEn: new Date().toISOString() } });
      } else if (c.revision && g.tarea?.documentId) {
        await strapi.db.query(TAREA).update({ where: { documentId: g.tarea.documentId }, data: { revisionMedico: "aprobada" } });
      } else return ctx.badRequest("Este aviso no es de un estudio.");
      await cerrar(g, "Revisado por el médico.");
      ctx.body = { data: { cerrado: true } };
    },

    async enterado(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (a === "apagado") return ctx.notFound("Aviso no encontrado.");
      const g = await avisoPropio(a, ctx.params.id);
      if (!g) return ctx.notFound("Aviso no encontrado.");
      if (g.estado !== "terminado") return ctx.badRequest("Este aviso todavía no termina.");
      if (!g.respondidaEn) await cerrar(g, "Enterado.");
      ctx.body = { data: { cerrado: true } };
    },
  };
  return { acciones, accesoPorSlug, calcular };
}

export default ({ strapi }) => motor(strapi).acciones;

/**
 * Tarea programada (28-dic-2026): calcula avisos y retrasos de cada médico con el interruptor
 * encendido, sin esperar a que abra Inicio. Usa la misma cuenta que Inicio (mismas claves únicas
 * y el mismo candado), así que correrla varias veces no duplica avisos ni alertas.
 */
export async function avisosProgramados(strapi: any, valor = process.env.AGENTE_PROACTIVO_MEDICOS) {
  const slugs = String(valor ?? "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  const m = motor(strapi);
  const out: Array<{ medico: string; avisos: number; error?: string }> = [];
  for (const slug of [...new Set(slugs)]) {
    try {
      const a = await m.accesoPorSlug(slug);
      if (!a || !interruptorActivo(slug, valor)) continue;
      const { lista } = await m.calcular(a);
      out.push({ medico: slug, avisos: lista.length });
    } catch (error: any) {
      strapi.log.warn(`[aviso-medico] programado ${slug}: ${error.message}`);
      out.push({ medico: slug, avisos: 0, error: String(error?.message ?? error) });
    }
  }
  return out;
}
