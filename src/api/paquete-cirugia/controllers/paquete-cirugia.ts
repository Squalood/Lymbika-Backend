/**
 * Paquetes de cirugía (26-dic-2026, Dr. Parra). Rutas propias, sin core router ni permisos para
 * Public ni Authenticated: entran el equipo y los médicos con los permisos de `case` (como la
 * consulta) y aquí se decide qué ve cada quien.
 *
 * - Ficha interna de un service-rate (o de un paquete nuevo hasta aprobarse): el cirujano la arma
 *   en 5 pasos; Lymbika agrega hospital, insumos y precio; dirección aprueba.
 * - Caso: el paquete del caso (service-rate), fecha de nacimiento, requisitos con su estado
 *   (filas de `estudio`), «Que Lymbika lo consiga» (tarea), documentos por hospital y «Listo para
 *   operar», que solo marca el médico y se quita solo si algo cambia después.
 * - Nunca cambia un precio publicado sin aprobación de dirección; el cambio queda en bitácora.
 */

import { doctorDelUsuario, filtroCasoDeDoctor, nombreDeUsuario, type DoctorAsignado } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { contextoDeAsignacion, crearTareaServidor } from "../../operacion/utils/tareas";
import { folioConsulta } from "../../consulta/utils/consulta";
import {
  PERFILES,
  PLANTILLAS,
  aEstudio,
  ETIQUETA,
  cuadre,
  edadEn,
  estadoDeEstudio,
  formatoDe,
  impideListo,
  limpiarAgregados,
  perfilDeEspecialidad,
  plantillaDe,
  proponerHospitales,
  requisitosDelCaso,
  requisitosDelPaquete,
  type Diferencias,
  type EstadoRequisito,
  type EstudioRequisito,
  type Perfil,
  type Requisito,
} from "../utils/paquete";
import { avisosIndicaciones, limpiarIndicaciones, textoIndicaciones } from "../utils/indicaciones";
import { TEXTO_QUITADO, quitarListo as quitarListoComun } from "../utils/listo";

const UID = "api::paquete-cirugia.paquete-cirugia" as any;
const RATE = "api::service-rate.service-rate" as any;
const CASE = "api::case.case" as any;
const ESTUDIO = "api::estudio.estudio" as any;
const CONSULTA = "api::consulta.consulta" as any;
const USER = "plugin::users-permissions.user";
const AJUSTES = "api::operacion.ajuste-operacion" as any;
const ID = /^[a-z0-9]{20,32}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

type Acceso = {
  userId: number;
  nombre: string;
  doctor: DoctorAsignado | null;
  /** Cuenta del equipo (sin ficha de doctor propia) o dirección. */
  equipo: boolean;
  direccion: boolean;
  direccionMedica: boolean;
};

const num = (v: unknown, max = 50_000_000) => {
  const n = typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null;
};
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const listaTxt = (v: unknown, max = 160, tope = 30) => (Array.isArray(v) ? v.map((x) => txt(x, max)).filter(Boolean).slice(0, tope) : []);

export default ({ strapi }) => {
  // ── Acceso ─────────────────────────────────────────────────────────────────────────────

  async function acceso(ctx): Promise<Acceso | null> {
    const user = ctx.state.user;
    if (!user) {
      ctx.unauthorized();
      return null;
    }
    const [doctor, u] = await Promise.all([doctorDelUsuario(strapi, user.id), strapi.db.query(USER).findOne({ where: { id: user.id }, select: ["id", "nivelEquipo", "firstName", "lastName", "username"] })]);
    const nivel = u?.nivelEquipo ?? null;
    const direccion = nivel === "direccion";
    const direccionMedica = nivel === "direccion_medica";
    return { userId: user.id, nombre: nombreDeUsuario(u), doctor, equipo: !doctor || direccion || direccionMedica, direccion, direccionMedica };
  }

  /** Especialidad del médico: la de sus datos de receta o la de su ficha. */
  async function perfilDelDoctor(doctorDocumentId: string, userId?: number): Promise<{ perfil: Perfil; especialidad: string | null; corregido: boolean }> {
    const [doc, u, ajustes] = await Promise.all([
      strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctorDocumentId }, select: ["id"], populate: { services: { select: ["serviceName"] } } }),
      userId ? strapi.db.query(USER).findOne({ where: { id: userId }, select: ["membreteMedico"] }) : Promise.resolve(null),
      strapi.documents(AJUSTES).findFirst().catch(() => null),
    ]);
    const especialidad = (u?.membreteMedico?.especialidad as string | undefined)?.trim() || doc?.services?.[0]?.serviceName || null;
    const corregido = (ajustes?.perfilesMedicos ?? {})[doctorDocumentId];
    if (PERFILES.includes(corregido)) return { perfil: corregido, especialidad, corregido: true };
    return { perfil: perfilDeEspecialidad(especialidad), especialidad, corregido: false };
  }

  async function esCirujano(a: Acceso) {
    if (!a.doctor || a.doctor.asistente) return false;
    return (await perfilDelDoctor(a.doctor.documentId, a.userId)).perfil === "cirujano";
  }

  // ── Plantillas ─────────────────────────────────────────────────────────────────────────

  async function servicioPorSlugOId(v: unknown) {
    if (typeof v !== "string" || !v) return null;
    return strapi.db.query("api::medical-service.medical-service").findOne({
      where: ID.test(v) ? { documentId: v } : { slug: v },
      select: ["id", "documentId", "name", "slug", "type"],
      populate: { hospitals: { select: ["documentId", "hospitalName"] } },
    });
  }

  /** La plantilla del procedimiento guardada; si no existe y está en el código, la crea. */
  async function plantilla(servicio: any) {
    const [p] = await strapi.documents(UID).findMany({ filters: { esPlantilla: true, medicalService: { documentId: servicio.documentId } } as any, limit: 1 });
    if (p) return p;
    const base = plantillaDe(servicio.slug);
    if (!base) return null;
    const hospitales = await strapi.db.query("api::hospital.hospital").findMany({ select: ["documentId", "hospitalName"], limit: 200 });
    return strapi.documents(UID).create({
      data: {
        nombre: base.nombre,
        esPlantilla: true,
        medicalService: servicio.documentId,
        estado: "aprobado",
        requisitos: base.requisitos,
        documentos: base.documentos,
        hospitales: proponerHospitales([], [], base.hospitales, hospitales).map((h) => ({ ...h, estado: "confirmado", fuente: "plantilla" })),
      } as any,
    });
  }

  // ── Ficha ──────────────────────────────────────────────────────────────────────────────

  const POP_FICHA = {
    medicalService: { fields: ["documentId", "name", "slug"] },
    serviceRate: { fields: ["documentId", "price", "package_label"], populate: { items: true, noIncluye: true, doctor: { fields: ["documentId", "doctorName"] } } },
    doctor: { fields: ["documentId", "doctorName"] },
    plantilla: { fields: ["documentId", "nombre", "requisitos", "documentos", "hospitales"] },
  };

  /** Lo que la pantalla ve: lo del service-rate se lee de ahí, no se copia. */
  function vistaFicha(f: any, a: Acceso) {
    const rate = f.serviceRate;
    const base: Requisito[] = f.esPlantilla ? (f.requisitos ?? []) : (f.plantilla?.requisitos ?? []);
    const requisitos = f.esPlantilla ? base : requisitosDelPaquete(base, f.requisitos as Diferencias);
    const precioActual = rate?.price != null ? Number(rate.price) : null;
    const c = cuadre(precioActual, f.honorarios != null ? Number(f.honorarios) : null, f.costosLymbika, f.precioPropuesto != null ? Number(f.precioPropuesto) : null);
    const internos = a.equipo || (a.doctor && f.doctor?.documentId === a.doctor.documentId && !a.doctor.asistente);
    return {
      documentId: f.documentId,
      nombre: f.nombre ?? f.nuevo?.nombre ?? rate?.package_label ?? f.medicalService?.name ?? null,
      esPlantilla: Boolean(f.esPlantilla),
      estado: f.estado,
      cirugia: f.medicalService ? { documentId: f.medicalService.documentId, nombre: f.medicalService.name, slug: f.medicalService.slug } : null,
      medico: f.doctor ? { documentId: f.doctor.documentId, nombre: f.doctor.doctorName } : null,
      publicado: rate
        ? { documentId: rate.documentId, precio: precioActual, paquete: rate.package_label ?? null, incluye: (rate.items ?? []).map((i: any) => i.text).filter(Boolean), noIncluye: (rate.noIncluye ?? []).map((i: any) => i.text).filter(Boolean) }
        : null,
      nuevo: f.nuevo ?? null,
      hospitales: f.hospitales ?? f.plantilla?.hospitales ?? [],
      requisitos,
      diferencias: f.esPlantilla ? null : (f.requisitos ?? null),
      documentos: f.documentos ?? f.plantilla?.documentos ?? [],
      equipoQuirurgico: f.equipoQuirurgico ?? [],
      equipoInsumos: f.equipoInsumos ?? [],
      seguimiento: f.seguimiento ?? [],
      // Honorarios y costos: solo el cirujano dueño y el equipo. Nunca salen a la página.
      ...(internos ? { honorarios: f.honorarios != null ? Number(f.honorarios) : null, costosLymbika: f.costosLymbika ?? null, precioPropuesto: f.precioPropuesto != null ? Number(f.precioPropuesto) : null, cuadre: c } : {}),
      enviadoEn: f.enviadoEn ?? null,
      aprobadoEn: f.aprobadoEn ?? null,
      motivoRechazo: f.motivoRechazo ?? null,
    };
  }

  async function fichaVisible(a: Acceso, id: string) {
    if (!ID.test(id)) return null;
    const [f] = await strapi.documents(UID).findMany({ filters: { documentId: id } as any, populate: POP_FICHA as any, limit: 1 });
    if (!f) return null;
    if (a.equipo || f.esPlantilla) return f;
    return a.doctor && f.doctor?.documentId === a.doctor.documentId ? f : null;
  }

  async function bitacora(autorId: number, casoDocumentId: string | null, texto: string, cambios: Record<string, unknown>, clave: string) {
    try {
      await strapi.service("api::actividad.actividad").registrar({
        casoDocumentId,
        autorId,
        tipo: "sistema",
        texto: texto.slice(0, 2000),
        cambios,
        opKey: `${clave}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`.slice(0, 200),
      });
    } catch (error: any) {
      strapi.log.error(`[paquete-cirugia] bitácora: ${error.message}`);
    }
  }

  /** Una decisión de dirección por ficha y por aviso (si el aviso cambia, sale otra). */
  async function avisarPrecio(f: any, aviso: string, autorId: number) {
    try {
      const direccion = await strapi.db.query(USER).findOne({ where: { nivelEquipo: "direccion", blocked: { $ne: true } }, select: ["id"], orderBy: { id: "asc" } });
      const huella = [...aviso].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
      const nombre = f.serviceRate?.package_label ?? f.medicalService?.name ?? "paquete";
      await crearTareaServidor(
        strapi,
        {
          titulo: `Decisión de precio: ${nombre}${f.doctor?.doctorName ? ` (${f.doctor.doctorName})` : ""}. ${aviso}`.slice(0, 200),
          tipo: "decision_direccion",
          origen: "medico",
          prioridad: "normal",
          vencimiento: sumarDias(hoyLocal(), 2),
          motivo: `${aviso} El precio publicado no cambia hasta que dirección lo apruebe en el paquete.`,
          opKey: `paquete:${f.documentId}:precio:${huella}`,
          responsableFijoId: direccion?.id ?? null,
          autorId,
          minutos: 10,
        },
        await contextoDeAsignacion(strapi, hoyLocal()),
      );
    } catch (error: any) {
      strapi.log.error(`[paquete-cirugia] aviso de precio: ${error.message}`);
    }
  }

  // ── Caso ───────────────────────────────────────────────────────────────────────────────

  async function casoVisibleCompleto(a: Acceso, id: string) {
    if (!ID.test(id)) return null;
    return strapi.db.query(CASE).findOne({
      where: { $and: [{ documentId: id }, a.equipo ? {} : filtroCasoDeDoctor(a.doctor)] },
      select: ["id", "documentId", "caseNumber", "fullName", "fechaNacimiento", "listoParaOperarEn", "estado"],
      populate: {
        paqueteCirugia: { select: ["documentId", "price", "package_label"], populate: { medical_service: { select: ["documentId", "slug", "name"] }, doctor: { select: ["documentId", "doctorName"] }, items: true } },
        hospital: { select: ["documentId", "hospitalName", "formatos"] },
        selected_doctor: { select: ["documentId", "doctorName"] },
        listoParaOperarPor: { select: ["id", "firstName", "lastName", "username"] },
        medical_service: { select: ["documentId", "slug", "name"] },
      },
    });
  }

  /** Quien opera el caso: el `selected_doctor`. Solo él confirma «Listo», revisa y firma. */
  const esSuCirujano = (a: Acceso, caso: any) => Boolean(a.doctor && !a.doctor.asistente && caso.selected_doctor?.documentId === a.doctor.documentId);

  async function requisitosBase(caso: any): Promise<{ requisitos: Requisito[]; ficha: any | null; plantillaDoc: any | null; documentos: any[] }> {
    const rate = caso.paqueteCirugia;
    const servicio = await servicioPorSlugOId(rate?.medical_service?.documentId ?? caso.medical_service?.documentId);
    if (!servicio) return { requisitos: [], ficha: null, plantillaDoc: null, documentos: [] };
    const p = await plantilla(servicio);
    const [ficha] = rate ? await strapi.documents(UID).findMany({ filters: { serviceRate: { documentId: rate.documentId }, esPlantilla: false } as any, limit: 1 }) : [null];
    const base: Requisito[] = p?.requisitos ?? [];
    return { requisitos: requisitosDelPaquete(base, ficha?.requisitos), ficha: ficha ?? null, plantillaDoc: p, documentos: ficha?.documentos ?? p?.documentos ?? [] };
  }

  async function estudiosDelCaso(caso: any): Promise<EstudioRequisito[]> {
    const filas = await strapi.db.query(ESTUDIO).findMany({
      where: { caso: { id: caso.id }, requisito: { $notNull: true } },
      select: ["documentId", "requisito", "estado", "revisadoEn", "fechaPrometida", "noAplicaMotivo", "updatedAt"],
      populate: { responsable: { select: ["id", "firstName", "lastName", "username"] }, noAplicaPor: { select: ["id", "firstName", "lastName", "username"] } },
      orderBy: { id: "desc" },
    });
    const vistos = new Set<string>();
    return filas
      .filter((f: any) => (vistos.has(f.requisito) ? false : (vistos.add(f.requisito), true)))
      .map((f: any) => ({
        documentId: f.documentId,
        requisito: f.requisito,
        estado: f.estado,
        revisadoEn: f.revisadoEn ?? null,
        fechaPrometida: f.fechaPrometida ?? null,
        responsable: f.responsable ? { id: f.responsable.id, nombre: nombreDeUsuario(f.responsable) } : null,
        noAplicaMotivo: f.noAplicaMotivo ?? null,
        noAplicaPor: f.noAplicaPor ? nombreDeUsuario(f.noAplicaPor) : null,
        updatedAt: f.updatedAt ?? null,
      }));
  }

  /** Fila de `estudio` del requisito (una por caso y clave; idempotente por opKey). */
  async function crearEstudio(caso: any, r: Requisito): Promise<{ documentId: string }> {
    const opKey = `req:${caso.documentId}:${r.clave}`;
    const previa = await strapi.db.query(ESTUDIO).findOne({ where: { opKey }, select: ["documentId"] });
    if (previa) return previa;
    return strapi.documents(ESTUDIO).create({ data: { caso: caso.documentId, tipo: r.nombre, requisito: r.clave, requeridoParaCirugia: true, estado: "falta", opKey } as any });
  }

  /** La consulta del caso (la más reciente). `crear`: si no hay, la abre para guardar documentos. */
  async function consultaDelCaso(caso: any, crear: boolean, a: Acceso) {
    const [c] = await strapi.documents(CONSULTA).findMany({ filters: { caso: { documentId: caso.documentId } } as any, sort: ["id:desc"], limit: 1 });
    if (c || !crear) return c ?? null;
    const ahora = new Date();
    const anio = Number(hoyLocal(ahora).slice(0, 4));
    for (let intento = 0; intento < 3; intento++) {
      const n = await strapi.db.query(CONSULTA).count({ where: { folio: { $startsWith: `CON-${anio}-` } } });
      try {
        return await strapi.documents(CONSULTA).create({
          data: {
            folio: folioConsulta(anio, n + 1),
            fecha: ahora.toISOString(),
            autor: a.userId,
            estado: "borrador",
            pedidoEstado: "sin_pedido",
            caso: caso.documentId,
            pacienteNombre: caso.fullName ?? null,
            ...(caso.selected_doctor?.documentId ? { doctor: caso.selected_doctor.documentId } : {}),
          } as any,
        });
      } catch (error: any) {
        if (!/unique/i.test(String(error?.message))) throw error;
      }
    }
    return null;
  }

  const quitarListo = (caso: any, motivo: string, autorId: number) => quitarListoComun(strapi, caso, motivo, autorId);

  async function vistaCaso(caso: any, a: Acceso) {
    const hoy = hoyLocal();
    const [{ requisitos, documentos, ficha }, estudios, consulta, avisoListo] = await Promise.all([
      requisitosBase(caso),
      estudiosDelCaso(caso),
      consultaDelCaso(caso, false, a),
      strapi.db.query("api::actividad.actividad").findOne({
        where: { caso: { id: caso.id }, texto: { $startsWith: TEXTO_QUITADO } },
        select: ["texto", "createdAt"],
        orderBy: { id: "desc" },
      }),
    ]);
    const edad = edadEn(caso.fechaNacimiento, hoy);
    const reqs = requisitosDelCaso(requisitos, estudios, edad);
    const formatos = caso.hospital?.formatos ?? null;
    const docs = (documentos as Array<{ clave: string; nombre: string }>).map((d) => {
      const guardado = (Array.isArray(consulta?.documentos) ? consulta.documentos : []).find((x: any) => x?.clave === d.clave) ?? null;
      const f = caso.hospital ? formatoDe(formatos, d.clave) : { estado: "falta_formato" as const, formato: null };
      return {
        clave: d.clave,
        nombre: d.nombre,
        formato: caso.hospital ? f.estado : "sin_hospital",
        codigo: f.formato?.codigo ?? null,
        estado: guardado ? (guardado.firmadoEn ? "listo" : "borrador") : "falta",
        datos: guardado?.datos ?? null,
        firmadoPor: guardado?.firmadoPor ?? null,
        firmadoEn: guardado?.firmadoEn ?? null,
        avisos: d.clave === "indicaciones_medicas" && guardado?.datos ? avisosIndicaciones(limpiarIndicaciones(guardado.datos), consulta?.alergias) : [],
      };
    });
    const faltan = impideListo(reqs, Boolean(caso.fechaNacimiento));
    const rate = caso.paqueteCirugia;
    return {
      caso: { documentId: caso.documentId, folio: caso.caseNumber, paciente: caso.fullName, estado: caso.estado },
      fechaNacimiento: caso.fechaNacimiento ?? null,
      edad,
      // El paciente ve solo el total; aquí tampoco van honorarios ni costos.
      paquete: rate ? { documentId: rate.documentId, nombre: rate.package_label ?? rate.medical_service?.name ?? null, cirugia: rate.medical_service?.name ?? null, medico: rate.doctor?.doctorName ?? null, total: rate.price != null ? Number(rate.price) : null, fichaInterna: Boolean(ficha) } : null,
      hospital: caso.hospital ? { documentId: caso.hospital.documentId, nombre: caso.hospital.hospitalName } : null,
      cirujano: caso.selected_doctor ? { documentId: caso.selected_doctor.documentId, nombre: caso.selected_doctor.doctorName } : null,
      requisitos: reqs.map((r) => ({
        clave: r.clave,
        nombre: r.nombre,
        tipo: r.tipo,
        regla: r.regla,
        aplica: r.aplica,
        estado: r.estado,
        contenido: r.contenido ?? null,
        pendienteDireccionMedica: r.pendienteDireccionMedica,
        responsable: r.estudio?.responsable ?? null,
        fecha: r.estudio?.fechaPrometida ?? null,
        motivo: r.estudio?.noAplicaMotivo ?? null,
        noAplicaPor: r.estudio?.noAplicaPor ?? null,
        actualizado: r.estudio?.updatedAt ?? null,
      })),
      documentos: docs,
      consulta: consulta ? { documentId: consulta.documentId, folio: consulta.folio, alergias: consulta.alergias ?? null } : null,
      listo: caso.listoParaOperarEn ? { en: caso.listoParaOperarEn, por: caso.listoParaOperarPor ? nombreDeUsuario(caso.listoParaOperarPor) : null } : null,
      faltanParaListo: faltan,
      puedeConfirmar: esSuCirujano(a, caso),
      avisoListo: !caso.listoParaOperarEn && avisoListo ? { texto: avisoListo.texto, en: avisoListo.createdAt } : null,
    };
  }

  return {
    // ── Perfil ───────────────────────────────────────────────────────────────────────────

    async miPerfil(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.doctor) {
        ctx.body = { data: { perfil: null, especialidad: null, corregido: false, equipo: true } };
        return;
      }
      ctx.body = { data: { ...(await perfilDelDoctor(a.doctor.documentId, a.userId)), equipo: a.equipo } };
    },

    /** Dirección corrige el perfil que sale de la especialidad (null = volver al de la especialidad). */
    async corregirPerfil(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.direccion && !a.direccionMedica) return ctx.forbidden("Solo dirección corrige el perfil.");
      const doctor = String(ctx.params.doctor ?? "");
      if (!ID.test(doctor) || !(await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctor }, select: ["id"] }))) return ctx.notFound("Doctor no encontrado.");
      const perfil = ctx.request.body?.data?.perfil ?? null;
      if (perfil !== null && !PERFILES.includes(perfil)) return ctx.badRequest("Perfil: general, especialista o cirujano.");
      const ajustes = await strapi.documents(AJUSTES).findFirst();
      const actual = { ...(ajustes?.perfilesMedicos ?? {}) };
      const antes = actual[doctor] ?? null;
      if (perfil) actual[doctor] = perfil;
      else delete actual[doctor];
      if (ajustes) await strapi.documents(AJUSTES).update({ documentId: ajustes.documentId, data: { perfilesMedicos: actual } as any });
      else await strapi.documents(AJUSTES).create({ data: { perfilesMedicos: actual } as any });
      await bitacora(a.userId, null, `Configuración · Perfiles: ${doctor} de ${antes ?? "su especialidad"} a ${perfil ?? "su especialidad"}`, { perfil: { de: antes, a: perfil } }, `perfil:${doctor}`);
      ctx.body = { data: await perfilDelDoctor(doctor) };
    },

    // ── Plantilla del procedimiento ──────────────────────────────────────────────────────

    async verPlantilla(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const servicio = await servicioPorSlugOId(ctx.params.servicio);
      if (!servicio) return ctx.notFound("Cirugía no encontrada.");
      const p = await plantilla(servicio);
      if (!p) return ctx.notFound("Esta cirugía aún no tiene plantilla de Lymbika.");
      const [f] = await strapi.documents(UID).findMany({ filters: { documentId: p.documentId } as any, populate: POP_FICHA as any, limit: 1 });
      ctx.body = { data: vistaFicha(f, a) };
    },

    /** Contenido del protocolo: lo configura y aprueba dirección médica. */
    async aprobarProtocolo(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.direccionMedica) return ctx.forbidden("El contenido del protocolo lo aprueba dirección médica.");
      const servicio = await servicioPorSlugOId(ctx.params.servicio);
      const p = servicio ? await plantilla(servicio) : null;
      if (!p) return ctx.notFound("Plantilla no encontrada.");
      const body = ctx.request.body?.data ?? {};
      const contenido = listaTxt(body.contenido, 160, 40);
      if (!contenido.length) return ctx.badRequest("Escribe el contenido del protocolo (una línea por estudio).");
      const reqs: Requisito[] = (p.requisitos ?? []).map((r: Requisito) =>
        r.clave === body.clave && r.tipo === "protocolo" ? { ...r, contenido, contenidoAprobadoPor: a.nombre, contenidoAprobadoEn: new Date().toISOString() } : r,
      );
      if (!reqs.some((r) => r.clave === body.clave && r.tipo === "protocolo")) return ctx.badRequest("Ese requisito no es un protocolo de la plantilla.");
      await strapi.documents(UID).update({ documentId: p.documentId, data: { requisitos: reqs } as any });
      await bitacora(a.userId, null, `Plantilla ${p.nombre}: protocolo aprobado por dirección médica`, { clave: body.clave, contenido }, `protocolo:${p.documentId}`);
      ctx.body = { data: reqs.find((r) => r.clave === body.clave) };
    },

    // ── Paquetes del médico ──────────────────────────────────────────────────────────────

    /**
     * Para el paso 1: las cirugías con plantilla y, por cada una, los precios publicados del
     * médico (para no capturarlos otra vez) y los de Lymbika sin médico.
     */
    async opciones(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.equipo && !(await esCirujano(a))) return ctx.forbidden("Los paquetes completos son para cirujanos.");
      const out = [];
      for (const pl of PLANTILLAS) {
        const servicio = await servicioPorSlugOId(pl.servicio);
        if (!servicio) continue;
        const rates = await strapi.documents(RATE).findMany({
          filters: { medical_service: { documentId: servicio.documentId } } as any,
          fields: ["documentId", "price", "package_label"] as any,
          populate: { doctor: { fields: ["documentId", "doctorName"] }, items: true } as any,
          limit: 50,
        });
        const fichas = await strapi.documents(UID).findMany({ filters: { serviceRate: { documentId: { $in: rates.map((r: any) => r.documentId) } } } as any, fields: ["documentId", "estado"] as any, populate: { serviceRate: { fields: ["documentId"] } } as any, limit: 100 });
        out.push({
          cirugia: { documentId: servicio.documentId, nombre: servicio.name, slug: servicio.slug, plantilla: pl.nombre },
          precios: rates
            .filter((r: any) => a.equipo || !r.doctor || r.doctor.documentId === a.doctor?.documentId)
            .map((r: any) => ({
              documentId: r.documentId,
              precio: r.price != null ? Number(r.price) : null,
              paquete: r.package_label ?? null,
              medico: r.doctor?.doctorName ?? null,
              deLymbika: !r.doctor,
              suyo: Boolean(r.doctor && r.doctor.documentId === a.doctor?.documentId),
              conceptos: (r.items ?? []).map((i: any) => i.text).filter(Boolean),
              ficha: fichas.find((f: any) => f.serviceRate?.documentId === r.documentId)?.documentId ?? null,
            })),
        });
      }
      ctx.body = { data: out };
    },

    async mios(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const filtros: any = { esPlantilla: false };
      if (!a.equipo) {
        if (!(await esCirujano(a))) return ctx.forbidden("Los paquetes completos son para cirujanos.");
        filtros.doctor = { documentId: a.doctor!.documentId };
      } else if (ctx.query?.estado) filtros.estado = String(ctx.query.estado);
      const filas = await strapi.documents(UID).findMany({ filters: filtros, populate: POP_FICHA as any, sort: ["updatedAt:desc"], limit: 100 });
      ctx.body = { data: filas.map((f: any) => vistaFicha(f, a)) };
    },

    async ver(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const f = await fichaVisible(a, ctx.params.id);
      if (!f) return ctx.notFound("Paquete no encontrado.");
      if (!a.equipo && !f.esPlantilla && !(await esCirujano(a))) return ctx.forbidden("Los paquetes completos son para cirujanos.");
      ctx.body = { data: vistaFicha(f, a) };
    },

    /**
     * Paso 1: el cirujano elige la cirugía. Con un precio suyo publicado, la ficha es de ese
     * service-rate (una por service-rate). Sin precio suyo, es un paquete nuevo que parte de la
     * plantilla de Lymbika y guarda sus datos aquí hasta aprobarse.
     */
    async crear(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const cirujano = await esCirujano(a);
      if (!cirujano && !a.equipo) return ctx.forbidden("Los paquetes completos son para cirujanos.");
      const body = ctx.request.body?.data ?? {};
      const servicio = await servicioPorSlugOId(body.cirugia);
      if (!servicio) return ctx.badRequest("Elige la cirugía.");
      const p = await plantilla(servicio);
      if (!p) return ctx.badRequest("Esta cirugía aún no tiene plantilla de Lymbika.");
      let rate: any = null;
      if (body.precio) {
        rate = await strapi.db.query(RATE).findOne({ where: { documentId: String(body.precio), medical_service: { documentId: servicio.documentId } }, select: ["documentId", "package_label"], populate: { doctor: { select: ["documentId"] }, items: { select: ["text"] } } });
        if (!rate) return ctx.badRequest("Ese precio no es de esta cirugía.");
        if (!a.equipo && rate.doctor?.documentId !== a.doctor!.documentId) rate = null; // el de Lymbika solo sirve de punto de partida
      }
      if (rate) {
        const [previa] = await strapi.documents(UID).findMany({ filters: { serviceRate: { documentId: rate.documentId } } as any, populate: POP_FICHA as any, limit: 1 });
        if (previa) {
          ctx.body = { data: vistaFicha(previa, a) };
          return;
        }
      }
      const hospitales = await strapi.db.query("api::hospital.hospital").findMany({ select: ["documentId", "hospitalName"], limit: 200 });
      const propuestos = proponerHospitales((rate?.items ?? []).map((i: any) => i.text), (servicio.hospitals ?? []).map((h: any) => h.hospitalName), rate ? [] : (p.hospitales ?? []).map((h: any) => h.nombre), hospitales);
      const doctorId = a.doctor && !a.doctor.asistente ? a.doctor.documentId : (typeof body.doctor === "string" && ID.test(body.doctor) ? body.doctor : null);
      const f = await strapi.documents(UID).create({
        data: {
          esPlantilla: false,
          medicalService: servicio.documentId,
          plantilla: p.documentId,
          ...(rate ? { serviceRate: rate.documentId } : { nuevo: { nombre: txt(body.nombre, 160) || servicio.name, incluye: [], noIncluye: [] } }),
          ...(doctorId ? { doctor: doctorId } : {}),
          autor: a.userId,
          estado: "borrador",
          requisitos: { agregar: [], quitar: [] },
          hospitales: propuestos,
        } as any,
      });
      const [completa] = await strapi.documents(UID).findMany({ filters: { documentId: f.documentId } as any, populate: POP_FICHA as any, limit: 1 });
      ctx.body = { data: vistaFicha(completa, a) };
    },

    /**
     * Pasos 2 a 5 (hospitales, lo que siempre pide, honorarios, equipo) y lo que agrega Lymbika
     * (insumos, costos, precio). El médico no toca costos de Lymbika; Lymbika no toca honorarios.
     */
    async guardar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const f = await fichaVisible(a, ctx.params.id);
      if (!f || f.esPlantilla) return ctx.notFound("Paquete no encontrado.");
      const esDueno = Boolean(a.doctor && !a.doctor.asistente && f.doctor?.documentId === a.doctor.documentId);
      if (!esDueno && !a.equipo) return ctx.forbidden("Solo el cirujano del paquete o el equipo.");
      if (esDueno && !["borrador", "rechazado"].includes(f.estado) && !a.equipo) return ctx.badRequest("El paquete ya está en revisión; espera la respuesta de dirección.");
      const b = ctx.request.body?.data ?? {};
      const datos: any = {};
      if (esDueno || a.equipo) {
        if (Array.isArray(b.hospitales)) {
          const fichas = await strapi.db.query("api::hospital.hospital").findMany({ select: ["documentId", "hospitalName"], limit: 200 });
          datos.hospitales = b.hospitales
            .slice(0, 10)
            .map((h: any) => {
              const ficha = fichas.find((x: any) => x.documentId === h?.hospital) ?? fichas.find((x: any) => x.hospitalName === h?.nombre);
              const nombre = ficha?.hospitalName ?? txt(h?.nombre, 120);
              if (!nombre) return null;
              // El médico elige; confirmar el enlace con el precio es del equipo.
              return { nombre, hospital: ficha?.documentId ?? null, estado: a.equipo && h?.estado === "confirmado" ? "confirmado" : "por_confirmar", fuente: a.equipo ? (h?.fuente ?? "medico") : "medico" };
            })
            .filter(Boolean);
        }
        if (b.requisitos && typeof b.requisitos === "object") {
          const base: Requisito[] = f.plantilla?.requisitos ?? [];
          const quitar = listaTxt(b.requisitos.quitar, 60, 20).filter((c) => base.some((r) => r.clave === c));
          datos.requisitos = { agregar: limpiarAgregados(b.requisitos.agregar), quitar };
        }
        if (Array.isArray(b.equipoQuirurgico))
          datos.equipoQuirurgico = b.equipoQuirurgico.slice(0, 12).map((x: any) => ({ rol: txt(x?.rol, 80), nombre: txt(x?.nombre, 120) || null })).filter((x: any) => x.rol);
        if (Array.isArray(b.seguimiento)) datos.seguimiento = listaTxt(b.seguimiento);
        if (b.nuevo && !f.serviceRate) datos.nuevo = { nombre: txt(b.nuevo.nombre, 160) || f.nuevo?.nombre || null, incluye: listaTxt(b.nuevo.incluye), noIncluye: listaTxt(b.nuevo.noIncluye) };
      }
      if (esDueno && "honorarios" in b) datos.honorarios = num(b.honorarios);
      if (a.equipo) {
        if (Array.isArray(b.equipoInsumos)) datos.equipoInsumos = listaTxt(b.equipoInsumos);
        if (b.costosLymbika && typeof b.costosLymbika === "object") datos.costosLymbika = { hospital: num(b.costosLymbika.hospital), insumos: num(b.costosLymbika.insumos), otros: num(b.costosLymbika.otros) };
        if ("precioPropuesto" in b) datos.precioPropuesto = num(b.precioPropuesto);
      } else if (Array.isArray(b.equipoInsumos)) datos.equipoInsumos = listaTxt(b.equipoInsumos); // lo que el médico pide; Lymbika le pone costo
      if (f.estado === "rechazado" && esDueno) datos.estado = "borrador";
      await strapi.documents(UID).update({ documentId: f.documentId, data: datos });
      const [nuevo] = await strapi.documents(UID).findMany({ filters: { documentId: f.documentId } as any, populate: POP_FICHA as any, limit: 1 });
      const vista: any = vistaFicha(nuevo, a);
      // Costos que no cuadran con el precio publicado: decisión de dirección, nunca un cambio de precio.
      if (nuevo.serviceRate && vista.cuadre?.aviso) await avisarPrecio(nuevo, vista.cuadre.aviso, a.userId);
      ctx.body = { data: vista };
    },

    /** El cirujano lo manda: Lymbika agrega hospital, insumos y precio, y dirección aprueba. */
    async enviar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const f = await fichaVisible(a, ctx.params.id);
      if (!f || f.esPlantilla) return ctx.notFound("Paquete no encontrado.");
      if (!["borrador", "rechazado"].includes(f.estado)) return ctx.badRequest("Ya se envió.");
      if (!(f.hospitales ?? []).length) return ctx.badRequest("Elige al menos un hospital.");
      await strapi.documents(UID).update({ documentId: f.documentId, data: { estado: "en_revision", enviadoEn: new Date().toISOString(), motivoRechazo: null } as any });
      const hoy = hoyLocal();
      const nombre = f.nuevo?.nombre ?? f.serviceRate?.package_label ?? f.medicalService?.name ?? "paquete";
      const tarea = await crearTareaServidor(
        strapi,
        {
          titulo: `Paquete de ${f.doctor?.doctorName ?? "médico"}: ${nombre}. Agregar hospital, insumos y precio, y pasar a dirección`.slice(0, 200),
          tipo: "cotizacion",
          vencimiento: sumarDias(hoy, 3),
          origen: "medico",
          motivo: `Hospitales: ${(f.hospitales ?? []).map((h: any) => h.nombre).join(", ")}. Los honorarios están en la ficha interna.`,
          opKey: `paquete:${f.documentId}:lymbika:${f.enviadoEn ? Date.parse(f.enviadoEn) : 0}`.slice(0, 200),
          autorId: a.userId,
        },
        await contextoDeAsignacion(strapi, hoy),
      );
      ctx.body = { data: { estado: "en_revision", tarea: tarea?.documentId ?? null } };
    },

    /**
     * Dirección aprueba o rechaza. Aprobar un paquete nuevo crea su service-rate (el paciente ve
     * solo el total). Un precio publicado solo cambia con `cambiarPrecio: true` de dirección y queda
     * en bitácora.
     */
    async aprobar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.direccion) return ctx.forbidden("Solo dirección aprueba paquetes.");
      const f = await fichaVisible(a, ctx.params.id);
      if (!f || f.esPlantilla) return ctx.notFound("Paquete no encontrado.");
      if (f.estado !== "en_revision") return ctx.badRequest("El paquete no está en revisión.");
      const b = ctx.request.body?.data ?? {};
      if (b.aprobar === false) {
        const motivo = txt(b.motivo, 500);
        if (!motivo) return ctx.badRequest("Escribe por qué no se aprueba.");
        await strapi.documents(UID).update({ documentId: f.documentId, data: { estado: "rechazado", motivoRechazo: motivo } as any });
        ctx.body = { data: { estado: "rechazado" } };
        return;
      }
      const precioPropuesto = f.precioPropuesto != null ? Number(f.precioPropuesto) : null;
      let rateId = f.serviceRate?.documentId ?? null;
      let precioCambio: { de: number | null; a: number } | null = null;
      if (!rateId) {
        if (precioPropuesto == null) return ctx.badRequest("Falta el precio que pone Lymbika.");
        const h = (f.hospitales ?? [])[0];
        const r = await strapi.documents(RATE).create({
          data: {
            medical_service: f.medicalService?.documentId,
            ...(f.doctor?.documentId ? { doctor: f.doctor.documentId } : {}),
            price: precioPropuesto,
            package_label: f.nuevo?.nombre ?? null,
            requiereCirugia: true,
            items: [...(h ? [{ text: `Paciente ${h.nombre}` }] : []), ...(f.nuevo?.incluye ?? []).map((t: string) => ({ text: t }))],
            noIncluye: (f.nuevo?.noIncluye ?? []).map((t: string) => ({ text: t })),
          } as any,
        });
        rateId = r.documentId;
        await bitacora(a.userId, null, `Paquetes: dirección aprobó «${f.nuevo?.nombre ?? "paquete nuevo"}» y se publicó a $${precioPropuesto.toLocaleString("es-MX")}`, { serviceRate: rateId, precio: precioPropuesto }, `paquete:publicado:${f.documentId}`);
      } else if (b.cambiarPrecio === true && precioPropuesto != null && precioPropuesto !== Number(f.serviceRate.price)) {
        precioCambio = { de: f.serviceRate.price != null ? Number(f.serviceRate.price) : null, a: precioPropuesto };
        await strapi.documents(RATE).update({ documentId: rateId, data: { price: precioPropuesto } as any });
        await bitacora(a.userId, null, `Paquetes: dirección cambió el precio publicado de ${f.serviceRate.package_label ?? f.medicalService?.name ?? rateId} de $${precioCambio.de?.toLocaleString("es-MX") ?? "sin precio"} a $${precioPropuesto.toLocaleString("es-MX")}`, { serviceRate: rateId, precio: precioCambio }, `paquete:precio:${rateId}`);
      }
      await strapi.documents(UID).update({ documentId: f.documentId, data: { estado: "aprobado", serviceRate: rateId, aprobadoPor: a.userId, aprobadoEn: new Date().toISOString(), motivoRechazo: null } as any });
      ctx.body = { data: { estado: "aprobado", serviceRate: rateId, precioCambio } };
    },

    // ── Caso ─────────────────────────────────────────────────────────────────────────────

    async verCaso(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      ctx.body = { data: await vistaCaso(caso, a) };
    },

    /** Paquete del caso (el mismo service-rate de la cotización y la landing), hospital y fecha de nacimiento. */
    async guardarCaso(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      const b = ctx.request.body?.data ?? {};
      const datos: any = {};
      const cambios: string[] = [];
      if ("fechaNacimiento" in b) {
        if (b.fechaNacimiento !== null && !(typeof b.fechaNacimiento === "string" && FECHA.test(b.fechaNacimiento) && edadEn(b.fechaNacimiento, hoyLocal()) != null)) return ctx.badRequest("Fecha de nacimiento no válida.");
        if ((caso.fechaNacimiento ?? null) !== (b.fechaNacimiento ?? null)) {
          datos.fechaNacimiento = b.fechaNacimiento;
          cambios.push("cambió la fecha de nacimiento");
        }
      }
      if ("paquete" in b) {
        const rate = b.paquete ? await strapi.db.query(RATE).findOne({ where: { documentId: String(b.paquete) }, select: ["id", "documentId"], populate: { medical_service: { select: ["type"] } } }) : null;
        if (b.paquete && (!rate || rate.medical_service?.type !== "procedure")) return ctx.badRequest("Ese precio no es un paquete de cirugía.");
        if ((caso.paqueteCirugia?.documentId ?? null) !== (rate?.documentId ?? null)) {
          datos.paqueteCirugia = rate?.id ?? null;
          cambios.push("cambió el paquete");
        }
      }
      if ("hospital" in b) {
        const h = b.hospital ? await strapi.db.query("api::hospital.hospital").findOne({ where: { documentId: String(b.hospital) }, select: ["id", "documentId"] }) : null;
        if (b.hospital && !h) return ctx.badRequest("Hospital no encontrado.");
        if ((caso.hospital?.documentId ?? null) !== (h?.documentId ?? null)) {
          datos.hospital = h?.id ?? null;
          cambios.push("cambió el hospital");
        }
      }
      if (Object.keys(datos).length) {
        await strapi.db.query(CASE).update({ where: { id: caso.id }, data: datos });
        await quitarListo(caso, cambios.join(", "), a.userId);
      }
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
    },

    /**
     * Estado de un requisito: Falta, Pedido, Recibido, Revisado (solo el cirujano) o No aplica (con
     * motivo y autor), con responsable y fecha. `pedir: true` = el médico lo pide aunque por edad no
     * tocara.
     */
    async requisito(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      const { requisitos } = await requisitosBase(caso);
      const r = requisitos.find((x) => x.clave === ctx.params.clave);
      if (!r) return ctx.notFound("Ese requisito no es del paquete.");
      const b = ctx.request.body?.data ?? {};
      const estado: EstadoRequisito | null = b.pedir === true ? "falta" : ["falta", "pedido", "recibido", "revisado", "no_aplica"].includes(b.estado) ? b.estado : null;
      if (!estado && !("responsable" in b) && !("fecha" in b)) return ctx.badRequest("Indica el estado, el responsable o la fecha.");
      if (estado === "revisado" && !esSuCirujano(a, caso) && !a.direccionMedica) return ctx.forbidden("Lo marca revisado el cirujano del caso.");
      const motivo = txt(b.motivo, 500);
      if (estado === "no_aplica" && !motivo) return ctx.badRequest("Escribe por qué no aplica.");
      if (b.fecha != null && !(typeof b.fecha === "string" && FECHA.test(b.fecha))) return ctx.badRequest("Fecha no válida.");
      let responsableId: number | null | undefined;
      if ("responsable" in b) {
        responsableId = b.responsable == null ? null : Number(b.responsable);
        if (responsableId != null && !(Number.isInteger(responsableId) && (await strapi.db.query(USER).findOne({ where: { id: responsableId }, select: ["id"] })))) return ctx.badRequest("Responsable no encontrado.");
      }
      const [previo] = await estudiosDelCaso(caso).then((l) => l.filter((x) => x.requisito === r.clave));
      const datos: any = {};
      if (estado) {
        const e = aEstudio(estado);
        datos.estado = e.estado;
        datos.revisadoEn = e.revisado ? new Date().toISOString() : null;
        datos.noAplicaMotivo = estado === "no_aplica" ? motivo : null;
        datos.noAplicaPor = estado === "no_aplica" ? a.userId : null;
        if (e.estado === "resultado_recibido" && !(previo?.estado === "resultado_recibido")) datos.fechaResultado = new Date().toISOString();
      }
      if (responsableId !== undefined) datos.responsable = responsableId;
      if ("fecha" in b) datos.fechaPrometida = b.fecha ?? null;
      const id = previo?.documentId ?? (await crearEstudio(caso, r)).documentId;
      await strapi.db.query(ESTUDIO).update({ where: { documentId: id }, data: datos });
      const antes = previo ? estadoDeEstudio(previo) : "falta";
      const cambio = b.pedir === true && !previo ? `el médico pidió ${r.nombre}` : estado && estado !== antes ? `${r.nombre} pasó de ${ETIQUETA[antes]} a ${ETIQUETA[estado]}` : null;
      if (cambio) await quitarListo(caso, cambio, a.userId);
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
    },

    /** «Que Lymbika lo consiga»: tarea con responsable y fecha, y el requisito pasa a Pedido. */
    async conseguir(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      const { requisitos } = await requisitosBase(caso);
      const r = requisitos.find((x) => x.clave === ctx.params.clave);
      if (!r) return ctx.notFound("Ese requisito no es del paquete.");
      const hoy = hoyLocal();
      const fecha = sumarDias(hoy, 2);
      const [previo] = (await estudiosDelCaso(caso)).filter((x) => x.requisito === r.clave);
      const estudioId = previo?.documentId ?? (await crearEstudio(caso, r)).documentId;
      const alta = await crearTareaServidor(
        strapi,
        {
          casoDocumentId: caso.documentId,
          titulo: `Conseguir ${r.nombre} de ${caso.caseNumber ?? "caso"} (requisito de cirugía)`.slice(0, 200),
          tipo: r.tipo === "valoracion" ? "cita_especialidad" : "estudio",
          vencimiento: fecha,
          prioridad: "alta",
          origen: "medico",
          motivo: `Lo pidió ${a.nombre} desde el paquete de cirugía.${r.contenido?.length ? ` Contenido: ${r.contenido.join(", ")}.` : ""}`.slice(0, 1000),
          estudioDocumentId: estudioId,
          opKey: `req:${caso.documentId}:${r.clave}:conseguir`,
          autorId: a.userId,
        },
        await contextoDeAsignacion(strapi, hoy),
      );
      await strapi.db.query(ESTUDIO).update({ where: { documentId: estudioId }, data: { estado: "solicitado", fechaPrometida: fecha, ...(alta?.responsableId ? { responsable: alta.responsableId } : {}) } });
      if (previo && previo.estado !== "solicitado") await quitarListo(caso, `${r.nombre} pasó a pedido`, a.userId);
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a), tarea: alta?.documentId ?? null };
    },

    /** Solo el cirujano del caso lo confirma, y solo con todo revisado o «no aplica». */
    async listo(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      if (!esSuCirujano(a, caso)) return ctx.forbidden("Solo el cirujano del caso confirma «Listo para operar».");
      const b = ctx.request.body?.data ?? {};
      if (b.confirmar === false) {
        await quitarListo(caso, "el médico lo quitó", a.userId);
      } else {
        const v = await vistaCaso(caso, a);
        if (v.faltanParaListo.length) return ctx.badRequest(`Aún falta: ${v.faltanParaListo.join("; ")}.`);
        await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { listoParaOperarEn: new Date().toISOString(), listoParaOperarPor: a.userId } });
        await bitacora(a.userId, caso.documentId, `${a.doctor!.doctorName} confirmó «Listo para operar».`, { listo: true }, `listo:${caso.documentId}`);
      }
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
    },

    /**
     * Documento de cirugía del caso (hoy: indicaciones médicas). Se guarda en la consulta del caso;
     * `firmar: true` solo el cirujano y queda «Listo». Sin formato autorizado del hospital no hay
     * impresión oficial: la pantalla dice «Falta formato».
     */
    async documento(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      const clave = String(ctx.params.clave ?? "");
      const { documentos } = await requisitosBase(caso);
      const d = (documentos as Array<{ clave: string; nombre: string }>).find((x) => x.clave === clave);
      if (!d) return ctx.notFound("Ese documento no es del paquete.");
      if (clave !== "indicaciones_medicas") return ctx.badRequest("Este documento espera el formato autorizado del hospital.");
      const b = ctx.request.body?.data ?? {};
      const firmar = b.firmar === true;
      if (firmar && !esSuCirujano(a, caso)) return ctx.forbidden("Firma el cirujano del caso.");
      if (!esSuCirujano(a, caso) && !a.equipo && !a.doctor?.asistente) return ctx.forbidden("Lo escribe el cirujano del caso.");
      const consulta = await consultaDelCaso(caso, true, a);
      if (!consulta) return ctx.conflict("No se pudo abrir la consulta del caso; intenta de nuevo.");
      const lista = Array.isArray(consulta.documentos) ? [...consulta.documentos] : [];
      const i = lista.findIndex((x: any) => x?.clave === clave);
      const previo = i >= 0 ? lista[i] : null;
      const datos = b.datos ? limpiarIndicaciones(b.datos) : limpiarIndicaciones(previo?.datos);
      const cambio = JSON.stringify(datos) !== JSON.stringify(previo?.datos ?? null);
      const ahora = new Date().toISOString();
      const doc = {
        tipo: clave,
        clave,
        titulo: d.nombre,
        texto: textoIndicaciones(datos) || d.nombre,
        datos,
        creadoEn: previo?.creadoEn ?? ahora,
        actualizadoEn: ahora,
        // Cambiar algo después de firmar quita la firma: hay que firmar otra vez.
        firmadoPor: firmar ? a.doctor!.doctorName : cambio ? null : (previo?.firmadoPor ?? null),
        firmadoEn: firmar ? ahora : cambio ? null : (previo?.firmadoEn ?? null),
      };
      if (i >= 0) lista[i] = doc;
      else lista.push(doc);
      await strapi.documents(CONSULTA).update({ documentId: consulta.documentId, data: { documentos: lista } as any });
      ctx.body = { data: { ...doc, estado: doc.firmadoEn ? "listo" : "borrador", avisos: avisosIndicaciones(datos, consulta.alergias) } };
    },
  };
};
