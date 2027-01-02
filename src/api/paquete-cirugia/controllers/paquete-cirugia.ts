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
  costosDe,
  porcentajesDe,
  porcentajesEfectivos,
  margenMinimoDe,
  rentabilidadDe,
  RENTABILIDAD_TEXTO,
  ROLES_COSTO as ROLES,
  renglonesPorHospital,
  participaRol,
  sinRespuestaDeEquipo,
  ROLES_COSTO,
  hospitalDeConceptos,
  type HospitalFicha,
  edadEn,
  estadoDeEstudio,
  formatoDe,
  impideListo,
  limpiarAgregados,
  perfilDeFuentes,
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
import { REVISADA as LISTA_MEDICAMENTOS_REVISADA } from "../utils/medicamentos";
import { notificarCirugia, type AvisoCirugia } from "../utils/notificar-cirugia";
import { cotizacionActual, cotizacionesDe, elegirOpcion, emitirCotizacion, sinElegir, type OpcionCotizada, nuevaVersion, versionActual, versionesDe } from "../utils/cotizacion";
import { TIPOS_AJUSTE, agregarAjuste, ajustesDe, quitarAjuste, requisitosExtra, type TipoAjuste } from "../utils/ajustes";
import { paquetesActivos } from "../utils/activo";
import { MAX_OPCIONES, MAX_TEXTO, faltanDe, hospitalDe, juntarNombres, limpiarHoja, mismoNombre, siguienteHabil, textoHoja } from "../utils/solicitud";
import { enFila } from "../../cita/utils/limites";
import { casoDelMedico } from "../../operacion/utils/coordinar";
import { elegirResponsable } from "../../operacion/utils/equipo";
import { diasHabiles } from "../../operacion/utils/reloj";

const UID = "api::paquete-cirugia.paquete-cirugia" as any;
const RATE = "api::service-rate.service-rate" as any;
const CASE = "api::case.case" as any;
const ESTUDIO = "api::estudio.estudio" as any;
const CONSULTA = "api::consulta.consulta" as any;
const USER = "plugin::users-permissions.user";
const AJUSTES = "api::operacion.ajuste-operacion" as any;
const ID = /^[a-z0-9]{20,32}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lo financiero, por separado (26-dic-2026). Dirección (`nivelEquipo: direccion`) tiene todo.
 * `user.verCostosPaquetes` (apagado por omisión, privado, solo lo cambia dirección y nunca desde el
 * perfil personal) solo deja capturar y consultar costos: márgenes, precios y publicación siguen
 * siendo de dirección. Un médico de la red nunca lo recibe.
 */
type Permisos = { capturarCostos: boolean; verCostos: boolean; verMargen: boolean; autorizarPrecios: boolean; publicar: boolean };

type Acceso = {
  userId: number;
  nombre: string;
  doctor: DoctorAsignado | null;
  /** Cuenta del equipo (sin ficha de doctor propia) o dirección. No da acceso a lo financiero. */
  equipo: boolean;
  direccion: boolean;
  direccionMedica: boolean;
  permisos: Permisos;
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
    // Desactivación controlada: las rutas desaparecen; los datos se quedan.
    if (!paquetesActivos()) {
      ctx.notFound("Los paquetes de cirugía están desactivados.");
      return null;
    }
    const [doctor, u] = await Promise.all([doctorDelUsuario(strapi, user.id), strapi.db.query(USER).findOne({ where: { id: user.id }, select: ["id", "nivelEquipo", "firstName", "lastName", "username", "verCostosPaquetes"] })]);
    const nivel = u?.nivelEquipo ?? null;
    const direccion = nivel === "direccion";
    const direccionMedica = nivel === "direccion_medica";
    const equipo = !doctor || direccion || direccionMedica;
    const autorizado = equipo && u?.verCostosPaquetes === true;
    const permisos: Permisos = { capturarCostos: direccion || autorizado, verCostos: direccion || autorizado, verMargen: direccion, autorizarPrecios: direccion, publicar: direccion };
    return { userId: user.id, nombre: nombreDeUsuario(u), doctor, equipo, direccion, direccionMedica, permisos };
  }

  /** Especialidad del médico: la de sus datos de receta o la de su ficha. */
  async function perfilDelDoctor(doctorDocumentId: string, userId?: number): Promise<{ perfil: Perfil; especialidad: string | null; corregido: boolean }> {
    const [doc, u, ajustes] = await Promise.all([
      strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctorDocumentId }, select: ["id"], populate: { services: { select: ["serviceName"] } } }),
      userId ? strapi.db.query(USER).findOne({ where: { id: userId }, select: ["membreteMedico"] }) : Promise.resolve(null),
      strapi.documents(AJUSTES).findFirst().catch(() => null),
    ]);
    const { perfil, especialidad } = perfilDeFuentes(u?.membreteMedico?.especialidad as string | undefined, (doc?.services ?? []).map((x: any) => x?.serviceName));
    const corregido = (ajustes?.perfilesMedicos ?? {})[doctorDocumentId];
    if (PERFILES.includes(corregido)) return { perfil: corregido, especialidad, corregido: true };
    return { perfil, especialidad, corregido: false };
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
    const base = plantillaDe(servicio.slug);
    if (p) {
      // Documentos que se agregaron a la plantilla del código después de guardarla: se suman, sin tocar los aprobados.
      const faltan = (base?.documentos ?? []).filter((d) => !(p.documentos ?? []).some((x: any) => x.clave === d.clave));
      if (!faltan.length) return p;
      return strapi.documents(UID).update({ documentId: p.documentId, data: { documentos: [...(p.documentos ?? []), ...faltan] } as any });
    }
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

  /** Precios publicados de los service-rate de la ficha (el suyo y los que se crearon por hospital). */
  async function preciosDe(f: any): Promise<Record<string, number | null>> {
    const ids = [...new Set([f.serviceRate?.documentId, ...(f.hospitales ?? []).map((h: any) => h.serviceRate)].filter(Boolean))];
    if (!ids.length) return {};
    const filas = await strapi.db.query(RATE).findMany({ where: { documentId: { $in: ids } }, select: ["documentId", "price"] });
    return Object.fromEntries(filas.map((r: any) => [r.documentId, r.price != null ? Number(r.price) : null]));
  }

  /**
   * Condiciones de la plantilla (campo privado: no sale en `populate`): porcentajes del equipo
   * (acuerdo del paquete > plantilla > referencia 30/20/10) y margen mínimo de dirección.
   */
  async function condicionesDeFicha(f: any) {
    const id = f.esPlantilla ? f.documentId : f.plantilla?.documentId;
    const fila = id ? await strapi.db.query(UID).findOne({ where: { documentId: id }, select: ["costosLymbika"] }) : null;
    const acuerdo = f.esPlantilla ? undefined : f.costosLymbika?.porcentajes;
    return { porcentajes: porcentajesEfectivos(acuerdo, fila?.costosLymbika?.porcentajes), margenMinimo: margenMinimoDe(fila?.costosLymbika?.margenMinimo) };
  }
  const porcentajesDeFicha = async (f: any) => (await condicionesDeFicha(f)).porcentajes;

  /** Renglones por hospital con su costo, total, margen y rentabilidad (ver `renglonesPorHospital`). */
  async function renglones(f: any) {
    const { porcentajes, margenMinimo } = await condicionesDeFicha(f);
    const versiones = f.costosLymbika?.versionesPrecio ?? {};
    return renglonesPorHospital({
      hospitales: (f.hospitales ?? []) as HospitalFicha[],
      honorarios: f.honorarios != null ? Number(f.honorarios) : null,
      porcentajes,
      equipoQuirurgico: f.equipoQuirurgico ?? [],
      costos: f.costosLymbika && typeof f.costosLymbika === "object" ? f.costosLymbika : null,
      precios: await preciosDe(f),
      margenMinimo,
      hoy: hoyLocal(),
    }).map((r) => ({ ...r, versionPrecio: r.serviceRate ? versionActual(versionesDe(versiones[r.nombre])) : null }));
  }

  /**
   * Lo que la pantalla ve: lo del service-rate se lee de ahí, no se copia. Costos, margen y
   * porcentajes solo el equipo; el cirujano ve sus honorarios y el total de cada hospital.
   */
  async function vistaFicha(f: any, a: Acceso) {
    const rate = f.serviceRate;
    const base: Requisito[] = f.esPlantilla ? (f.requisitos ?? []) : (f.plantilla?.requisitos ?? []);
    const requisitos = f.esPlantilla ? base : requisitosDelPaquete(base, f.requisitos as Diferencias);
    const precioActual = rate?.price != null ? Number(rate.price) : null;
    const esDueno = Boolean(a.doctor && f.doctor?.documentId === a.doctor.documentId && !a.doctor.asistente);
    const filas = f.esPlantilla ? [] : await renglones(f);
    const cond = a.equipo ? await condicionesDeFicha(f) : null;
    const faltanCostos = [...new Set(filas.flatMap((r) => r.faltan.map((x) => `${r.nombre}: ${x}`)))];
    const p = a.permisos;
    // Lo que ve quien no tiene permisos financieros: hospital, total publicado y si faltan costos.
    const publico = (r: any) => ({ nombre: r.nombre, estado: r.estado, aprobado: r.aprobado, total: r.precioActual ?? null, precioActual: r.precioActual, serviceRate: r.serviceRate, faltan: r.faltan });
    // Costos sin márgenes: rentabilidad solo si es por costos (incompletos o vencidos).
    const sinMargen = (r: any) => {
      const { margen, margenPct, perdida, minimoExigido, aviso, ...resto } = r;
      void margen, margenPct, perdida, minimoExigido, aviso;
      return { ...resto, rentabilidad: ["costos_incompletos", "costos_vencidos"].includes(r.rentabilidad) ? r.rentabilidad : null };
    };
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
      // El precio publicado no dice de qué hospital es: el equipo lo asigna antes de aprobar.
      precioSinHospital: Boolean(rate && !(f.hospitales ?? []).some((h: any) => h.serviceRate === rate.documentId)),
      nuevo: f.nuevo ?? null,
      hospitales: f.hospitales ?? f.plantilla?.hospitales ?? [],
      requisitos,
      diferencias: f.esPlantilla ? null : (f.requisitos ?? null),
      documentos: f.documentos ?? f.plantilla?.documentos ?? [],
      equipoQuirurgico: f.equipoQuirurgico ?? [],
      equipoInsumos: f.equipoInsumos ?? [],
      seguimiento: f.seguimiento ?? [],
      ...(a.equipo
        ? p.verCostos
          ? {
              honorarios: f.honorarios != null ? Number(f.honorarios) : null,
              renglones: p.verMargen ? filas : filas.map(sinMargen),
              porcentajes: cond!.porcentajes,
              ...(p.verMargen ? { margenMinimo: cond!.margenMinimo } : {}),
              faltanCostos,
            }
          : { renglones: filas.map(publico), faltanCostos }
        : esDueno
          ? {
              honorarios: f.honorarios != null ? Number(f.honorarios) : null,
              // Al cirujano: hospital, total y si ya se aprobó; sin costos de Lymbika ni margen.
              renglones: filas.map((r) => ({ nombre: r.nombre, estado: r.estado, aprobado: r.aprobado, total: r.total, precioActual: r.precioActual, serviceRate: r.serviceRate })),
            }
          : {}),
      enviadoEn: f.enviadoEn ?? null,
      aprobadoEn: f.aprobadoEn ?? null,
      motivoRechazo: f.motivoRechazo ?? null,
      permisos: a.equipo ? p : null,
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

  const pesosTxt = (n: number | null | undefined) => (n == null ? "sin precio" : `$${Math.round(n).toLocaleString("es-MX")}`);

  type Riesgo = { hospital: string; tipo: "perdida" | "margen_insuficiente"; perdida: number | null; margen: number | null; minimo: number | null };
  const textoRiesgo = (x: Riesgo) => (x.tipo === "perdida" ? `Pierdes ${pesosTxt(x.perdida)} en ${x.hospital}` : `Margen insuficiente en ${x.hospital}: ${pesosTxt(x.margen)} (mínimo ${pesosTxt(x.minimo)})`);

  /**
   * Pérdida o margen insuficiente: dirección solo sigue con una segunda confirmación y un motivo,
   * que quedan en la bitácora (`confirmarPerdida` + `motivoPerdida`, nombres de antes). Devuelve el
   * motivo o el error para la pantalla.
   */
  function confirmarRiesgo(b: any, riesgos: Riesgo[]): { motivo: string | null; error: string | null } {
    if (!riesgos.length) return { motivo: null, error: null };
    const motivo = txt(b?.motivoPerdida, 500);
    if (b?.confirmarPerdida !== true || !motivo || motivo.length < 5) {
      const pierde = riesgos.some((x) => x.tipo === "perdida");
      return { motivo: null, error: `${riesgos.map(textoRiesgo).join("; ")}. Confirma ${pierde ? "la pérdida" : "el margen"} y escribe el motivo.` };
    }
    return { motivo, error: null };
  }
  const riesgoDe = (r: any): Riesgo | null =>
    r.rentabilidad === "perdida" || r.rentabilidad === "margen_insuficiente" ? { hospital: r.nombre, tipo: r.rentabilidad, perdida: r.perdida, margen: r.margen, minimo: r.minimoExigido } : null;

  /** La tarea lleva la ruta de la pantalla de revisión; el panel del equipo la vuelve botón. */
  const rutaRevisar = (id: string) => `Abrir: /dashboard/asistente/paquetes/revisar/${id}`;

  /** Una decisión de dirección por ficha, hospital y aviso (si el aviso cambia, sale otra). */
  async function avisarPrecio(f: any, hospital: string, aviso: string, autorId: number) {
    try {
      const direccion = await strapi.db.query(USER).findOne({ where: { nivelEquipo: "direccion", blocked: { $ne: true } }, select: ["id"], orderBy: { id: "asc" } });
      const huella = [...aviso].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
      const nombre = f.serviceRate?.package_label ?? f.medicalService?.name ?? "paquete";
      await crearTareaServidor(
        strapi,
        {
          titulo: `Decisión de precio: ${nombre} en ${hospital}${f.doctor?.doctorName ? ` (${f.doctor.doctorName})` : ""}. ${aviso}`.slice(0, 200),
          tipo: "decision_direccion",
          origen: "medico",
          prioridad: "normal",
          vencimiento: sumarDias(hoyLocal(), 2),
          motivo: `${aviso} El precio publicado no cambia hasta que dirección lo apruebe en el paquete. ${rutaRevisar(f.documentId)}`,
          opKey: `paquete:${f.documentId}:precio:${hospital}:${huella}`.slice(0, 200),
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
      select: ["id", "documentId", "caseNumber", "fullName", "fechaNacimiento", "listoParaOperarEn", "estado", "cotizaciones", "ajustesPaquete", "solicitudCirugia", "nextAction"],
      populate: {
        paqueteCirugia: { select: ["documentId", "price", "package_label"], populate: { medical_service: { select: ["documentId", "slug", "name"] }, doctor: { select: ["documentId", "doctorName"] }, items: true, noIncluye: true } },
        hospital: { select: ["documentId", "hospitalName", "formatos"] },
        selected_doctor: { select: ["id", "documentId", "doctorName"] },
        listoParaOperarPor: { select: ["id", "firstName", "lastName", "username"] },
        medical_service: { select: ["id", "documentId", "slug", "name"] },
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
    // La ficha del precio del caso: la de ese service-rate o la que lo creó para un hospital.
    const ficha = rate
      ? ((await strapi.documents(UID).findMany({ filters: { esPlantilla: false, medicalService: { documentId: servicio.documentId } } as any, populate: { serviceRate: { fields: ["documentId"] } } as any, limit: 200 })) as any[]).find(
          (f) => f.serviceRate?.documentId === rate.documentId || (f.hospitales ?? []).some((h: any) => h.serviceRate === rate.documentId),
        ) ?? null
      : null;
    const base: Requisito[] = p?.requisitos ?? [];
    // Lo propio del paciente (ajustes del caso) se suma; la plantilla y el paquete no cambian.
    const extra = requisitosExtra(ajustesDe(caso.ajustesPaquete));
    return { requisitos: [...requisitosDelPaquete(base, ficha?.requisitos), ...extra], ficha: ficha ?? null, plantillaDoc: p, documentos: ficha?.documentos ?? p?.documentos ?? [] };
  }

  /** La ficha (no plantilla) a la que pertenece un service-rate: como su precio o el de uno de sus hospitales. */
  async function fichaDeRate(rateDocumentId: string, servicioDocumentId: string | null | undefined) {
    if (!servicioDocumentId) return null;
    const fichas = await strapi.documents(UID).findMany({ filters: { esPlantilla: false, medicalService: { documentId: servicioDocumentId } } as any, populate: { serviceRate: { fields: ["documentId"] }, doctor: { fields: ["documentId"] } } as any, limit: 200 });
    return (fichas as any[]).find((f) => f.serviceRate?.documentId === rateDocumentId || (f.hospitales ?? []).some((h: any) => h.serviceRate === rateDocumentId)) ?? null;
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
  const rate0 = (caso: any) => Boolean(caso?.paqueteCirugia?.documentId);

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
    const docs = (documentos as Array<{ clave: string; nombre: string; origen?: string; plantillaAprobadaEn?: string | null }>).map((d) => {
      const guardado = (Array.isArray(consulta?.documentos) ? consulta.documentos : []).find((x: any) => x?.clave === d.clave) ?? null;
      const f = caso.hospital ? formatoDe(formatos, d.clave) : { estado: "falta_formato" as const, formato: null };
      // Consentimiento y resumen clínico: plantilla de Lymbika que aprueba dirección médica; no del hospital.
      const deLymbika = d.origen === "lymbika";
      return {
        clave: d.clave,
        nombre: d.nombre,
        origen: deLymbika ? "lymbika" : "hospital",
        formato: deLymbika ? (d.plantillaAprobadaEn ? "autorizado" : "plantilla_pendiente") : caso.hospital ? f.estado : "sin_hospital",
        codigo: f.formato?.codigo ?? null,
        estado: guardado ? (guardado.firmadoEn ? "listo" : "borrador") : "falta",
        datos: guardado?.datos ?? null,
        firmadoPor: guardado?.firmadoPor ?? null,
        firmadoEn: guardado?.firmadoEn ?? null,
        avisos: d.clave === "indicaciones_medicas" && guardado?.datos ? avisosIndicaciones(limpiarIndicaciones(guardado.datos), consulta?.alergias) : [],
      };
    });
    const faltan = impideListo(reqs, Boolean(caso.fechaNacimiento));
    // Preparación administrativa: lo que el sistema identifica (nunca autoriza la cirugía).
    const pendientes = [...(rate0(caso) ? [] : ["Falta el paquete del caso"]), ...(caso.hospital ? [] : ["Falta el hospital"]), ...faltan];
    const rate = caso.paqueteCirugia;
    // Un precio por hospital: si el caso es en otro hospital que el del precio guardado, se muestra el
    // aprobado de ese hospital o se avisa. No se cambia el precio del caso.
    let total: number | null = rate?.price != null ? Number(rate.price) : null;
    const filas: HospitalFicha[] = ficha?.hospitales ?? [];
    let precioDe: string | null = filas.find((h) => h.serviceRate === rate?.documentId)?.nombre ?? null;
    let avisoPrecio: string | null = null;
    let rateDelCaso: string | null = rate?.documentId ?? null;
    const hospCaso: string | null = caso.hospital?.hospitalName ?? null;
    if (rate && hospCaso && precioDe && precioDe !== hospCaso) {
      const suya = filas.find((h) => h.nombre === hospCaso && h.serviceRate);
      if (suya) {
        total = (await preciosDe(ficha))[suya.serviceRate!] ?? null;
        precioDe = hospCaso;
        rateDelCaso = suya.serviceRate!;
      } else {
        avisoPrecio = `Este precio es de ${precioDe}; el caso es en ${hospCaso}, que aún no tiene precio aprobado.`;
        rateDelCaso = null;
      }
    }
    const precioVersion = precioDe ? versionActual(versionesDe(ficha?.costosLymbika?.versionesPrecio?.[precioDe])) : null;
    // Cotización emitida: congelada. Si el precio publicado cambió después, se dice sin tocarla.
    const cotizaciones = cotizacionesDe(caso.cotizaciones);
    const actualCot = cotizacionActual(cotizaciones, hoy);
    // Hospitales de su paquete con precio autorizado hoy: los que se pueden poner en un comparativo.
    const precios = ficha ? await preciosDe(ficha) : {};
    const hospitalesConPrecio = filas.filter((h) => h.serviceRate && precios[h.serviceRate] != null).map((h) => ({ nombre: h.nombre, precio: precios[h.serviceRate!] as number }));
    const cambiaron = sinElegir(actualCot) ? actualCot!.opciones!.filter((o) => o.serviceRate && hospitalesConPrecio.find((h) => h.nombre === o.hospital)?.precio !== o.importe) : [];
    const avisoCotizacion = sinElegir(actualCot)
      ? cambiaron.length && !actualCot!.vencida
        ? `La cotización v${actualCot!.version} se respeta hasta ${actualCot!.vigenteHasta}. Cambió el precio de hoy en ${juntarNombres(cambiaron.map((o) => o.hospital))}.`
        : null
      : actualCot && actualCot.serviceRate && !actualCot.vencida && (actualCot.hospital !== precioDe || actualCot.importe !== total)
        ? `La cotización v${actualCot.version} se respeta: ${pesosTxt(actualCot.importe)} en ${actualCot.hospital} hasta ${actualCot.vigenteHasta}. Hoy el precio ${precioDe ? `en ${precioDe} es ${pesosTxt(total)}` : "no está autorizado para este hospital"}.`
        : null;
    const ajustes = ajustesDe(caso.ajustesPaquete);
    const material = [...((ficha?.equipoInsumos ?? []) as string[]).map((n) => ({ nombre: n, delPaciente: false, clave: null as string | null })), ...ajustes.material.map((x) => ({ nombre: x.nombre, delPaciente: true, clave: x.clave }))];
    const equipoQ = [
      ...((ficha?.equipoQuirurgico ?? []) as Array<{ rol: string; participa?: boolean }>).filter((e) => e.participa !== false).map((e) => ({ nombre: e.rol, delPaciente: false, clave: null as string | null })),
      ...ajustes.equipo.map((x) => ({ nombre: x.nombre, delPaciente: true, clave: x.clave })),
    ];
    return {
      caso: { documentId: caso.documentId, folio: caso.caseNumber, paciente: caso.fullName, estado: caso.estado },
      fechaNacimiento: caso.fechaNacimiento ?? null,
      edad,
      // El paciente ve solo el total; aquí tampoco van honorarios ni costos.
      paquete: rate ? { documentId: rate.documentId, nombre: rate.package_label ?? rate.medical_service?.name ?? null, cirugia: rate.medical_service?.name ?? null, medico: rate.doctor?.doctorName ?? null, total, precioDe, precioVersion, avisoPrecio, fichaInterna: Boolean(ficha), serviceRateDelHospital: rateDelCaso } : null,
      // Cotización: la vigente (el médico ve solo esa) y, para el equipo, todas sus versiones.
      cotizacion: actualCot,
      cotizaciones: a.equipo ? [...cotizaciones].sort((x, y) => y.version - x.version) : null,
      avisoCotizacion,
      hospitalesConPrecio,
      puedeCotizar: a.equipo,
      puedeElegirOpcion: sinElegir(actualCot) && !actualCot!.vencida && (a.equipo || esSuCirujano(a, caso) || Boolean(a.doctor?.asistente)),
      // Lo propio del paciente: no cambia la plantilla ni el paquete.
      material,
      equipoQuirurgico: equipoQ,
      ajustes: { estudio: ajustes.estudio, material: ajustes.material, equipo: ajustes.equipo },
      puedeAjustar: a.equipo || esSuCirujano(a, caso) || Boolean(a.doctor?.asistente),
      hospital: caso.hospital ? { documentId: caso.hospital.documentId, nombre: caso.hospital.hospitalName } : null,
      // Lo que el cirujano dictó y mandó («Cuéntame la cirugía»), completo.
      // Montos que propuso el equipo y esperan a dirección.
      propuesta: a.equipo ? (caso.solicitudCirugia?.propuesta ?? null) : null,
      puedeAutorizar: a.permisos.autorizarPrecios,
      solicitud: caso.solicitudCirugia?.hoja ? { texto: caso.solicitudCirugia.texto, hoja: caso.solicitudCirugia.hoja, faltan: caso.solicitudCirugia.faltan ?? [], en: caso.solicitudCirugia.en, por: caso.solicitudCirugia.por } : null,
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
      // La lista de marcas y sustancias de los avisos aún no la revisa dirección médica.
      listaMedicamentosRevisada: LISTA_MEDICAMENTOS_REVISADA,
      consulta: consulta ? { documentId: consulta.documentId, folio: consulta.folio, alergias: consulta.alergias ?? null } : null,
      listo: caso.listoParaOperarEn ? { en: caso.listoParaOperarEn, por: caso.listoParaOperarPor ? nombreDeUsuario(caso.listoParaOperarPor) : null } : null,
      faltanParaListo: faltan,
      // Dos cosas distintas: la preparación administrativa la calcula el sistema; la autorización
      // clínica la da solo el cirujano del caso (nunca automática).
      preparacion: { completa: pendientes.length === 0, pendientes },
      autorizacionClinica: caso.listoParaOperarEn ? { en: caso.listoParaOperarEn, por: caso.listoParaOperarPor ? nombreDeUsuario(caso.listoParaOperarPor) : null } : null,
      puedeConfirmar: esSuCirujano(a, caso),
      avisoListo: !caso.listoParaOperarEn && avisoListo ? { texto: avisoListo.texto, en: avisoListo.createdAt } : null,
    };
  }

  /** Hospital del catálogo escrito a mano («star medica» = «Star Médica»); null si no está. */
  async function hospitalPorNombre(nombre: string): Promise<{ id: number; hospitalName: string } | null> {
    const plano = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
    const todos = await strapi.db.query("api::hospital.hospital").findMany({ select: ["id", "hospitalName"] });
    return todos.find((h: any) => h.hospitalName === nombre) ?? todos.find((h: any) => plano(h.hospitalName) === plano(nombre)) ?? null;
  }

  /** Lo que propuso el equipo y espera a dirección: montos por hospital, qué incluye y vigencia. */
  async function guardarPropuesta(a: Acceso, caso: any, precios: Array<{ hospital: string; importe: number }>, b: any) {
    const propuesta = { precios, incluye: listaTxt(b.incluye), vigenteHasta: txt(b.vigenteHasta, 10), por: a.nombre, en: new Date().toISOString() };
    await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { solicitudCirugia: { ...(caso.solicitudCirugia ?? {}), propuesta } } });
    const detalle = precios.map((p) => `${p.hospital} ${pesosTxt(p.importe)}`).join("; ");
    const direccion = await strapi.db.query(USER).findOne({ where: { nivelEquipo: "direccion", blocked: { $ne: true } }, select: ["id", "email", "firstName", "lastName", "username"], orderBy: { id: "asc" } });
    const hoy = hoyLocal();
    const vence = siguienteHabil(hoy, diasHabiles());
    await crearTareaServidor(
      strapi,
      {
        casoDocumentId: caso.documentId,
        titulo: `Autorizar cotización de ${caso.fullName ?? caso.caseNumber}: ${detalle}`.slice(0, 200),
        tipo: "decision_direccion",
        origen: "manual",
        prioridad: "alta",
        vencimiento: vence,
        motivo: `${a.nombre} propuso: ${detalle}. Ábrelo, revisa los montos y toca «Autorizar y cotizar». Abrir: /dashboard/asistente/cirugia/${caso.documentId}`.slice(0, 1000),
        opKey: `cirugia:autorizar:${caso.documentId}:${Date.now()}`,
        responsableFijoId: direccion?.id ?? null,
        autorId: a.userId,
        minutos: 5,
      },
      await contextoDeAsignacion(strapi, hoy),
    );
    await bitacora(a.userId, caso.documentId, `${a.nombre} propuso la cotización: ${detalle}. Falta que dirección la autorice.`, { propuesta: { precios } }, `cotizacion-propuesta:${caso.documentId}`);
    void notificarCirugia(strapi, { evento: "por_autorizar", caso: caso.documentId, folio: caso.caseNumber ?? null, paciente: caso.fullName ?? null, doctorId: null, doctor: a.nombre, hospitales: detalle, responsable: direccion ? { nombre: nombreDeUsuario(direccion), correo: direccion.email ?? null } : null, vence });
  }

  /** Ya se cotizó: se cierran los pendientes de cotizar y de autorizar de este caso. */
  async function cerrarPendientesDeCotizar(caso: any, version: number, por: string) {
    // Se buscan primero: un updateMany que filtra por la relación del caso no lo admite Strapi.
    const TAREA = "api::tarea.tarea";
    const abiertas = await strapi.db.query(TAREA).findMany({
      where: { caso: { id: caso.id }, estado: { $in: ["pendiente", "en_curso", "bloqueada"] }, $or: [{ opKey: { $startsWith: "cirugia:cotizar:" } }, { opKey: { $startsWith: "cirugia:autorizar:" } }] },
      select: ["id"],
    });
    for (const t of abiertas) await strapi.db.query(TAREA).update({ where: { id: t.id }, data: { estado: "hecha", completadaEn: new Date().toISOString(), evidencia: `Cotización v${version} emitida por ${por}.` } });
  }

  /**
   * Una cotización con 1 a 4 hospitales. Con paquete, el precio es el autorizado. Sin paquete (o con
   * otro monto) se escribe a mano: solo dirección lo emite; lo que escribe el resto del equipo queda
   * como propuesta y le llega a dirección para autorizarlo de un toque.
   */
  async function cotizarOpciones(ctx: any, a: Acceso, caso: any, filas: Array<{ hospital: string; importe: number | null }>) {
    const b = ctx.request.body?.data ?? {};
    if (!filas.length || filas.length > MAX_OPCIONES) return ctx.badRequest(`Elige de 1 a ${MAX_OPCIONES} hospitales.`);
    if (new Set(filas.map((f) => f.hospital)).size !== filas.length) return ctx.badRequest("Hay un hospital repetido.");
    const ficha = caso.paqueteCirugia ? await fichaDeRate(caso.paqueteCirugia.documentId, caso.paqueteCirugia.medical_service?.documentId) : null;
    const opciones: OpcionCotizada[] = [];
    let base: any = null;
    const textos = (x: any) => (x ?? []).map((i: any) => i.text).filter(Boolean);
    for (const { hospital: nombre, importe } of filas) {
      const fila = (ficha?.hospitales ?? []).find((h: any) => h.nombre === nombre && h.serviceRate);
      const rate = fila
        ? await strapi.db.query(RATE).findOne({ where: { documentId: fila.serviceRate }, select: ["documentId", "price", "package_label"], populate: { items: true, noIncluye: true, medical_service: { select: ["name"] }, doctor: { select: ["doctorName"] } } })
        : null;
      const autorizado = rate && Number(rate.price) > 0 && (importe == null || importe === Number(rate.price));
      if (autorizado) {
        base = base ?? rate;
        opciones.push({ hospital: nombre, serviceRate: rate.documentId, importe: Number(rate.price), conceptos: textos(rate.items), noIncluye: textos(rate.noIncluye), precioVersion: versionActual(versionesDe(ficha?.costosLymbika?.versionesPrecio?.[nombre])) });
      } else if (importe == null) return ctx.badRequest(`${nombre} no tiene precio autorizado en este paquete.`);
      else if (!(importe > 0)) return ctx.badRequest(`Escribe el precio de ${nombre}.`);
      else opciones.push({ hospital: nombre, serviceRate: null, importe, conceptos: listaTxt(b.incluye), noIncluye: [], precioVersion: 0 });
    }
    const aMano = opciones.some((o) => !o.serviceRate);
    if (aMano && !a.permisos.autorizarPrecios) {
      const vigente = txt(b.vigenteHasta, 10);
      if (!FECHA.test(vigente) || vigente < hoyLocal()) return ctx.badRequest("Escribe hasta cuándo vale la cotización (hoy o después).");
      await guardarPropuesta(a, caso, opciones.map(({ hospital, importe }) => ({ hospital, importe })), b);
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
      return;
    }
    const menor = [...opciones].sort((x, y) => x.importe - y.importe)[0];
    const r = emitirCotizacion(
      cotizacionesDe(caso.cotizaciones),
      {
        emitidaEn: new Date().toISOString(),
        emitidaPor: a.nombre,
        serviceRate: menor.serviceRate,
        paquete: base?.package_label ?? null,
        cirugia: base?.medical_service?.name ?? caso.solicitudCirugia?.hoja?.cirugia ?? caso.medical_service?.name ?? null,
        cirujano: base?.doctor?.doctorName ?? caso.selected_doctor?.doctorName ?? null,
        hospital: juntarNombres(opciones.map((o) => o.hospital)),
        conceptos: menor.conceptos,
        noIncluye: menor.noIncluye,
        importe: menor.importe,
        vigenteHasta: txt(b.vigenteHasta, 10),
        precioVersion: menor.precioVersion,
        ...(opciones.length > 1 ? { opciones } : {}),
      },
      txt(b.motivo, 500) || null,
      hoyLocal(),
    );
    if ("error" in r) return ctx.badRequest(r.error);
    const { propuesta: _, ...solicitud } = caso.solicitudCirugia ?? {};
    // Con una sola opción y sin hospital en el caso, queda ese: no hay nada que elegir.
    const unico = opciones.length === 1 && !caso.hospital ? await hospitalPorNombre(opciones[0].hospital) : null;
    await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { cotizaciones: r.lista, quoteAmount: r.nueva.importe, quoteValidUntil: r.nueva.vigenteHasta, ...(caso.solicitudCirugia?.propuesta ? { solicitudCirugia: solicitud } : {}), ...(unico ? { hospital: unico.id } : {}) } });
    await cerrarPendientesDeCotizar(caso, r.nueva.version, a.nombre);
    void notificarCirugia(strapi, { evento: "cotizada", caso: caso.documentId, folio: caso.caseNumber ?? null, paciente: caso.fullName ?? null, doctorId: caso.selected_doctor?.documentId ?? null, doctor: a.nombre, hospitales: r.nueva.hospital, responsable: null, vence: null });
    const detalle = opciones.map((o) => `${o.hospital} ${pesosTxt(o.importe)}`).join("; ");
    await bitacora(a.userId, caso.documentId, `Cotización v${r.nueva.version} emitida${aMano ? " con precio escrito a mano y autorizado por dirección" : ""}: ${detalle}. Vigente hasta ${r.nueva.vigenteHasta}${r.nueva.motivo ? `; motivo: ${r.nueva.motivo}` : ""}`, { cotizacion: { version: r.nueva.version, opciones: opciones.map(({ hospital, importe, precioVersion }) => ({ hospital, importe, precioVersion })), vigenteHasta: r.nueva.vigenteHasta } }, `cotizacion:${caso.documentId}:${r.nueva.version}`);
    ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
  }

  /** % del equipo desde el cuerpo: número 0–100, null (sin porcentaje) o «referencia» (vuelve a 30/20/10). */
  function leerPorcentajes(b: any, previo: unknown): { valor: Record<string, number | null> } | { error: string } {
    const valor: Record<string, number | null> = previo && typeof previo === "object" ? { ...(previo as any) } : {};
    for (const { clave } of ROLES) {
      if (!(clave in b)) continue;
      if (b[clave] === "referencia") {
        delete valor[clave];
        continue;
      }
      const v = b[clave] === null || b[clave] === "" ? null : Number(b[clave]);
      if (v !== null && !(Number.isFinite(v) && v >= 0 && v <= 100)) return { error: "Porcentaje entre 0 y 100." };
      valor[clave] = v;
    }
    return { valor };
  }

  /** Margen mínimo desde el cuerpo (`margenMinimoPesos`, `margenMinimoPorcentaje`); null lo quita. */
  function leerMargenMinimo(b: any, previo: unknown): { valor: { pesos: number | null; porcentaje: number | null } } | { error: string } {
    const valor = { ...margenMinimoDe(previo) };
    if ("margenMinimoPesos" in b) {
      const v = b.margenMinimoPesos === null || b.margenMinimoPesos === "" ? null : num(b.margenMinimoPesos);
      if (b.margenMinimoPesos !== null && b.margenMinimoPesos !== "" && v == null) return { error: "Margen mínimo en pesos no válido." };
      valor.pesos = v;
    }
    if ("margenMinimoPorcentaje" in b) {
      const v = b.margenMinimoPorcentaje === null || b.margenMinimoPorcentaje === "" ? null : Number(b.margenMinimoPorcentaje);
      if (v !== null && !(Number.isFinite(v) && v >= 0 && v < 100)) return { error: "Margen mínimo en % entre 0 y 99." };
      valor.porcentaje = v;
    }
    return { valor };
  }

  return {
    // ── Perfil ───────────────────────────────────────────────────────────────────────────

    async miPerfil(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.doctor) {
        ctx.body = { data: { perfil: null, especialidad: null, corregido: false, equipo: true, direccion: a.direccion, direccionMedica: a.direccionMedica } };
        return;
      }
      ctx.body = { data: { ...(await perfilDelDoctor(a.doctor.documentId, a.userId)), equipo: a.equipo, direccion: a.direccion, direccionMedica: a.direccionMedica } };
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
      ctx.body = { data: await vistaFicha(f, a) };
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
        const fichas = await strapi.documents(UID).findMany({ filters: { esPlantilla: false, medicalService: { documentId: servicio.documentId } } as any, fields: ["documentId", "estado", "hospitales"] as any, populate: { serviceRate: { fields: ["documentId"] } } as any, limit: 200 });
        const fichaDe = (rateId: string) => fichas.find((f: any) => f.serviceRate?.documentId === rateId || (f.hospitales ?? []).some((h: any) => h.serviceRate === rateId))?.documentId ?? null;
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
              ficha: fichaDe(r.documentId),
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
      ctx.body = { data: await Promise.all(filas.map((f: any) => vistaFicha(f, a))) };
    },

    async ver(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const f = await fichaVisible(a, ctx.params.id);
      if (!f) return ctx.notFound("Paquete no encontrado.");
      if (!a.equipo && !f.esPlantilla && !(await esCirujano(a))) return ctx.forbidden("Los paquetes completos son para cirujanos.");
      ctx.body = { data: await vistaFicha(f, a) };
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
        // Una ficha por precio: la de ese service-rate o la que lo creó para un hospital.
        const delServicio = await strapi.documents(UID).findMany({ filters: { esPlantilla: false, medicalService: { documentId: servicio.documentId } } as any, populate: POP_FICHA as any, limit: 200 });
        const previa = delServicio.find((f: any) => f.serviceRate?.documentId === rate.documentId || (f.hospitales ?? []).some((h: any) => h.serviceRate === rate.documentId));
        if (previa) {
          ctx.body = { data: await vistaFicha(previa, a) };
          return;
        }
      }
      const hospitales = await strapi.db.query("api::hospital.hospital").findMany({ select: ["documentId", "hospitalName"], limit: 200 });
      const conceptos = (rate?.items ?? []).map((i: any) => i.text);
      const propuestos: HospitalFicha[] = proponerHospitales(conceptos, (servicio.hospitals ?? []).map((h: any) => h.hospitalName), rate ? [] : (p.hospitales ?? []).map((h: any) => h.nombre), hospitales);
      // El precio publicado queda solo en el hospital que nombra su concepto; si no nombra ninguno, lo asigna el equipo.
      const delPrecio = rate ? hospitalDeConceptos(conceptos) : null;
      for (const h of propuestos) if (delPrecio && h.nombre === delPrecio && h.fuente === "concepto") h.serviceRate = rate.documentId;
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
      ctx.body = { data: await vistaFicha(completa, a) };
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
          const previos: HospitalFicha[] = f.hospitales ?? [];
          const elegidos: HospitalFicha[] = b.hospitales
            .slice(0, 10)
            .map((h: any) => {
              const ficha = fichas.find((x: any) => x.documentId === h?.hospital) ?? fichas.find((x: any) => x.hospitalName === h?.nombre);
              const nombre = ficha?.hospitalName ?? txt(h?.nombre, 120);
              if (!nombre) return null;
              const previo = previos.find((x) => x.nombre === nombre);
              // El médico elige; confirmar el hospital es del equipo. El precio y la aprobación de cada renglón se conservan.
              return {
                nombre,
                hospital: ficha?.documentId ?? null,
                estado: a.equipo ? (h?.estado === "confirmado" ? "confirmado" : "por_confirmar") : (previo?.estado ?? "por_confirmar"),
                fuente: previo?.fuente ?? (a.equipo ? "equipo" : "medico"),
                serviceRate: previo?.serviceRate ?? null,
                aprobadoEn: previo?.aprobadoEn ?? null,
              };
            })
            .filter(Boolean);
          // Un renglón con precio publicado no se borra: el precio sigue en la página.
          for (const h of previos) if (h.serviceRate && !elegidos.some((x) => x.nombre === h.nombre)) elegidos.push(h);
          datos.hospitales = elegidos;
        }
        if (b.requisitos && typeof b.requisitos === "object") {
          const base: Requisito[] = f.plantilla?.requisitos ?? [];
          const quitar = listaTxt(b.requisitos.quitar, 60, 20).filter((c) => base.some((r) => r.clave === c));
          datos.requisitos = { agregar: limpiarAgregados(b.requisitos.agregar), quitar };
        }
        if (Array.isArray(b.equipoQuirurgico))
          datos.equipoQuirurgico = b.equipoQuirurgico
            .slice(0, 12)
            .map((x: any) => ({ rol: txt(x?.rol, 80), nombre: txt(x?.nombre, 120) || null, ...(x?.participa === false ? { participa: false } : {}) }))
            .filter((x: any) => x.rol);
        if (Array.isArray(b.seguimiento)) datos.seguimiento = listaTxt(b.seguimiento);
        if (b.nuevo && !f.serviceRate) datos.nuevo = { nombre: txt(b.nuevo.nombre, 160) || f.nuevo?.nombre || null, incluye: listaTxt(b.nuevo.incluye), noIncluye: listaTxt(b.nuevo.noIncluye) };
      }
      if (esDueno && "honorarios" in b) datos.honorarios = num(b.honorarios);
      if (a.equipo) {
        if (Array.isArray(b.equipoInsumos)) datos.equipoInsumos = listaTxt(b.equipoInsumos);
        // Costos y precio de Lymbika por hospital, por separado y con vigencia:
        // { "Star Médica": { hospital, implantes, insumos, proveedores: [{nombre, concepto, monto}], otros, precioPropuesto, vigenteHasta } }.
        // Solo quien tiene permiso de capturar costos; cada cambio guarda cuándo y quién.
        if (b.costos && typeof b.costos === "object") {
          if (!a.permisos.capturarCostos) return ctx.forbidden("No tienes permiso para capturar costos; pídeselo a dirección.");
          const nombres = ((datos.hospitales ?? f.hospitales ?? []) as HospitalFicha[]).map((h) => h.nombre);
          const actuales = f.costosLymbika && typeof f.costosLymbika === "object" ? { ...f.costosLymbika } : {};
          const tocados: string[] = [];
          for (const [nombre, c] of Object.entries(b.costos as Record<string, any>)) {
            if (!nombres.includes(nombre) || !c || typeof c !== "object") continue;
            const nuevo: any = { ...costosDe(actuales[nombre]) };
            for (const k of ["hospital", "implantes", "insumos", "otros", "precioPropuesto"]) if (k in c) nuevo[k] = c[k] === null || c[k] === "" ? null : num(c[k]);
            if ("proveedores" in c) nuevo.proveedores = Array.isArray(c.proveedores) ? c.proveedores.map((x: any) => ({ nombre: txt(x?.nombre, 120), concepto: txt(x?.concepto, 160), monto: num(x?.monto) })) : [];
            if ("vigenteHasta" in c) {
              if (c.vigenteHasta && !(typeof c.vigenteHasta === "string" && FECHA.test(c.vigenteHasta))) return ctx.badRequest("Vigencia de costos no válida.");
              nuevo.vigenteHasta = c.vigenteHasta || null;
            }
            nuevo.actualizadoEn = new Date().toISOString();
            nuevo.actualizadoPor = a.nombre;
            actuales[nombre] = costosDe(nuevo);
            tocados.push(nombre);
          }
          datos.costosLymbika = actuales;
          if (tocados.length) await bitacora(a.userId, null, `Paquetes: ${a.nombre} actualizó costos de ${tocados.join(", ")}`, { hospitales: tocados }, `paquete:costos:${f.documentId}`);
        }
        // «¿Participa?» que el cirujano dejó sin responder (paquetes enviados antes de exigirlo).
        if (b.participa && typeof b.participa === "object") {
          const lista = [...(f.equipoQuirurgico ?? [])];
          const respondidos: string[] = [];
          for (const { clave, rol } of ROLES_COSTO) {
            const v = (b.participa as any)[clave];
            if (typeof v !== "boolean" || participaRol(lista, clave) !== null) continue;
            lista.push({ rol, nombre: null, ...(v ? {} : { participa: false }) });
            respondidos.push(`${rol}: ${v ? "sí" : "no"}`);
          }
          if (respondidos.length) {
            datos.equipoQuirurgico = lista;
            await bitacora(a.userId, null, `Paquetes: el equipo respondió «¿Participa?» (${respondidos.join(", ")})`, { participa: respondidos }, `paquete:participa:${f.documentId}`);
          }
        }
        // El precio publicado sin hospital en sus conceptos: el equipo dice de cuál es (uno solo).
        if (typeof b.precioDeHospital === "string" && f.serviceRate) {
          const lista: HospitalFicha[] = (datos.hospitales ?? f.hospitales ?? []).map((h: HospitalFicha) => ({ ...h }));
          if (!lista.some((h) => h.nombre === b.precioDeHospital)) return ctx.badRequest("Ese hospital no está en el paquete.");
          for (const h of lista) {
            if (h.serviceRate === f.serviceRate.documentId) h.serviceRate = null;
            if (h.nombre === b.precioDeHospital) h.serviceRate = f.serviceRate.documentId;
          }
          datos.hospitales = lista;
        }
      } else if (Array.isArray(b.equipoInsumos)) datos.equipoInsumos = listaTxt(b.equipoInsumos); // lo que el médico pide; Lymbika le pone costo
      if (f.estado === "rechazado" && esDueno) datos.estado = "borrador";
      await strapi.documents(UID).update({ documentId: f.documentId, data: datos });
      const [nuevo] = await strapi.documents(UID).findMany({ filters: { documentId: f.documentId } as any, populate: POP_FICHA as any, limit: 1 });
      const vista: any = await vistaFicha(nuevo, a);
      // Costos que no cuadran con un precio publicado: decisión de dirección, nunca un cambio de precio.
      for (const r of await renglones(nuevo)) if (r.aviso) await avisarPrecio(nuevo, r.nombre, r.aviso, a.userId);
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
      const sinRespuesta = sinRespuestaDeEquipo(f.equipoQuirurgico ?? []);
      if (sinRespuesta.length) return ctx.badRequest(`Di si participa (Sí o No): ${sinRespuesta.join(", ").toLowerCase()}.`);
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
          motivo: `Hospitales: ${(f.hospitales ?? []).map((h: any) => h.nombre).join(", ")}. Captura hospital, insumos y equipo quirúrgico de cada uno; dirección aprueba. ${rutaRevisar(f.documentId)}`,
          opKey: `paquete:${f.documentId}:lymbika:${f.enviadoEn ? Date.parse(f.enviadoEn) : 0}`.slice(0, 200),
          autorId: a.userId,
        },
        await contextoDeAsignacion(strapi, hoy),
      );
      ctx.body = { data: { estado: "en_revision", tarea: tarea?.documentId ?? null } };
    },

    /**
     * Dirección aprueba por hospital (por omisión, todos los que faltan). Un renglón con precio
     * publicado se aprueba sin tocar el precio. Uno sin precio publicado necesita todos sus costos
     * y el precio de Lymbika, y al aprobarse crea su service-rate (el paciente ve solo el total).
     */
    async aprobar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.permisos.publicar) return ctx.forbidden("Solo dirección aprueba y publica paquetes.");
      const f = await fichaVisible(a, ctx.params.id);
      if (!f || f.esPlantilla) return ctx.notFound("Paquete no encontrado.");
      if (f.estado !== "en_revision") return ctx.badRequest("El paquete no está en revisión.");
      const vista: any = await vistaFicha(f, a);
      if (vista.precioSinHospital) return ctx.badRequest("Primero indica de qué hospital es el precio publicado.");
      const b = ctx.request.body?.data ?? {};
      const pedidos: string[] | null = Array.isArray(b.hospitales) ? b.hospitales.map((x: unknown) => txt(x, 120)) : null;
      const filas = (await renglones(f)).filter((r) => !r.aprobado && (!pedidos || pedidos.includes(r.nombre)));
      if (!filas.length) return ctx.badRequest("No hay hospitales por aprobar.");
      const incompletos = filas.filter((r) => !r.serviceRate && r.faltan.length);
      if (incompletos.length) return ctx.badRequest(`Faltan costos: ${incompletos.map((r) => `${r.nombre} (${r.faltan.join(", ")})`).join("; ")}.`);
      const vencidos = filas.filter((r) => !r.serviceRate && r.vencidos);
      if (vencidos.length) return ctx.badRequest(`Costos vencidos: ${vencidos.map((r) => `${r.nombre} (vigentes hasta ${r.costos.vigenteHasta})`).join("; ")}. Actualízalos antes de aprobar.`);
      const riesgos = filas.map(riesgoDe).filter(Boolean) as Riesgo[];
      const pierde = confirmarRiesgo(b, riesgos);
      if (pierde.error) return ctx.badRequest(pierde.error);
      const perdidas = riesgos.filter((x) => x.tipo === "perdida").map((x) => ({ hospital: x.hospital, perdida: x.perdida! }));
      const insuficientes = riesgos.filter((x) => x.tipo === "margen_insuficiente").map((x) => ({ hospital: x.hospital, margen: x.margen, minimo: x.minimo }));
      const versiones: Record<string, unknown> = { ...(f.costosLymbika?.versionesPrecio ?? {}) };
      const base = f.serviceRate;
      const incluye = f.nuevo?.incluye ?? (base?.items ?? []).map((i: any) => i.text).filter((t: string) => t && !/^paciente\s/i.test(t));
      const noIncluye = f.nuevo?.noIncluye ?? (base?.noIncluye ?? []).map((i: any) => i.text).filter(Boolean);
      const etiqueta = f.nuevo?.nombre ?? base?.package_label ?? null;
      const ahora = new Date().toISOString();
      const lista: HospitalFicha[] = (f.hospitales ?? []).map((h: HospitalFicha) => ({ ...h }));
      const publicados: Array<{ hospital: string; serviceRate: string; precio: number }> = [];
      for (const r of filas) {
        const h = lista.find((x) => x.nombre === r.nombre)!;
        if (!h.serviceRate) {
          const nuevo = await strapi.documents(RATE).create({
            data: {
              medical_service: f.medicalService?.documentId,
              ...(f.doctor?.documentId ? { doctor: f.doctor.documentId } : {}),
              price: r.total,
              package_label: etiqueta,
              requiereCirugia: true,
              items: [{ text: `Paciente ${r.nombre}` }, ...incluye.map((t: string) => ({ text: t }))],
              noIncluye: noIncluye.map((t: string) => ({ text: t })),
            } as any,
          });
          h.serviceRate = nuevo.documentId;
          publicados.push({ hospital: r.nombre, serviceRate: nuevo.documentId, precio: r.total! });
          versiones[r.nombre] = nuevaVersion([], null, r.total!, a.nombre, "Aprobación del paquete", ahora);
        }
        h.aprobadoEn = ahora;
      }
      const todos = lista.every((h) => h.aprobadoEn);
      await strapi.documents(UID).update({
        documentId: f.documentId,
        data: { hospitales: lista, estado: todos ? "aprobado" : "en_revision", ...(todos ? { aprobadoPor: a.userId, aprobadoEn: ahora } : {}), motivoRechazo: null, costosLymbika: { ...(f.costosLymbika ?? {}), versionesPrecio: versiones } } as any,
      });
      await bitacora(
        a.userId,
        null,
        `Paquetes: dirección aprobó ${etiqueta ?? f.medicalService?.name ?? "paquete"} en ${filas.map((r) => r.nombre).join(", ")}${publicados.length ? `; se publicó ${publicados.map((p) => `${p.hospital} a $${p.precio.toLocaleString("es-MX")}`).join(", ")}` : ""}${riesgos.length ? `. Riesgo aceptado: ${riesgos.map(textoRiesgo).join("; ")}; motivo: ${pierde.motivo}` : ""}`,
        { aprobados: filas.map((r) => r.nombre), publicados, ...(riesgos.length ? { perdidas, insuficientes, motivoPerdida: pierde.motivo } : {}) },
        `paquete:aprobado:${f.documentId}`,
      );
      ctx.body = { data: { estado: todos ? "aprobado" : "en_revision", publicados } };
    },

    /** «Pedir cambios»: vuelve al cirujano con el motivo. */
    async pedirCambios(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.permisos.publicar) return ctx.forbidden("Solo dirección pide cambios.");
      const f = await fichaVisible(a, ctx.params.id);
      if (!f || f.esPlantilla) return ctx.notFound("Paquete no encontrado.");
      if (f.estado !== "en_revision") return ctx.badRequest("El paquete no está en revisión.");
      const motivo = txt(ctx.request.body?.data?.motivo, 500);
      if (!motivo) return ctx.badRequest("Escribe qué cambios pides.");
      await strapi.documents(UID).update({ documentId: f.documentId, data: { estado: "rechazado", motivoRechazo: motivo } as any });
      await bitacora(a.userId, null, `Paquetes: dirección pidió cambios en ${f.serviceRate?.package_label ?? f.nuevo?.nombre ?? "paquete"}: ${motivo}`, { motivo }, `paquete:cambios:${f.documentId}`);
      ctx.body = { data: { estado: "rechazado" } };
    },

    /**
     * «Cambiar precio publicado», aparte de aprobar y con confirmación explícita: cambia el
     * service-rate de un hospital y queda en bitácora con el antes y el después.
     */
    async cambiarPrecio(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.permisos.autorizarPrecios) return ctx.forbidden("Solo dirección autoriza precios.");
      const f = await fichaVisible(a, ctx.params.id);
      if (!f || f.esPlantilla) return ctx.notFound("Paquete no encontrado.");
      const b = ctx.request.body?.data ?? {};
      if (b.confirmar !== true) return ctx.badRequest("Confirma el cambio del precio publicado.");
      const h = ((f.hospitales ?? []) as HospitalFicha[]).find((x) => x.nombre === txt(b.hospital, 120));
      if (!h?.serviceRate) return ctx.badRequest("Ese hospital no tiene precio publicado.");
      const precio = num(b.precio);
      if (!precio || precio < 1000) return ctx.badRequest("Precio no válido.");
      const actual = (await preciosDe(f))[h.serviceRate] ?? null;
      if (actual === precio) return ctx.badRequest("Es el mismo precio.");
      // Con el precio nuevo, ¿pierde o no alcanza el margen mínimo? Solo con costos completos y vigentes; si no, se dice.
      const fila = (await renglones(f)).find((r) => r.nombre === h.nombre);
      const evaluable = Boolean(fila && !fila.faltan.length && !fila.vencidos);
      const { margenMinimo } = await condicionesDeFicha(f);
      const margenNuevo = evaluable ? precio - fila!.costo : null;
      const ev = margenNuevo != null ? rentabilidadDe(margenNuevo, precio, margenMinimo) : null;
      const riesgo: Riesgo | null =
        ev && (ev.rentabilidad === "perdida" || ev.rentabilidad === "margen_insuficiente")
          ? { hospital: h.nombre, tipo: ev.rentabilidad, perdida: margenNuevo! < 0 ? -margenNuevo! : null, margen: margenNuevo, minimo: ev.minimoExigido }
          : null;
      const perdidaNueva = riesgo?.perdida ?? null;
      const pierde = confirmarRiesgo(b, riesgo ? [riesgo] : []);
      if (pierde.error) return ctx.badRequest(pierde.error);
      await strapi.documents(RATE).update({ documentId: h.serviceRate, data: { price: precio } as any });
      // Versión nueva del precio de ese hospital: las cotizaciones emitidas conservan la suya.
      const versiones: Record<string, unknown> = { ...(f.costosLymbika?.versionesPrecio ?? {}) };
      versiones[h.nombre] = nuevaVersion(versionesDe(versiones[h.nombre]), actual, precio, a.nombre, txt(b.motivo, 300) || pierde.motivo, new Date().toISOString());
      const fresca = await strapi.db.query(UID).findOne({ where: { documentId: f.documentId }, select: ["costosLymbika"] });
      await strapi.documents(UID).update({ documentId: f.documentId, data: { costosLymbika: { ...(fresca?.costosLymbika ?? {}), versionesPrecio: versiones } } as any });
      const version = versionActual(versionesDe(versiones[h.nombre]));
      await bitacora(
        a.userId,
        null,
        `Paquetes: dirección cambió el precio publicado de ${f.serviceRate?.package_label ?? f.nuevo?.nombre ?? "paquete"} en ${h.nombre} de $${actual?.toLocaleString("es-MX") ?? "sin precio"} a $${precio.toLocaleString("es-MX")} (versión ${version})${riesgo ? `. Riesgo aceptado: ${textoRiesgo(riesgo)}; motivo: ${pierde.motivo}` : !evaluable ? `. ${fila?.vencidos ? "Costos vencidos" : "Costos incompletos"}: no se pudo calcular el margen` : ""}`,
        { serviceRate: h.serviceRate, hospital: h.nombre, precio: { de: actual, a: precio }, version, ...(riesgo ? { riesgo: riesgo.tipo, perdida: perdidaNueva, motivoPerdida: pierde.motivo } : {}) },
        `paquete:precio:${h.serviceRate}`,
      );
      ctx.body = { data: { hospital: h.nombre, de: actual, a: precio, version, perdida: perdidaNueva, rentabilidad: ev?.rentabilidad ?? (fila?.vencidos ? "costos_vencidos" : "costos_incompletos"), costosCompletos: Boolean(fila && !fila.faltan.length) } };
    },

    /**
     * Condiciones de la cirugía (plantilla), solo dirección: % del equipo quirúrgico sobre honorarios
     * (referencia 30/20/10 hasta que dirección los cambie; «referencia» vuelve a ella; null = sin
     * porcentaje) y margen mínimo en pesos y en % (sin configurar = sin mínimo: no se inventa).
     */
    async porcentajes(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.direccion) return ctx.forbidden("Las condiciones financieras las define dirección.");
      const servicio = await servicioPorSlugOId(ctx.params.servicio);
      const p = servicio ? await plantilla(servicio) : null;
      if (!p) return ctx.notFound("Plantilla no encontrada.");
      const b = ctx.request.body?.data ?? {};
      const guardado = (await strapi.db.query(UID).findOne({ where: { documentId: p.documentId }, select: ["costosLymbika"] }))?.costosLymbika ?? {};
      const porc = leerPorcentajes(b, guardado.porcentajes);
      if ("error" in porc) return ctx.badRequest(porc.error);
      const margen = leerMargenMinimo(b, guardado.margenMinimo);
      if ("error" in margen) return ctx.badRequest(margen.error);
      await strapi.documents(UID).update({ documentId: p.documentId, data: { costosLymbika: { ...guardado, porcentajes: porc.valor, margenMinimo: margen.valor } } as any });
      const efectivos = porcentajesEfectivos(undefined, porc.valor);
      await bitacora(a.userId, null, `Plantilla ${p.nombre}: condiciones de dirección (equipo ${JSON.stringify(porc.valor)}, margen mínimo ${JSON.stringify(margen.valor)})`, { porcentajes: porc.valor, margenMinimo: margen.valor }, `porcentajes:${p.documentId}`);
      // Con las condiciones nuevas, los paquetes en revisión pueden dejar de cuadrar: aviso a dirección.
      const enRevision = await strapi.documents(UID).findMany({ filters: { esPlantilla: false, estado: "en_revision", plantilla: { documentId: p.documentId } } as any, populate: POP_FICHA as any, limit: 200 });
      for (const f of enRevision) for (const r of await renglones(f)) if (r.aviso) await avisarPrecio(f, r.nombre, r.aviso, a.userId);
      ctx.body = { data: { ...efectivos, margenMinimo: margenMinimoDe(margen.valor) } };
    },

    /** Porcentajes del acuerdo con el cirujano de este paquete (mandan sobre la plantilla). Solo dirección. */
    async porcentajesPaquete(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.direccion) return ctx.forbidden("Los porcentajes del acuerdo los define dirección.");
      const f = await fichaVisible(a, ctx.params.id);
      if (!f || f.esPlantilla) return ctx.notFound("Paquete no encontrado.");
      const guardado = f.costosLymbika && typeof f.costosLymbika === "object" ? f.costosLymbika : {};
      const porc = leerPorcentajes(ctx.request.body?.data ?? {}, guardado.porcentajes);
      if ("error" in porc) return ctx.badRequest(porc.error);
      await strapi.documents(UID).update({ documentId: f.documentId, data: { costosLymbika: { ...guardado, porcentajes: porc.valor } } as any });
      await bitacora(a.userId, null, `Paquetes: acuerdo del equipo quirúrgico de ${f.serviceRate?.package_label ?? f.nuevo?.nombre ?? "paquete"} ${JSON.stringify(porc.valor)}`, { porcentajes: porc.valor }, `porcentajes:${f.documentId}`);
      const [nuevo] = await strapi.documents(UID).findMany({ filters: { documentId: f.documentId } as any, populate: POP_FICHA as any, limit: 1 });
      for (const r of await renglones(nuevo)) if (r.aviso) await avisarPrecio(nuevo, r.nombre, r.aviso, a.userId);
      ctx.body = { data: await vistaFicha(nuevo, a) };
    },

    // ── Permisos financieros ───────────────────────────────────────────────────────────

    /** Quién captura y consulta costos (además de dirección). Solo dirección. */
    async verPermisos(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.direccion) return ctx.forbidden("Solo dirección.");
      const filas = await strapi.db.query(USER).findMany({ where: { verCostosPaquetes: true }, select: ["id", "email", "firstName", "lastName", "username", "blocked"], limit: 100 });
      ctx.body = { data: filas.map((u: any) => ({ id: u.id, nombre: nombreDeUsuario(u), email: u.email, bloqueado: Boolean(u.blocked) })) };
    },

    /**
     * Da o quita «capturar y consultar costos» a una cuenta del equipo. Solo dirección, nunca desde
     * el perfil personal (el campo es privado y `PUT /users/:id` lo descarta). Un médico de la red no.
     */
    async cambiarPermiso(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.direccion) return ctx.forbidden("Solo dirección da permisos financieros.");
      const b = ctx.request.body?.data ?? {};
      const email = txt(b.email, 200).toLowerCase();
      if (!email || typeof b.permitir !== "boolean") return ctx.badRequest("Indica el correo y si se permite.");
      const u = await strapi.db.query(USER).findOne({ where: { email }, select: ["id", "email", "firstName", "lastName", "username", "blocked", "nivelEquipo", "verCostosPaquetes"] });
      if (!u) return ctx.notFound("No hay una cuenta con ese correo.");
      if (b.permitir) {
        if (u.blocked) return ctx.badRequest("La cuenta está bloqueada.");
        const doctor = await doctorDelUsuario(strapi, u.id, { ignorarVista: true });
        if (doctor && !["direccion", "direccion_medica"].includes(u.nivelEquipo)) return ctx.badRequest("Los médicos de la red no ven costos internos.");
      }
      if (Boolean(u.verCostosPaquetes) !== b.permitir) {
        await strapi.db.query(USER).update({ where: { id: u.id }, data: { verCostosPaquetes: b.permitir } });
        await bitacora(a.userId, null, `Configuración · Paquetes: ${nombreDeUsuario(u)} ${b.permitir ? "puede" : "ya no puede"} capturar y consultar costos`, { usuario: u.id, verCostosPaquetes: b.permitir }, `permiso-costos:${u.id}`);
      }
      ctx.body = { data: { id: u.id, nombre: nombreDeUsuario(u), email: u.email, verCostosPaquetes: b.permitir } };
    },

    // ── Caso ─────────────────────────────────────────────────────────────────────────────

    /**
     * «Enviar a Lymbika» (30-dic-2026): lo que dictó y revisó el cirujano, con o sin paquete y con o
     * sin precio. Crea o actualiza el caso y una sola tarea de cotizar, siempre con responsable y
     * fecha. No emite cotización, no pone precios y no da la autorización clínica.
     *
     * `opKey` la conserva la pantalla entre reintentos: repetir devuelve lo mismo. Todo pasa en fila
     * por médico, así dos toques o un reintento a media petición no crean dos casos.
     */
    async solicitar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.doctor) return ctx.forbidden("La manda el cirujano o quien le asiste.");
      const b = ctx.request.body?.data ?? {};
      const opKey = typeof b.opKey === "string" && /^[a-zA-Z0-9:_-]{8,80}$/.test(b.opKey) ? b.opKey : null;
      if (!opKey) return ctx.badRequest("Falta la clave de la solicitud.");
      const texto = typeof b.texto === "string" ? b.texto.trim() : "";
      if (texto.length > MAX_TEXTO) return ctx.badRequest("El texto es demasiado largo para enviarlo completo; quítale algo y vuelve a enviar.");
      const hoja = limpiarHoja(b.hoja);
      if (!texto && !textoHoja(hoja) && !hoja.notas) return ctx.badRequest("Cuéntanos la cirugía.");
      const doctor = a.doctor;
      const claveTarea = `cirugia:cotizar:${a.userId}:${opKey}`;
      const TAREA = "api::tarea.tarea" as any;

      let aviso: AvisoCirugia | null = null;
      await enFila(`solicitud-cirugia:${doctor.documentId}`, async () => {
        const leerTarea = (where: any) =>
          strapi.db.query(TAREA).findOne({
            where,
            select: ["id", "documentId", "vencimiento"],
            populate: { responsable: { select: ["id", "firstName", "lastName", "username"] }, caso: { select: ["documentId", "caseNumber", "fullName"] } },
            orderBy: { id: "desc" },
          });
        const responder = (t: any, extra: { creado: boolean; actualizado: boolean }) => {
          ctx.body = {
            data: {
              caso: t.caso.documentId,
              folio: t.caso.caseNumber ?? null,
              paciente: t.caso.fullName,
              ...extra,
              responsable: t.responsable ? nombreDeUsuario(t.responsable) : null,
              vence: t.vencimiento,
              faltan: faltanDe(hoja),
            },
          };
        };
        const repetida = await leerTarea({ opKey: claveTarea });
        if (repetida?.caso) return responder(repetida, { creado: false, actualizado: false });

        // Hospital y precio autorizado, antes de escribir nada.
        // Con varios (comparativo) el caso se queda sin hospital hasta que el paciente elija.
        let hospital: any = null;
        if (hoja.hospital.opciones.length > MAX_OPCIONES) return ctx.badRequest(`Elige hasta ${MAX_OPCIONES} hospitales para comparar.`);
        for (const o of hoja.hospital.opciones) {
          if (!o.documentId) continue;
          const h = ID.test(o.documentId) ? await strapi.db.query("api::hospital.hospital").findOne({ where: { documentId: o.documentId }, select: ["id", "documentId", "hospitalName"] }) : null;
          if (!h) return ctx.badRequest("Ese hospital ya no está en la lista; elige otro.");
          o.nombre = h.hospitalName;
          if (hoja.hospital.opciones.length === 1) hospital = h;
        }
        if (hoja.hospital.modo === "elegido") hoja.hospital = hospitalDe(hoja.hospital.opciones);
        const compara = hoja.hospital.opciones.length > 1;
        let rate: any = null;
        if (b.paquete) {
          rate = await strapi.db.query(RATE).findOne({ where: { documentId: String(b.paquete) }, select: ["id", "documentId", "price"], populate: { medical_service: { select: ["id", "documentId", "name", "type"] } } });
          const ficha = rate ? await fichaDeRate(rate.documentId, rate.medical_service?.documentId) : null;
          const fila = (ficha?.hospitales ?? []).find((h: any) => h.serviceRate === rate?.documentId);
          if (!ficha || ficha.doctor?.documentId !== doctor.documentId || !fila || !hoja.hospital.opciones.some((o) => o.nombre === fila.nombre)) return ctx.badRequest("Ese precio no es de tu paquete en ese hospital; elige otra vez el hospital.");
        }

        // Paciente: uno suyo, o nuevo con nombre, WhatsApp y consentimiento.
        const p = b.paciente ?? {};
        let id: string | null = null;
        let creado = false;
        if (p.caso) {
          id = String(p.caso);
        } else {
          const nombre = txt(p.nombre, 120).replace(/\s+/g, " ");
          const telefono = String(p.telefono ?? "").replace(/\D/g, "").slice(-10);
          if (nombre.length < 3) return ctx.badRequest("Escribe el nombre del paciente.");
          if (telefono.length !== 10) return ctx.badRequest("Escribe el WhatsApp del paciente (10 dígitos).");
          if (p.consentimiento !== true) return ctx.badRequest("Confirma que el paciente autoriza que Lymbika lo contacte.");
          // Mismo WhatsApp y otro nombre: puede ser un familiar. Lo decide él; no se mezcla solo.
          const suyos = await strapi.db.query(CASE).findMany({ where: { $and: [{ phone: { $endsWith: telefono } }, { estado: { $notIn: ["closed_won", "closed_lost"] } }, filtroCasoDeDoctor(doctor)] }, select: ["documentId", "caseNumber", "fullName"], orderBy: { createdAt: "desc" }, limit: 10 });
          const suyo = suyos.find((c: any) => mismoNombre(c.fullName, nombre));
          if (!suyo && suyos.length && p.otroPaciente !== true) {
            ctx.body = { data: { duda: { caso: suyos[0].documentId, folio: suyos[0].caseNumber ?? null, paciente: suyos[0].fullName } } };
            return;
          }
          const r = suyo
            ? { documentId: suyo.documentId, creado: false }
            : await casoDelMedico(strapi, {
                nombre,
                telefono,
                doctorDocumentId: doctor.documentId,
                origenDetalle: `Cirugía que pidió ${a.nombre}`,
                narrativa: `Cirugía que pidió ${a.nombre}. ${textoHoja(hoja) || texto}`,
                otroPaciente: p.otroPaciente === true,
              });
          id = r.documentId;
          creado = r.creado;
        }
        const caso = await casoVisibleCompleto({ ...a, equipo: false }, id);
        if (!caso) return ctx.notFound("Paciente no encontrado.");
        if (caso.selected_doctor && caso.selected_doctor.documentId !== doctor.documentId) return ctx.badRequest(`A este paciente lo opera ${caso.selected_doctor.doctorName}; pídele a coordinación el cambio.`);
        if (["closed_won", "closed_lost"].includes(caso.estado)) return ctx.badRequest("Ese caso ya está cerrado; captúralo como paciente nuevo.");
        if (rate && caso.medical_service && caso.medical_service.documentId !== rate.medical_service.documentId) return ctx.badRequest(`Ese paquete es de ${rate.medical_service.name}; el caso es de ${caso.medical_service.name}.`);

        const anterior = caso.solicitudCirugia ?? null;
        const { anteriores = [], ...ultima } = anterior ?? {};
        const datos: any = {
          solicitudCirugia: { texto, hoja, faltan: faltanDe(hoja), en: new Date().toISOString(), por: a.nombre, anteriores: anterior ? [ultima, ...anteriores].slice(0, 5) : [] },
        };
        const cambios: string[] = [];
        if (!caso.selected_doctor) {
          const d = await strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: doctor.documentId }, select: ["id"] });
          datos.selected_doctor = d?.id;
        }
        if (caso.estado === "new") datos.estado = "in_coordination";
        // Cirugía ya programada o hecha: la solicitud queda guardada y la aplica el equipo; no se le cambia el hospital.
        const abierta = !["scheduled", "in_surgery", "in_follow_up"].includes(caso.estado);
        if (abierta) {
          if (hospital && caso.hospital?.documentId !== hospital.documentId) {
            datos.hospital = hospital.id;
            cambios.push("cambió el hospital");
          }
          if (compara && caso.hospital) {
            datos.hospital = null;
            cambios.push("pidió comparar hospitales");
          }
          if (rate && caso.paqueteCirugia?.documentId !== rate.documentId) {
            datos.paqueteCirugia = rate.id;
            if (!caso.medical_service) datos.medical_service = rate.medical_service.id;
            cambios.push("cambió el paquete");
          }
        }

        // Una sola tarea de cotizar abierta por caso: si ya hay, se actualiza y la conserva quien la tiene.
        const hoy = hoyLocal();
        const vence = siguienteHabil(hoy, diasHabiles());
        const resumen = textoHoja(hoja) || texto;
        const titulo = `Cotizar cirugía: ${[hoja.cirugia, hoja.nivel, hoja.lado].filter(Boolean).join(" ") || "por definir"} · ${hoja.hospital.nombre ?? (hoja.hospital.modo === "proponer" ? "proponer hospital" : "hospital por definir")}`.slice(0, 200);
        const cola = ` ${compara ? "Quiere comparar: una sola cotización con todas las opciones. " : hoja.hospital.modo === "proponer" ? "Proponle de 2 a 4 hospitales en una sola cotización. " : ""}${compara ? (rate ? "Ya hay precio autorizado en al menos uno." : "Sin precio autorizado: armar costos y pedir autorización antes de cotizar.") : rate ? "Tiene precio autorizado para ese hospital." : "Sin precio autorizado: armar costos y pedir autorización antes de cotizar."} Falta: ${faltanDe(hoja).join(", ") || "nada"}. Lo que dictó completo está en el caso. Abrir: /dashboard/asistente/cirugia/${caso.documentId}`;
        const motivo = `${a.nombre} pidió: ${resumen}`.slice(0, 990 - cola.length) + "." + cola;
        const viva = await leerTarea({ caso: { id: caso.id }, opKey: { $startsWith: "cirugia:cotizar:" }, estado: { $in: ["pendiente", "en_curso", "bloqueada"] } });
        let tarea = viva;
        if (viva) {
          await strapi.documents(TAREA).update({ documentId: viva.documentId, data: { titulo, motivo, ...(!viva.vencimiento || viva.vencimiento < hoy ? { vencimiento: vence } : {}) } as any });
          tarea = await leerTarea({ documentId: viva.documentId });
        }
        if (!viva?.responsable) {
          const contexto = await contextoDeAsignacion(strapi, hoy);
          const e = elegirResponsable(contexto.equipo, contexto.tareas, "cotizacion", 45, { hoy });
          // Aunque nadie tenga hueco en su jornada, alguien responde por ella: el sugerido o dirección.
          const responsableId =
            e.responsable?.id ?? e.sugerido?.id ?? (await strapi.db.query(USER).findOne({ where: { nivelEquipo: "direccion", blocked: { $ne: true } }, select: ["id"], orderBy: { id: "asc" } }))?.id ?? null;
          if (viva) await strapi.documents(TAREA).update({ documentId: viva.documentId, data: { responsable: responsableId, aceptacion: responsableId ? "pendiente_aceptacion" : "aceptada" } as any });
          else
            await crearTareaServidor(
              strapi,
              { casoDocumentId: caso.documentId, titulo, tipo: "cotizacion", origen: "medico", prioridad: "alta", vencimiento: vence, motivo, opKey: claveTarea, responsableFijoId: responsableId, porAceptar: true, autorId: a.userId },
              contexto,
            );
          tarea = await leerTarea(viva ? { documentId: viva.documentId } : { opKey: claveTarea });
        }
        if (!caso.nextAction) Object.assign(datos, { nextAction: titulo, nextActionDue: tarea?.vencimiento ?? vence, ...(tarea?.responsable ? { nextActionOwner: tarea.responsable.id } : {}) });
        await strapi.db.query(CASE).update({ where: { id: caso.id }, data: datos });
        if (cambios.length) await quitarListo(caso, cambios.join(", "), a.userId);
        await bitacora(a.userId, caso.documentId, `${a.nombre} ${anterior ? "actualizó" : "mandó"} la cirugía a Lymbika: ${resumen}`, { faltan: faltanDe(hoja), hospital: hoja.hospital.nombre, conPrecio: Boolean(rate) }, `cirugia:solicitud:${caso.documentId}`);
        responder(tarea, { creado, actualizado: !creado });
        const lleva = tarea?.responsable ? await strapi.db.query(USER).findOne({ where: { id: tarea.responsable.id }, select: ["email"] }) : null;
        aviso = {
          evento: "solicitada",
          actualizada: Boolean(anterior),
          caso: caso.documentId,
          folio: caso.caseNumber ?? null,
          paciente: caso.fullName ?? null,
          doctorId: doctor.documentId,
          doctor: a.nombre,
          hospitales: hoja.hospital.modo === "proponer" ? "que Lymbika proponga varias opciones" : hoja.hospital.nombre,
          responsable: tarea?.responsable ? { nombre: nombreDeUsuario(tarea.responsable), correo: lleva?.email ?? null } : null,
          vence: tarea?.vencimiento ?? null,
        };
      });
      // Fuera de la fila: un correo lento no detiene otra solicitud. A lo más 5 s; si tarda, sigue solo.
      if (aviso) {
        const avisado = await Promise.race([notificarCirugia(strapi, aviso), new Promise<null>((ok) => setTimeout(() => ok(null), 5000))]);
        (ctx.body as any).data.avisado = avisado;
      }
    },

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
      // Paquete y hospital: validados contra el procedimiento, el cirujano y el paquete del caso.
      let rateNuevo: any = null;
      if ("paquete" in b) {
        // Solo el equipo, el cirujano del caso o quien le asiste cambian el paquete.
        const cirujanoCaso: string | null = caso.selected_doctor?.documentId ?? null;
        const esSuyo = Boolean(a.doctor && (cirujanoCaso ? a.doctor.documentId === cirujanoCaso : true));
        if (!a.equipo && !esSuyo) return ctx.forbidden("El paquete lo elige el cirujano del caso o el equipo.");
        rateNuevo = b.paquete
          ? await strapi.db.query(RATE).findOne({ where: { documentId: String(b.paquete) }, select: ["id", "documentId"], populate: { medical_service: { select: ["id", "documentId", "type", "name"] }, doctor: { select: ["id", "documentId", "doctorName"] } } })
          : null;
        if (b.paquete && (!rateNuevo || rateNuevo.medical_service?.type !== "procedure")) return ctx.badRequest("Ese precio no es un paquete de cirugía.");
        if (rateNuevo) {
          const servicioCaso = caso.medical_service?.documentId ?? null;
          if (servicioCaso && rateNuevo.medical_service.documentId !== servicioCaso) return ctx.badRequest(`Ese paquete es de ${rateNuevo.medical_service.name}; el caso es de ${caso.medical_service.name}.`);
          if (rateNuevo.doctor) {
            if (cirujanoCaso && rateNuevo.doctor.documentId !== cirujanoCaso) return ctx.badRequest(`Ese paquete es de ${rateNuevo.doctor.doctorName}, no del cirujano del caso.`);
            if (!cirujanoCaso) {
              // Sin cirujano en el caso: solo el dueño del paquete lo toma (y queda como cirujano).
              if (!(a.doctor && !a.doctor.asistente && a.doctor.documentId === rateNuevo.doctor.documentId)) return ctx.badRequest("Primero asigna el cirujano del caso.");
              datos.selected_doctor = rateNuevo.doctor.id;
            }
          }
          // El caso hereda el procedimiento del paquete si aún no tenía.
          if (!servicioCaso) {
            datos.medical_service = rateNuevo.medical_service.id;
            cambios.push(`el caso quedó como ${rateNuevo.medical_service.name}`);
          }
        }
        if ((caso.paqueteCirugia?.documentId ?? null) !== (rateNuevo?.documentId ?? null)) {
          datos.paqueteCirugia = rateNuevo?.id ?? null;
          cambios.push("cambió el paquete");
        }
      }
      if ("hospital" in b) {
        const h = b.hospital ? await strapi.db.query("api::hospital.hospital").findOne({ where: { documentId: String(b.hospital) }, select: ["id", "documentId", "hospitalName"] }) : null;
        if (b.hospital && !h) return ctx.badRequest("Hospital no encontrado.");
        // Con paquete, el hospital debe ser uno del paquete; y si el precio es de un hospital, ese.
        const rateFinal = "paquete" in b ? rateNuevo : caso.paqueteCirugia;
        if (h && rateFinal) {
          const ficha = await fichaDeRate(rateFinal.documentId, rateFinal.medical_service?.documentId);
          if (ficha) {
            const delPaquete = (ficha.hospitales ?? []).find((x: any) => x.hospital === h.documentId || x.nombre === h.hospitalName);
            if (!delPaquete) return ctx.badRequest(`${h.hospitalName} no está en el paquete.`);
            const fijo = (ficha.hospitales ?? []).find((x: any) => x.serviceRate === rateFinal.documentId);
            if ("paquete" in b && fijo && fijo.nombre !== delPaquete.nombre) return ctx.badRequest(`Ese precio es de ${fijo.nombre}.`);
          }
        }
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
        // La preparación administrativa completa es condición, nunca autorización: la da el cirujano.
        if (!v.preparacion.completa) return ctx.badRequest(`Aún falta: ${v.preparacion.pendientes.join("; ")}.`);
        await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { listoParaOperarEn: new Date().toISOString(), listoParaOperarPor: a.userId } });
        await bitacora(a.userId, caso.documentId, `${a.doctor!.doctorName} dio la autorización clínica («Listo para operar»).`, { listo: true, autorizacionClinica: true }, `listo:${caso.documentId}`);
      }
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
    },

    /**
     * Emite una cotización (versión nueva y congelada) con el precio autorizado del hospital del
     * caso. Solo el equipo. La vigencia la escribe quien emite (no hay plazo supuesto); emitir otra
     * vez pide motivo y deja la anterior «reemplazada». Llena `quoteAmount`/`quoteValidUntil`.
     */
    async cotizar(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      if (!a.equipo) return ctx.forbidden("La cotización la emite el equipo de Lymbika.");
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      const { precios, hospitales } = ctx.request.body?.data ?? {};
      const filas = (Array.isArray(precios) ? precios : Array.isArray(hospitales) ? hospitales.map((hospital: unknown) => ({ hospital, importe: null })) : null)?.slice(0, 20).map((f: any) => ({ hospital: txt(f?.hospital, 120), importe: f?.importe == null || f.importe === "" ? null : (num(f.importe) ?? 0) })).filter((f: any) => f.hospital);
      if (filas) {
        for (const f of filas) if (f.importe != null) f.hospital = (await hospitalPorNombre(f.hospital))?.hospitalName ?? f.hospital;
        return enFila(`cotizar:${caso.documentId}`, async () => cotizarOpciones(ctx, a, (await casoVisibleCompleto(a, caso.documentId))!, filas));
      }
      if (!caso.paqueteCirugia) return ctx.badRequest("El caso no tiene paquete.");
      if (!caso.hospital) return ctx.badRequest("Falta el hospital del caso.");
      const v = await vistaCaso(caso, a);
      if (v.paquete?.avisoPrecio || !v.paquete?.serviceRateDelHospital || v.paquete.total == null) return ctx.badRequest(`${caso.hospital.hospitalName} no tiene precio autorizado en este paquete.`);
      const rate = await strapi.db.query(RATE).findOne({ where: { documentId: v.paquete.serviceRateDelHospital }, select: ["documentId", "price", "package_label"], populate: { items: true, noIncluye: true, medical_service: { select: ["name"] }, doctor: { select: ["doctorName"] } } });
      if (!rate) return ctx.badRequest("No se encontró el precio del hospital.");
      const b = ctx.request.body?.data ?? {};
      const hoy = hoyLocal();
      const r = emitirCotizacion(
        cotizacionesDe(caso.cotizaciones),
        {
          emitidaEn: new Date().toISOString(),
          emitidaPor: a.nombre,
          serviceRate: rate.documentId,
          paquete: rate.package_label ?? null,
          cirugia: rate.medical_service?.name ?? null,
          cirujano: rate.doctor?.doctorName ?? caso.selected_doctor?.doctorName ?? null,
          hospital: caso.hospital.hospitalName,
          conceptos: (rate.items ?? []).map((i: any) => i.text).filter(Boolean),
          noIncluye: (rate.noIncluye ?? []).map((i: any) => i.text).filter(Boolean),
          importe: Number(rate.price),
          vigenteHasta: txt(b.vigenteHasta, 10),
          precioVersion: v.paquete.precioVersion ?? 1,
        },
        txt(b.motivo, 500) || null,
        hoy,
      );
      if ("error" in r) return ctx.badRequest(r.error);
      await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { cotizaciones: r.lista, quoteAmount: r.nueva.importe, quoteValidUntil: r.nueva.vigenteHasta } });
      await cerrarPendientesDeCotizar(caso, r.nueva.version, a.nombre);
      void notificarCirugia(strapi, { evento: "cotizada", caso: caso.documentId, folio: caso.caseNumber ?? null, paciente: caso.fullName ?? null, doctorId: caso.selected_doctor?.documentId ?? null, doctor: a.nombre, hospitales: r.nueva.hospital, responsable: null, vence: null });
      await bitacora(
        a.userId,
        caso.documentId,
        `Cotización v${r.nueva.version} emitida: ${pesosTxt(r.nueva.importe)} en ${r.nueva.hospital}, vigente hasta ${r.nueva.vigenteHasta}${r.nueva.motivo ? `; motivo: ${r.nueva.motivo}` : ""}`,
        { cotizacion: { version: r.nueva.version, importe: r.nueva.importe, hospital: r.nueva.hospital, vigenteHasta: r.nueva.vigenteHasta, precioVersion: r.nueva.precioVersion } },
        `cotizacion:${caso.documentId}:${r.nueva.version}`,
      );
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
    },

    /** El paciente eligió una opción del comparativo: el caso queda con ese hospital y su precio cotizado. */
    async elegirOpcionCotizada(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      if (!a.equipo && !esSuCirujano(a, caso) && !a.doctor?.asistente) return ctx.forbidden("La registra el equipo o el cirujano del caso.");
      if (["in_surgery", "in_follow_up", "closed_won", "closed_lost"].includes(caso.estado)) return ctx.badRequest("El caso ya pasó de esta etapa.");
      const nombre = txt(ctx.request.body?.data?.hospital, 120);
      const r = elegirOpcion(cotizacionesDe(caso.cotizaciones), nombre, hoyLocal());
      if ("error" in r) return ctx.badRequest(r.error);
      const rate = r.opcion.serviceRate && (await strapi.db.query(RATE).findOne({ where: { documentId: r.opcion.serviceRate }, select: ["id", "documentId"], populate: { medical_service: { select: ["documentId"] } } }));
      const ficha = rate ? await fichaDeRate(rate.documentId, rate.medical_service?.documentId) : null;
      const suyo = (ficha?.hospitales ?? []).find((h: any) => h.nombre === nombre)?.hospital ?? null;
      const hospital = suyo ? await strapi.db.query("api::hospital.hospital").findOne({ where: { documentId: suyo }, select: ["id"] }) : await hospitalPorNombre(nombre);
      // Un hospital escrito a mano puede no estar en el catálogo: la elección queda en la cotización.
      if (r.opcion.serviceRate && (!rate || !hospital)) return ctx.badRequest("No se encontró ese hospital o su precio; elígelo de nuevo con coordinación.");
      await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { cotizaciones: r.lista, hospital: hospital?.id ?? null, ...(rate ? { paqueteCirugia: rate.id } : {}), quoteAmount: r.opcion.importe } });
      await quitarListo(caso, "el paciente eligió hospital", a.userId);
      await bitacora(a.userId, caso.documentId, `El paciente eligió ${nombre}: ${pesosTxt(r.opcion.importe)}. Lo registró ${a.nombre}.`, { opcion: { hospital: nombre, importe: r.opcion.importe } }, `cotizacion-elegida:${caso.documentId}`);
      ctx.body = { data: await vistaCaso(await casoVisibleCompleto(a, caso.documentId), a) };
    },

    /**
     * Equipo, implantes, personas, estudios y hospitales de la última cirugía que mandó este médico,
     * para repetirlos de un toque. Sin nada del paciente: ni nombre, nivel, lado, notas ni dictado.
     */
    async ultimaSolicitud(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const filas = a.doctor ? await strapi.db.query(CASE).findMany({ where: { selected_doctor: { documentId: a.doctor.documentId }, solicitudCirugia: { $notNull: true } }, select: ["solicitudCirugia"], orderBy: { updatedAt: "desc" }, limit: 30 }) : [];
      const s = filas.map((f: any) => f.solicitudCirugia).filter((x: any) => x?.hoja).sort((x: any, y: any) => String(y.en).localeCompare(String(x.en)))[0];
      const h = s ? limpiarHoja(s.hoja) : null;
      const util = h && [h.equipo, h.implantes, h.equipoQuirurgico, h.estudios].some((x) => x.length);
      ctx.body = { data: util ? { cirugia: h.cirugia, equipo: h.equipo, implantes: h.implantes, equipoQuirurgico: h.equipoQuirurgico, estudios: h.estudios, hospital: h.hospital } : null };
    },

    /**
     * Agrega o quita algo solo para este paciente (estudio, material o equipo). No toca la plantilla
     * ni el paquete. Un estudio agregado se vuelve requisito del caso. Quitar lo agregado solo si
     * aún no se pidió; lo del paquete se quita con «No aplica».
     */
    async ajuste(ctx) {
      const a = await acceso(ctx);
      if (!a) return;
      const caso = await casoVisibleCompleto(a, ctx.params.caso);
      if (!caso) return ctx.notFound("Caso no encontrado.");
      if (!a.equipo && !esSuCirujano(a, caso) && !a.doctor?.asistente) return ctx.forbidden("Lo agrega el cirujano del caso o el equipo.");
      if (!caso.paqueteCirugia) return ctx.badRequest("El caso no tiene paquete.");
      const b = ctx.request.body?.data ?? {};
      const tipo = b.tipo as TipoAjuste;
      if (!TIPOS_AJUSTE.includes(tipo)) return ctx.badRequest("Tipo: estudio, material o equipo.");
      const actuales = ajustesDe(caso.ajustesPaquete);
      let nuevos = actuales;
      let texto: string;
      if (typeof b.quitar === "string") {
        if (tipo === "estudio") {
          const [fila] = (await estudiosDelCaso(caso)).filter((x) => x.requisito === b.quitar);
          if (fila && fila.estado !== "falta") return ctx.badRequest("Ese estudio ya se pidió: márcalo «No aplica» con el motivo.");
          if (fila) await strapi.db.query(ESTUDIO).delete({ where: { documentId: fila.documentId } });
        }
        const q = quitarAjuste(actuales, tipo, b.quitar);
        if (!q) return ctx.notFound("No está en lo agregado para este paciente.");
        nuevos = q;
        texto = `quitó ${actuales[tipo].find((x) => x.clave === b.quitar)?.nombre} (${tipo}) de lo propio del paciente`;
      } else {
        const { requisitos, ficha } = await requisitosBase(caso);
        const yaEn =
          tipo === "estudio" ? requisitos.map((r) => r.nombre) : tipo === "material" ? ((ficha?.equipoInsumos ?? []) as string[]) : ((ficha?.equipoQuirurgico ?? []) as Array<{ rol: string }>).map((e) => e.rol);
        const r = agregarAjuste(actuales, tipo, txt(b.nombre, 120), a.nombre, new Date().toISOString(), yaEn);
        if ("error" in r) return ctx.badRequest(r.error);
        nuevos = r.ajustes;
        texto = `agregó ${r.ajuste.nombre} (${tipo}) solo para este paciente`;
      }
      await strapi.db.query(CASE).update({ where: { id: caso.id }, data: { ajustesPaquete: nuevos } });
      await bitacora(a.userId, caso.documentId, `${a.nombre} ${texto}`, { ajuste: { tipo, texto } }, `ajuste:${caso.documentId}`);
      // Cambió lo que se prepara: si ya tenía autorización clínica, se quita y se avisa.
      await quitarListo(caso, texto, a.userId);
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
      if (clave !== "indicaciones_medicas")
        return ctx.badRequest((d as any).origen === "lymbika" ? "Plantilla pendiente de aprobar por dirección médica." : "Este documento espera el formato autorizado del hospital.");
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
      ctx.body = { data: { ...doc, estado: doc.firmadoEn ? "listo" : "borrador", avisos: avisosIndicaciones(datos, consulta.alergias), listaMedicamentosRevisada: LISTA_MEDICAMENTOS_REVISADA } };
    },
  };
};
