/**
 * Consulta del doctor (dic-2026).
 *
 * Quién: un usuario ligado a un `doctor` (sus consultas) o dirección médica /
 * dirección general (todas). Lo demás del equipo no las ve: es nota clínica.
 * La farmacia (POS) solo ve el pedido: qué surtir, sin la nota clínica
 * (`pedidoParaFarmacia`), con el permiso de crear ventas.
 *
 * Nada sale al paciente sin el doctor: el seguimiento se guarda y devuelve el
 * enlace de WhatsApp para que él lo envíe; la tarea queda para coordinación.
 */

import { llamar, type Respuesta } from "../../entrega/utils/llamar";
import { factories } from "@strapi/strapi";
import { FORMATO_OPKEY, casoVisible, doctorDelUsuario, esDoctor, type DoctorAsignado } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { soloCedula } from "../../paquete-cirugia/utils/paquete";
import { createHash } from "node:crypto";
import {
  CAMPOS_PERFIL,
  duracionesQueCambian,
  limpiarPerfil,
  limpiarPrecioConsulta,
  limpiarTarifas,
  solicitudesDePrecio,
  type TarifaPropia,
} from "../utils/clinica-medico";
import { miembroPorId } from "../../operacion/utils/equipo";
import { contextoDeAsignacion, crearTareaServidor } from "../../operacion/utils/tareas";
import { NECESIDADES, casoDelMedico, pedirAlEquipo } from "../../operacion/utils/coordinar";
import { ModeloNoDisponible } from "../../operacion/utils/modelo";
import {
  DOCS_CIRUGIA,
  datosDeConsulta,
  enlaceWhatsapp,
  folioConsulta,
  nombreCorto,
  pedidoParaFarmacia,
  texto,
  textoReferencia,
  validarSeguimiento,
  type Documento,
  type Seguimiento,
  frecuentesDeRecetas,
  recetasPorDiagnostico,
} from "../utils/consulta";
import { estructurarCirugia, estructurarDictado } from "../utils/dictado";
import { NO_SALE_DE_EJEMPLO, NO_EN_BLANCO, SIN_EJEMPLO, cambiarPrimeraVez, datosDeEjemplo, ejemploProbado, leerPrimeraVez, limpiarEdicionDeEjemplo } from "../utils/primera-vez";
import { MAX_TEXTO } from "../../paquete-cirugia/utils/solicitud";
import { resumenPractica } from "../utils/resumen-practica";
import { resumen as resumenDePractica } from "../../practica/utils/practica";
import { contextoConsulta, pensarConsulta } from "../utils/agente-consulta";
import { casosDelMedico } from "../utils/casos-medico";
import { PREFIJO_MARCA, marcaVigente } from "../utils/atrasados";
import { leerAlergenos, revisarAlergias, sin, sinConfirmar, sustanciasDeSal, type Conflicto } from "../utils/alergias-receta";
import { lugarDeConsulta } from "../../cuenta-medico/utils/lugares";
import { incluirCasosDePrueba } from "../../resumen/utils/datos";
import type { Adjunto } from "../../operacion/utils/modelo";
import { promises as fs } from "node:fs";

// `as any` hasta que `strapi develop` regenere types/generated con la colección nueva.
const UID = "api::consulta.consulta" as any;
const ID = /^[a-z0-9]{20,32}$/;
const POPULATE = {
  doctor: { fields: ["documentId", "doctorName", "credentials"] },
  autor: { fields: ["id", "username"] },
  caso: { fields: ["documentId", "caseNumber"] },
  farmacia: { fields: ["documentId", "nombre"] },
  cobroConsulta: { fields: ["documentId", "price"], populate: { medical_service: { fields: ["name"] } } },
  archivos: { fields: ["id", "name", "url", "mime", "size", "createdAt"] },
};

type Acceso = { userId: number; doctor: DoctorAsignado | null; todas: boolean; nombre: string };

async function acceso(ctx: any): Promise<Acceso | null> {
  const user = ctx.state.user;
  if (!user) {
    ctx.unauthorized();
    return null;
  }
  const [doctor, m] = await Promise.all([doctorDelUsuario(strapi, user.id), miembroPorId(strapi, user.id)]);
  // Dirección en su vista de médico (doctor propio presente) ve solo sus consultas, como cualquier médico.
  const todas = Boolean(m && ["direccion_medica", "direccion"].includes(m.nivel)) && !(doctor && !doctor.asistente);
  if (!doctor && !todas) {
    ctx.forbidden("Solo médicos o dirección médica.");
    return null;
  }
  // Quien asiste al doctor (user.asisteA) captura sus consultas: quedan del doctor y con ella de autora.
  return { userId: user.id, doctor, todas, nombre: esDoctor(doctor) ? doctor!.doctorName : doctor?.asistente ? `${m?.nombre ?? user.username} (asiste a ${doctor.doctorName})` : (m?.nombre ?? user.username) };
}

function filtroAcceso(a: Acceso) {
  if (a.todas) return {};
  return { $or: [{ autor: { id: a.userId } }, ...(a.doctor ? [{ doctor: { documentId: a.doctor.documentId } }] : [])] };
}

async function consultaVisible(a: Acceso, id: string) {
  if (!ID.test(String(id))) return null;
  const [c] = await strapi.documents(UID).findMany({ filters: { documentId: id, ...filtroAcceso(a) } as any, populate: POPULATE as any, limit: 1 });
  return c ?? null;
}

/** Siguiente folio del año; si dos chocan, el índice único lo rechaza y se reintenta. */
async function siguienteFolio(anio: number): Promise<string> {
  const n = await strapi.db.query(UID).count({ where: { folio: { $startsWith: `CON-${anio}-` } } });
  return folioConsulta(anio, n + 1);
}

async function documentoPorId(uid: string, documentId: unknown) {
  if (typeof documentId !== "string" || !ID.test(documentId)) return null;
  return strapi.db.query(uid).findOne({ where: { documentId }, select: ["id", "documentId"] });
}

/**
 * Productos de la farmacia por nombre, sal o indicación, con existencia en la
 * farmacia elegida (o central) y precio. Lo que hay va primero.
 */
async function buscarProductos(q: string, farmacia: string | null) {
  const filas = await strapi.db.query("api::product.product").findMany({
    where: {
      publishedAt: { $notNull: true },
      $or: [{ productName: { $containsi: q } }, { sal: { $containsi: q } }, { indicaciones: { nombre: { $containsi: q } } }],
    },
    select: ["documentId", "productName", "sal", "price", "priceMember", "conReceta", "stock_central", "posologia", "contenidoCantidad", "contenidoUnidad", "formaFarmaceutica"],
    populate: farmacia ? { pharmacy_stocks: { select: ["stock"], where: { pharmacy: { documentId: farmacia } } } } : {},
    limit: 40,
  });
  const vistos = new Set<string>();
  return filas
    .filter((p: any) => !vistos.has(p.documentId) && vistos.add(p.documentId))
    .map((p: any) => ({
      documentId: p.documentId,
      nombre: p.productName,
      sal: p.sal ?? null,
      presentacion: [p.formaFarmaceutica, p.contenidoCantidad ? `${p.contenidoCantidad} ${p.contenidoUnidad ?? ""}`.trim() : null].filter(Boolean).join(" · ") || null,
      precio: p.price ?? null,
      precioMiembro: p.priceMember ?? null,
      conReceta: Boolean(p.conReceta),
      posologia: p.posologia ?? null,
      existencia: farmacia ? (p.pharmacy_stocks ?? []).reduce((s: number, x: any) => s + (Number(x.stock) || 0), 0) : Number(p.stock_central) || 0,
    }))
    .sort((x: any, y: any) => Number(y.existencia > 0) - Number(x.existencia > 0) || x.nombre.localeCompare(y.nombre))
    .slice(0, 15);
}

// ── Alergias contra la receta, por sustancia ─────────────────────────────────

/** Sustancias de cada producto según el catálogo: principios activos de la composición y la sal. */
async function sustanciasDeProductos(ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const unicos = [...new Set(ids.filter((x) => ID.test(x)))];
  if (!unicos.length) return out;
  const filas = await strapi.db.query("api::product.product").findMany({
    where: { documentId: { $in: unicos } },
    select: ["documentId", "sal", "productName"],
    populate: { composicion: { populate: { principioActivo: { select: ["nombre"] } } } },
  });
  for (const p of filas as any[]) {
    const de = [...(out.get(p.documentId) ?? []), ...(p.composicion ?? []).map((c: any) => c?.principioActivo?.nombre).filter(Boolean), ...sustanciasDeSal(p.sal)];
    out.set(p.documentId, [...new Set(de.map((x: string) => String(x).trim()).filter(Boolean))]);
  }
  return out;
}

/** Revisa la receta contra las alergias anotadas. Una alergia a una marca se traduce por el catálogo. */
async function conflictosDeAlergia(alergias: string | null | undefined, receta: unknown): Promise<Conflicto[]> {
  const lineas = (Array.isArray(receta) ? receta : []).map((l: any) => ({ nombre: String(l?.nombre ?? ""), producto: typeof l?.producto === "string" ? l.producto : null, alergia: l?.alergia ?? null }));
  if (!lineas.length) return [];
  const a = leerAlergenos(alergias);
  if (!a.hayAlergia) return revisarAlergias(alergias, lineas, () => []);
  const sustancias = await sustanciasDeProductos(lineas.map((l) => l.producto).filter((x): x is string => Boolean(x)));
  const extra: Record<string, string[]> = {};
  for (const term of a.terminos.slice(0, 6)) {
    const prods = await strapi.db.query("api::product.product").findMany({ where: { productName: { $containsi: term } }, select: ["documentId"], limit: 3 });
    const ids = (prods as any[]).map((p) => p.documentId);
    const subs = await sustanciasDeProductos(ids);
    extra[term] = [...new Set([...subs.values()].flat())].filter((x) => sin(x) !== sin(term));
  }
  return revisarAlergias(alergias, lineas, (id) => sustancias.get(id) ?? [], extra);
}

/**
 * Pedido pendiente con un conflicto de alergia sin motivo: se retira del POS (`cancelado`) y se le avisa
 * al médico con una tarea para coordinación (llega aunque el cambio lo haya hecho otro o el catálogo).
 */
async function retirarSiHayConflicto(c: any, quien: string): Promise<{ consulta: any; aviso: string } | null> {
  const pendientes = sinConfirmar(await conflictosDeAlergia(c.alergias, c.receta));
  if (!pendientes.length) return null;
  const consulta = await strapi.documents(UID).update({ documentId: c.documentId, data: { pedidoEstado: "cancelado" } as any, populate: POPULATE as any });
  const detalle = pendientes.map((p) => `${p.nombre} (${p.motivo})`).join("; ");
  const aviso = `Retiré la receta de la farmacia: ${detalle}. Revísala y vuelve a enviarla.`;
  try {
    await crearTareaServidor(strapi, {
      casoDocumentId: c.caso?.documentId ?? null,
      titulo: `Receta ${c.folio} retirada de la farmacia por alergia: avisar a ${c.doctor?.doctorName ?? "su médico"}`.slice(0, 250),
      tipo: "seguimiento",
      vencimiento: hoyLocal(),
      prioridad: "alta",
      origen: "medico",
      motivo: `Cambio hecho por ${quien}. ${detalle}. El médico la revisa y la vuelve a enviar; la farmacia no la surte.`.slice(0, 1000),
      opKey: `alergia-retiro:${c.documentId}:${createHash("sha256").update(detalle).digest("hex").slice(0, 12)}`,
    });
  } catch (e) {
    strapi.log.warn(`[consulta] no se pudo crear el aviso de receta retirada ${c.folio}: ${String(e)}`);
  }
  return { consulta, aviso };
}

// ── Archivos para el agente de la consulta ────────────────────────────────────
const MIMES_ADJUNTO = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
const MAX_ADJUNTOS = 3;
const MAX_BYTES_ADJUNTO = 5 * 1024 * 1024;

const MAX_ARCHIVOS_CONSULTA = 20;

/**
 * Lee los archivos del multipart en memoria para el modelo y, si se pasa
 * `guardar`, los sube antes de borrar el temporal (dic-2026: el doctor adjunta
 * la receta o el estudio y espera encontrarlo después en la consulta).
 */
async function leerAdjuntos(valor: any, guardar?: (archivos: any[]) => Promise<void>): Promise<{ adjuntos: Adjunto[] } | { error: string }> {
  const archivos = (Array.isArray(valor) ? valor : valor ? [valor] : []) as any[];
  try {
    if (archivos.length > MAX_ADJUNTOS) return { error: `Máximo ${MAX_ADJUNTOS} archivos a la vez.` };
    const adjuntos: Adjunto[] = [];
    for (const f of archivos) {
      const mime = String(f?.mimetype ?? f?.type ?? "");
      if (!(MIMES_ADJUNTO as readonly string[]).includes(mime)) return { error: "Solo fotos (JPG, PNG, WebP) o PDF." };
      if (Number(f?.size ?? 0) > MAX_BYTES_ADJUNTO) return { error: "Cada archivo debe pesar menos de 5 MB." };
      const datos = await fs.readFile(f.filepath ?? f.path);
      adjuntos.push({ mime: mime as Adjunto["mime"], base64: datos.toString("base64") });
    }
    if (guardar && archivos.length) await guardar(archivos);
    return { adjuntos };
  } finally {
    await Promise.all(archivos.map((f) => fs.unlink(f?.filepath ?? f?.path).catch(() => {})));
  }
}

// ── Clínica digital del médico ────────────────────────────────────────────────
const PERFIL_CAMPOS = [...Object.keys(CAMPOS_PERFIL), "startAvailability", "closedAvailability", "priceCon", "doctorName", "slug"];

/** Lo que el médico ve y edita de su perfil, con sus tarifas y las solicitudes de precio abiertas. */
async function clinicaDe(docId: string) {
  const [doctor, filas, abiertas] = await Promise.all([
    strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: docId, publishedAt: { $notNull: true } }, select: PERFIL_CAMPOS })
      .then((d: any) => d ?? strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: docId }, select: PERFIL_CAMPOS })),
    strapi.db.query("api::service-rate.service-rate").findMany({
      where: { doctor: { documentId: docId } },
      select: ["documentId", "price", "duration_min", "package_label", "tituloTarjeta"],
      populate: { medical_service: { select: ["name"] }, clinic: { select: ["title"] } },
      limit: 60,
    }),
    strapi.db.query("api::tarea.tarea").findMany({
      where: { opKey: { $startsWith: `tarifa:${docId}:` }, estado: { $in: ["pendiente", "en_curso", "bloqueada"] } },
      select: ["documentId", "motivo", "createdAt"],
      orderBy: { id: "desc" },
      limit: 5,
    }),
  ]);
  const vistos = new Set<string>();
  const tarifas: (TarifaPropia & { lugar: string | null })[] = filas
    .filter((t: any) => !vistos.has(t.documentId) && vistos.add(t.documentId))
    .map((t: any) => ({
      documentId: t.documentId,
      nombre: t.tituloTarjeta || t.medical_service?.name || t.package_label || "Servicio",
      precio: t.price == null ? null : Number(t.price),
      duracion: t.duration_min ?? null,
      lugar: t.clinic?.title ?? null,
    }))
    .sort((x, y) => x.nombre.localeCompare(y.nombre, "es"));
  const perfil: Record<string, string | null> = {};
  for (const k of [...Object.keys(CAMPOS_PERFIL), "startAvailability", "closedAvailability"]) {
    const v = doctor?.[k];
    perfil[k] = v == null ? null : k.endsWith("Availability") ? String(v).slice(0, 5) : String(v);
  }
  return {
    nombre: doctor?.doctorName ?? null,
    slug: doctor?.slug ?? null,
    precioConsulta: doctor?.priceCon == null ? null : Number(doctor.priceCon),
    perfil,
    tarifas,
    solicitudes: abiertas.map((t: any) => ({
      documentId: t.documentId,
      lineas: String(t.motivo ?? "").split("\n").filter((l: string) => l.startsWith("• ")).map((l: string) => l.slice(2)),
      fecha: t.createdAt,
    })),
  };
}

// ── Inicio del médico en una sola lectura (28-dic-2026, Dr. Parra: «lenta») ──────────────────
// Inicio hacía ~11 peticiones desde el frontend y luego abría hasta 10 casos uno por uno (26
// lecturas por carga). Aquí se juntan: cada parte llama a la misma acción de siempre con la sesión
// del médico (`llamar`), así que permisos y alcance no cambian; solo se ahorran los viajes de red.
// `partes=hoy` (lo que se pinta primero) o `partes=resto` (lo de abajo); sin `partes`, todo.
const PARTES_HOY = ["membrete", "practica", "consultas", "casos", "perfil", "avisos", "cirugias"] as const;
const PARTES_RESTO = ["resumen", "clinica", "primeraVez", "paquetes"] as const;
const MAX_CIRUGIAS = 10;
type Parte = { ok: true; data: any } | { ok: false; status: number; error: string };
const parteDe = (r: Respuesta): Parte => (r.status >= 200 && r.status < 300 ? { ok: true, data: r.body?.data ?? null } : { ok: false, status: r.status, error: r.mensaje ?? r.body?.error?.message ?? `No se pudo (${r.status}).` });

async function inicioDelMedico(user: { id: number }, partes: Set<string>) {
  const pedir = async (uid: string, accion: string, params: Record<string, string> = {}): Promise<Parte> => {
    try {
      return parteDe(await llamar(strapi, uid, accion, user, params));
    } catch (e: any) {
      return { ok: false, status: e?.status ?? 500, error: e?.message ?? "Error" };
    }
  };
  const C = "api::consulta.consulta";
  const tareas: Record<string, () => Promise<Parte>> = {
    membrete: () => pedir(C, "membrete"),
    practica: () => pedir("api::practica.practica", "mia"),
    consultas: () => pedir(C, "listar"),
    perfil: () => pedir("api::paquete-cirugia.paquete-cirugia", "miPerfil"),
    avisos: () => pedir("api::entrega.aviso-medico", "listar"),
    resumen: () => pedir(C, "resumen"),
    clinica: () => pedir(C, "clinica"),
    primeraVez: () => pedir(C, "primeraVez"),
    paquetes: () => pedir("api::paquete-cirugia.paquete-cirugia", "mios"),
  };
  const nombres = Object.keys(tareas).filter((k) => partes.has(k));
  const [valores, casos] = await Promise.all([
    Promise.all(nombres.map((k) => tareas[k]())),
    partes.has("casos") || partes.has("cirugias") ? pedir(C, "casos") : Promise.resolve(null),
  ]);
  const out: Record<string, unknown> = Object.fromEntries(nombres.map((k, i) => [k, valores[i]]));
  if (partes.has("casos")) out.casos = casos;
  // Cirugías: la vista del paquete de los primeros casos, en el mismo proceso (antes, una petición por caso).
  if (partes.has("cirugias")) {
    const lista: any[] = casos?.ok && Array.isArray(casos.data) ? casos.data.slice(0, MAX_CIRUGIAS) : [];
    const vistas = await Promise.all(lista.map((s) => pedir("api::paquete-cirugia.paquete-cirugia", "verCaso", { caso: String(s.caso) })));
    out.cirugias = { ok: true, data: lista.map((s, i) => ({ caso: s.caso, vista: vistas[i].ok ? (vistas[i] as any).data : null })) };
  }
  return out;
}

/** Hoja abierta en la que no se escribió nada (el membrete se llena solo y no cuenta). */
const CON_CONTENIDO = ["pacienteNombre", "pacienteTelefono", "pacienteEdad", "alergias", "motivo", "antecedentes", "exploracion", "diagnostico", "plan", "indicaciones", "signos", "receta", "documentos", "seguimientos", "archivos"];
const sinNada = (c: any) => !c.esEjemplo && CON_CONTENIDO.every((k) => !c[k] || (typeof c[k] === "object" ? Object.values(c[k]).filter(Boolean).length === 0 : !String(c[k]).trim()));

export default factories.createCoreController("api::consulta.consulta" as any, () => ({
  /** `GET /consultas/doctor/inicio?partes=hoy|resto`: Inicio del médico en una sola lectura. */
  async inicio(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const p = String(ctx.query?.partes ?? "");
    const partes = new Set<string>(p === "hoy" ? PARTES_HOY : p === "resto" ? PARTES_RESTO : [...PARTES_HOY, ...PARTES_RESTO]);
    ctx.set("Cache-Control", "no-store");
    ctx.body = { data: await inicioDelMedico({ id: user.id, ...user }, partes) };
  },

  async listar(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const q = texto(ctx.query?.q, 80);
    const filtros: any = { ...filtroAcceso(a) };
    if (q) filtros.$and = [{ $or: [{ pacienteNombre: { $containsi: q } }, { folio: { $containsi: q } }, { pacienteTelefono: { $contains: q.replace(/\D/g, "") || q } }] }];
    const filas = await strapi.documents(UID).findMany({
      filters: filtros,
      fields: ["folio", "fecha", "estado", "pacienteNombre", "pacienteEdad", "diagnostico", "pedidoEstado", "esEjemplo"],
      sort: ["fecha:desc", "id:desc"],
      limit: 50,
    });
    ctx.body = { data: filas };
  },

  async ver(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const c = await consultaVisible(a, ctx.params.id);
    if (!c) return ctx.notFound("Consulta no encontrada.");
    ctx.body = { data: c };
  },

  /**
   * Guarda los datos de receta del médico en su usuario (`membreteMedico`, privado), para que
   * valgan aunque no tenga consulta abierta (22-dic-2026: editarlos desde el menú se perdía al
   * recargar). Solo los campos del membrete, en texto corto.
   */
  async guardarMembrete(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    // Cédula y especialidad son del doctor: quien le asiste las usa, no las cambia.
    if (a.doctor?.asistente) return ctx.forbidden("Los datos de receta los guarda el doctor.");
    const m = limpiarMembrete(ctx.request.body?.data ?? ctx.request.body);
    if (!m) return ctx.badRequest("Datos del membrete inválidos.");
    await strapi.db.query("plugin::users-permissions.user").update({ where: { id: a.userId }, data: { membreteMedico: m } });
    ctx.body = { data: m };
  },

  /**
   * Servicios, horario y tarifas de su clínica digital (Mi práctica → Servicios y tarifas). Lo que
   * ve el paciente en su perfil más las solicitudes de precio que siguen abiertas.
   */
  async clinica(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    if (!a.doctor) return ctx.forbidden("Tu usuario aún no está ligado a un perfil de médico.");
    ctx.body = { data: { ...(await clinicaDe(a.doctor.documentId)), puedeEditar: esDoctor(a.doctor) } };
  },

  /**
   * Guarda lo suyo: texto del perfil y duraciones se publican; los precios se vuelven una
   * solicitud para coordinación (ver `utils/clinica-medico.ts`). Solo el doctor: quien le asiste ve.
   */
  async guardarClinica(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    if (!a.doctor) return ctx.forbidden("Tu usuario aún no está ligado a un perfil de médico.");
    if (!esDoctor(a.doctor)) return ctx.forbidden("Los servicios y tarifas los cambia el doctor.");
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const docId = a.doctor.documentId;
    const actual = await clinicaDe(docId);
    const perfil = limpiarPerfil(body.perfil);
    if (typeof perfil === "string") return ctx.badRequest(perfil);
    const precioConsulta = limpiarPrecioConsulta(body.precioConsulta);
    if (typeof precioConsulta === "string") return ctx.badRequest(precioConsulta);
    const cambios = limpiarTarifas(body.tarifas, actual.tarifas);
    if (typeof cambios === "string") return ctx.badRequest(cambios);
    const nota = texto(body.nota, 500);

    // Perfil: en el borrador y en la versión publicada a la vez (por documentId), sin publicar
    // otros cambios del borrador que coordinación tenga a medias en el admin.
    if (Object.keys(perfil).length) {
      await strapi.db.query("api::doctor.doctor").updateMany({ where: { documentId: docId }, data: perfil });
    }
    const duraciones = duracionesQueCambian(actual.tarifas, cambios);
    for (const d of duraciones) {
      await strapi.db.query("api::service-rate.service-rate").update({ where: { documentId: d.documentId }, data: { duration_min: d.duracion } });
    }

    const pedidos = solicitudesDePrecio(actual.precioConsulta, precioConsulta, actual.tarifas, cambios);
    let solicitud: string | null = null;
    if (pedidos.length) {
      const hoy = hoyLocal();
      const huella = createHash("sha1").update(pedidos.map((p) => p.clave).sort().join("|")).digest("hex").slice(0, 10);
      const alta = await crearTareaServidor(strapi, {
        titulo: `Cambio de tarifas que pide ${a.doctor.doctorName}`.slice(0, 250),
        tipo: "comercial",
        vencimiento: sumarDias(hoy, 2),
        origen: "medico",
        motivo: [
          "Lo pidió desde Mi práctica → Servicios y tarifas. Revisar que cuadre con las páginas de la red, los paquetes y el POS, y aplicarlo en el admin (Doctor → priceCon / Service rate → price).",
          ...pedidos.map((p) => `• ${p.texto}`),
          nota ? `Nota del médico: «${nota}»` : null,
        ].filter(Boolean).join("\n").slice(0, 1000),
        opKey: `tarifa:${docId}:${huella}`,
        autorId: a.userId,
      });
      solicitud = alta.documentId;
    }
    strapi.log.info(`[clinica-medico] ${docId}: perfil ${Object.keys(perfil).join(",") || "-"}, duraciones ${duraciones.length}, precios pedidos ${pedidos.length}`);
    ctx.body = {
      data: { ...(await clinicaDe(docId)), puedeEditar: true },
      meta: { guardado: Object.keys(perfil).length + duraciones.length, preciosPedidos: pedidos.length, solicitud },
    };
  },

  /** Datos para la hoja: los guardados en su configuración, el último membrete que usó o su ficha. */
  async membrete(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    // En paralelo: son lecturas independientes y la pantalla espera a todas.
    const [[ultima], doctor, farmacias, consultas, [conFarmacia], recientes] = await Promise.all([
      strapi.documents(UID).findMany({
        filters: { autor: { id: a.userId }, membrete: { $notNull: true } } as any,
        fields: ["membrete"],
        sort: ["id:desc"],
        limit: 1,
      }),
      a.doctor ? strapi.db.query("api::doctor.doctor").findOne({ where: { documentId: a.doctor.documentId }, select: ["doctorName", "credentials", "location"], populate: { services: { select: ["serviceName"] } } }) : Promise.resolve(null),
      // Con el color de su marca (el mismo del POS): la pantalla del doctor toma el de su farmacia.
      strapi.db.query("api::pharmacy.pharmacy").findMany({ where: { estado: "activo" }, select: ["documentId", "nombre"], populate: { marca: { select: ["colorPrincipal"] } }, orderBy: { nombre: "asc" } }),
      a.doctor
        ? strapi.db.query("api::service-rate.service-rate").findMany({
            where: { doctor: { documentId: a.doctor.documentId } },
            select: ["documentId", "price"],
            populate: { medical_service: { select: ["name"] } },
            limit: 20,
          })
        : Promise.resolve([]),
      // Farmacia por omisión del doctor: la de su última receta enviada (dic-2026, Dr. Parra: que el
      // doctor no tenga que elegirla). Sin schema nuevo: se aprende de lo que ya hizo.
      strapi.db.query("api::consulta.consulta").findMany({
        where: { autor: { id: a.userId }, farmacia: { id: { $notNull: true } } },
        select: ["id"],
        populate: { farmacia: { select: ["documentId", "estado"] } },
        orderBy: { id: "desc" },
        limit: 1,
      }),
      // Sus recetas recientes: de ahí salen sus medicamentos frecuentes (receta en un toque).
      strapi.db.query(UID).findMany({ where: { autor: { id: a.userId }, receta: { $notNull: true }, ...SIN_EJEMPLO }, select: ["receta", "diagnostico"], orderBy: { id: "desc" }, limit: 150 }),
    ]);
    // Quien asiste al doctor imprime con los datos de receta que guardó el doctor en su cuenta.
    const guardado = await strapi.db.query("plugin::users-permissions.user").findOne({
      where: a.doctor?.asistente ? { doctor: { documentId: a.doctor.documentId } } : { id: a.userId },
      select: ["membreteMedico"],
    });
    const activa = (id?: string) => (id && farmacias.some((f: any) => f.documentId === id) ? id : null);
    ctx.body = {
      data: {
        membrete: limpiarMembrete(guardado?.membreteMedico) ?? ultima?.membrete ?? { nombre: doctor?.doctorName ?? a.nombre, especialidad: especialidadDeFicha(doctor), ...cedulaDeFicha(doctor), direccion: doctor?.location ?? null },
        farmacias: farmacias.map((f: any) => ({ documentId: f.documentId, nombre: f.nombre, color: f.marca?.colorPrincipal ?? null })),
        frecuentes: frecuentesDeRecetas(recientes.map((c: any) => c.receta)),
        porDiagnostico: recetasPorDiagnostico(recientes),
        farmaciaPorOmision: activa(conFarmacia?.farmacia?.documentId) ?? (farmacias.length === 1 ? farmacias[0].documentId : null),
        cobros: consultas.map((s: any) => ({ documentId: s.documentId, nombre: s.medical_service?.name ?? "Consulta", precio: s.price })),
      },
    };
  },

  /**
   * «Tu clínica virtual»: cifras del doctor (consultas, pacientes, recetas, envíos a farmacia,
   * citas que llegaron por la página y horas de práctica), este mes contra el anterior, y sus
   * consultas por semana (8). Solo lo suyo; dirección sin ficha ve las consultas que escribió.
   */
  /**
   * Primera vez del médico: si la saltó (por cuenta, `user.primeraVezMedico`) y su paciente de
   * EJEMPLO, si ya lo abrió y si ya escribió algo en él. Quien asiste al doctor guarda la suya.
   */
  async primeraVez(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const [u, [ej]] = await Promise.all([
      strapi.db.query("plugin::users-permissions.user").findOne({ where: { id: a.userId }, select: ["primeraVezMedico"] }),
      strapi.documents(UID).findMany({ filters: { autor: { id: a.userId }, esEjemplo: true } as any, fields: ["documentId", "motivo", "diagnostico", "plan", "receta", "documentos"] as any, sort: "createdAt:desc", limit: 1 }),
    ]);
    ctx.body = { data: { ...leerPrimeraVez(u?.primeraVezMedico), ejemplo: ej ? { documentId: ej.documentId, probado: ejemploProbado(ej as any) } : null } };
  },

  async guardarPrimeraVez(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const u = await strapi.db.query("plugin::users-permissions.user").findOne({ where: { id: a.userId }, select: ["id", "primeraVezMedico"] });
    const nuevo = cambiarPrimeraVez(u?.primeraVezMedico, ctx.request.body?.data, new Date());
    if (!nuevo) return ctx.badRequest("Indica si la saltaste (sí o no).");
    await strapi.db.query("plugin::users-permissions.user").update({ where: { id: a.userId }, data: { primeraVezMedico: nuevo } });
    ctx.body = { data: nuevo };
  },

  async resumen(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const ahora = new Date();
    const desde = new Date(ahora.getTime() - 120 * 86_400_000).toISOString();
    const [consultas, citasDeCaso, citas, practicas] = await Promise.all([
      strapi.db.query(UID).findMany({
        where: { $and: [{ $or: [{ autor: { id: a.userId } }, ...(a.doctor ? [{ doctor: { documentId: a.doctor.documentId } }] : [])] }, SIN_EJEMPLO, NO_EN_BLANCO], createdAt: { $gte: desde } },
        select: ["fecha", "createdAt", "pacienteNombre", "pacienteTelefono", "pedidoEstado", "receta"],
        limit: 3000,
      }),
      a.doctor
        ? strapi.db.query("api::case.case").findMany({ where: { selected_doctor: { documentId: a.doctor.documentId }, source: "farmacia_cita", createdAt: { $gte: desde } }, select: ["createdAt"], limit: 2000 })
        : Promise.resolve([]),
      // Las del agendador que apartó el paciente (no las que captura el equipo).
      a.doctor
        ? strapi.db.query("api::cita.cita").findMany({ where: { doctor: { documentId: a.doctor.documentId }, origen: { $ne: "panel" }, createdAt: { $gte: desde } }, select: ["createdAt"], limit: 2000 })
        : Promise.resolve([]),
      a.doctor
        ? strapi.documents("api::practica.practica").findMany({ filters: { doctor: { documentId: a.doctor.documentId }, abiertaEn: { $gte: desde } } as any, limit: 500 })
        : Promise.resolve([]),
    ]);
    const conMinutos = (practicas as any[]).map((p) => ({ abiertaEn: p.abiertaEn, minutos: resumenDePractica(p, ahora).minutos }));
    ctx.body = { data: resumenPractica(consultas as any[], [...(citasDeCaso as any[]), ...(citas as any[])], conMinutos, ahora) };
  },

  async crear(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const body = ctx.request.body?.data ?? {};
    const ahora = new Date();
    const ejemplo = body.esEjemplo === true;
    // Paciente de EJEMPLO (primera vez): uno por cuenta; si ya existe, se abre el mismo.
    if (ejemplo) {
      const [previo] = await strapi.documents(UID).findMany({ filters: { autor: { id: a.userId }, esEjemplo: true } as any, populate: POPULATE as any, sort: "createdAt:desc", limit: 1 });
      if (previo) {
        ctx.body = { data: previo };
        return;
      }
    }
    const datos: any = { ...datosDeConsulta(body, ahora), fecha: ahora.toISOString(), autor: a.userId, estado: "borrador", pedidoEstado: "sin_pedido" };
    if (a.doctor) datos.doctor = a.doctor.documentId;
    if (ejemplo) Object.assign(datos, datosDeEjemplo());
    // Un doctor (o quien le asiste) solo liga la consulta a un caso suyo. El ejemplo, a ninguno.
    const caso = ejemplo ? null : a.todas ? await documentoPorId("api::case.case", body.caso) : await casoVisible(strapi, body.caso, a.doctor);
    if (caso) datos.caso = caso.documentId;
    // Desde la carátula del médico general: en qué farmacia consulta y su tarifa. No manda nada al POS.
    if (!ejemplo && body.lugar && esDoctor(a.doctor)) {
      const lugar = await lugarDeConsulta(a.userId, a.doctor!, body.lugar);
      if (lugar) {
        const donde = { farmacia: lugar.farmacia, ...(lugar.tarifa ? { cobroConsulta: lugar.tarifa } : {}) };
        Object.assign(datos, donde);
        // Su hoja en blanco se vuelve a usar (ni doble toque ni «Sin nombre» de más), pero solo en la
        // pantalla que la apartó: con celular y computadora abiertos no se mezclan dos pacientes.
        const pantalla = typeof body.pantalla === "string" && FORMATO_OPKEY.test(body.pantalla) ? body.pantalla.slice(0, 60) : null;
        if (pantalla && !datos.pacienteNombre && !caso) {
          datos.apartadaPor = pantalla;
          const recientes = await strapi.documents(UID).findMany({
            filters: { autor: { id: a.userId }, doctor: { documentId: a.doctor!.documentId }, apartadaPor: pantalla, estado: "borrador", pedidoEstado: "sin_pedido", caso: { id: { $null: true } }, fecha: { $gte: new Date(ahora.getTime() - 12 * 3600_000).toISOString() } } as any,
            populate: POPULATE as any,
            sort: "fecha:desc",
            limit: 5,
          });
          const enBlanco = recientes.find(sinNada);
          if (enBlanco) {
            ctx.body = { data: await strapi.documents(UID).update({ documentId: enBlanco.documentId, data: { ...donde, fecha: ahora.toISOString() } as any, populate: POPULATE as any }) };
            return;
          }
        }
      }
    }
    for (let intento = 0; intento < 3; intento++) {
      datos.folio = await siguienteFolio(Number(hoyLocal(ahora).slice(0, 4)));
      try {
        const c = await strapi.documents(UID).create({ data: datos, populate: POPULATE as any });
        ctx.body = { data: c };
        return;
      } catch (error: any) {
        if (!/unique/i.test(String(error?.message))) throw error;
      }
    }
    return ctx.conflict("No se pudo asignar folio; intenta de nuevo.");
  },

  async actualizar(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const c = await consultaVisible(a, ctx.params.id);
    if (!c) return ctx.notFound("Consulta no encontrada.");
    const body = ctx.request.body?.data ?? {};
    let datos: any = datosDeConsulta(body, new Date());
    if (c.esEjemplo) {
      datos = limpiarEdicionDeEjemplo(datos);
      if ("cobroConsulta" in body) datos.cobroConsulta = (await documentoPorId("api::service-rate.service-rate", body.cobroConsulta))?.documentId ?? null;
      ctx.body = { data: await strapi.documents(UID).update({ documentId: c.documentId, data: datos, populate: POPULATE as any }) };
      return;
    }
    // Los documentos de cirugía (firmados en el paquete del caso) se conservan tal cual.
    if (Array.isArray(datos.documentos)) datos.documentos = [...datos.documentos, ...(Array.isArray(c.documentos) ? c.documentos : []).filter((d: any) => DOCS_CIRUGIA.includes(d?.tipo))];
    if ("caso" in body) datos.caso = (a.todas ? await documentoPorId("api::case.case", body.caso) : await casoVisible(strapi, body.caso, a.doctor))?.documentId ?? null;
    if ("cobroConsulta" in body) datos.cobroConsulta = (await documentoPorId("api::service-rate.service-rate", body.cobroConsulta))?.documentId ?? null;
    let r = await strapi.documents(UID).update({ documentId: c.documentId, data: datos, populate: POPULATE as any });
    // Con el pedido ya en la farmacia, un cambio de receta o alergias se vuelve a revisar aquí: con un
    // conflicto sin motivo, el pedido se retira del POS y se le avisa al médico.
    if (c.pedidoEstado === "pendiente" && ("receta" in datos || "alergias" in datos)) {
      const retiro = await retirarSiHayConflicto(r, a.nombre);
      if (retiro) {
        r = retiro.consulta;
        ctx.body = { data: r, aviso: retiro.aviso };
        return;
      }
    }
    ctx.body = { data: r };
  },

  /** Manda la receta a una farmacia: aparece en su POS como pedido pendiente. */
  async pedido(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const c: any = await consultaVisible(a, ctx.params.id);
    if (!c) return ctx.notFound("Consulta no encontrada.");
    if (c.esEjemplo) return ctx.badRequest(NO_SALE_DE_EJEMPLO);
    const body = ctx.request.body?.data ?? {};
    if (body.cancelar === true) {
      if (c.pedidoEstado !== "pendiente") return ctx.badRequest("No hay un pedido pendiente que cancelar.");
      const r = await strapi.documents(UID).update({ documentId: c.documentId, data: { pedidoEstado: "cancelado" } as any, populate: POPULATE as any });
      ctx.body = { data: r };
      return;
    }
    if (c.pedidoEstado === "surtido") return ctx.badRequest("Esta receta ya se surtió.");
    const farmacia = await strapi.db.query("api::pharmacy.pharmacy").findOne({ where: { documentId: String(body.farmacia ?? ""), estado: "activo" }, select: ["documentId", "nombre"] });
    if (!farmacia) return ctx.badRequest("Elige una farmacia activa.");
    if (!(Array.isArray(c.receta) && c.receta.length) && !c.cobroConsulta) return ctx.badRequest("La receta está vacía.");
    // Alergias: ningún conflicto sale al POS sin que el médico lo confirme con su motivo.
    const pendientes = sinConfirmar(await conflictosDeAlergia(c.alergias, c.receta));
    if (pendientes.length) {
      ctx.status = 409;
      ctx.body = {
        error: { status: 409, name: "AlergiaSinConfirmar", message: `Revisa las alergias: ${pendientes.map((p) => `${p.nombre} (${p.motivo})`).join("; ")}. Para dejarlo, confirma con tu motivo.` },
        conflictos: pendientes,
      };
      return;
    }
    const r = await strapi.documents(UID).update({
      documentId: c.documentId,
      data: { farmacia: farmacia.documentId, pedidoEstado: "pendiente", pedidoEn: new Date().toISOString() } as any,
      populate: POPULATE as any,
    });
    ctx.body = { data: r, aviso: `Pedido enviado a ${farmacia.nombre}: lo verán en «Recetas» del POS.` };
  },

  /**
   * Seguimiento: se guarda en la consulta, queda una tarea para coordinación en
   * la fecha (para que alguien confirme que el paciente contestó) y se devuelve
   * el enlace de WhatsApp con el mensaje para que el doctor lo mande él.
   */
  async seguimiento(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const c: any = await consultaVisible(a, ctx.params.id);
    if (!c) return ctx.notFound("Consulta no encontrada.");
    if (c.esEjemplo) return ctx.badRequest(NO_SALE_DE_EJEMPLO);
    const hoy = hoyLocal();
    const v = validarSeguimiento(ctx.request.body?.data, hoy);
    if (typeof v === "string") return ctx.badRequest(v);
    const ctxA = await contextoDeAsignacion(strapi, hoy);
    const alta = await crearTareaServidor(
      strapi,
      {
        casoDocumentId: c.caso?.documentId ?? null,
        titulo: `Seguimiento de consulta ${c.folio}: ${nombreCorto(c.pacienteNombre)}`,
        tipo: "seguimiento",
        vencimiento: v.fecha,
        origen: "medico",
        motivo: [`Lo pidió ${a.nombre}.`, c.pacienteTelefono ? `Tel. ${c.pacienteTelefono}.` : null, `Mensaje: «${v.mensaje}»`].filter(Boolean).join(" ").slice(0, 1000),
        opKey: `consulta:seg:${c.documentId}:${v.fecha}`,
        autorId: a.userId,
      },
      ctxA,
    );
    const seg: Seguimiento = { fecha: v.fecha, mensaje: v.mensaje, creadoEn: new Date().toISOString(), tarea: alta?.documentId ?? null };
    const lista = [...(Array.isArray(c.seguimientos) ? c.seguimientos : []), seg].slice(-30);
    const r = await strapi.documents(UID).update({ documentId: c.documentId, data: { seguimientos: lista } as any, populate: POPULATE as any });
    if (c.caso?.documentId) {
      try {
        await strapi.service("api::actividad.actividad").registrar({
          casoDocumentId: c.caso.documentId,
          autorId: a.userId,
          tipo: "nota",
          texto: `Seguimiento de la consulta ${c.folio} para el ${v.fecha}: «${v.mensaje}»`.slice(0, 2000),
          opKey: `consulta:seg:${c.documentId}:${v.fecha}`.slice(0, 200),
        });
      } catch (error: any) {
        strapi.log.warn(`[consulta] bitácora del seguimiento ${c.folio}: ${error.message}`);
      }
    }
    ctx.body = { data: r, whatsapp: enlaceWhatsapp(c.pacienteTelefono, v.mensaje) };
  },

  /** Referir: hoja de referencia en la consulta + tarea para que coordinación agende. */
  async referir(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const c: any = await consultaVisible(a, ctx.params.id);
    if (!c) return ctx.notFound("Consulta no encontrada.");
    if (c.esEjemplo) return ctx.badRequest(NO_SALE_DE_EJEMPLO);
    const body = ctx.request.body?.data ?? {};
    const especialidad = texto(body.especialidad, 120);
    const motivo = texto(body.motivo, 1000);
    if (!especialidad || !motivo) return ctx.badRequest("Indica la especialidad y el motivo de la referencia.");
    const hoy = hoyLocal();
    const urgente = body.urgente === true;
    const alta = await crearTareaServidor(
      strapi,
      {
        casoDocumentId: c.caso?.documentId ?? null,
        titulo: `Referencia de consulta ${c.folio}: agendar ${especialidad} para ${nombreCorto(c.pacienteNombre)}`.slice(0, 200),
        tipo: "seguimiento",
        vencimiento: hoy,
        prioridad: urgente ? "urgente" : "alta",
        origen: "medico",
        motivo: [`Refiere ${a.nombre}.`, c.pacienteTelefono ? `Tel. ${c.pacienteTelefono}.` : null, `Motivo: ${motivo}`].filter(Boolean).join(" ").slice(0, 1000),
        opKey: `consulta:ref:${c.documentId}:${especialidad.toLowerCase().replace(/\W+/g, "-")}`.slice(0, 200),
        autorId: a.userId,
      },
      await contextoDeAsignacion(strapi, hoy),
    );
    const doc: Documento = { tipo: "referencia", titulo: `Referencia a ${especialidad}`, texto: textoReferencia(c, especialidad, motivo, hoy), creadoEn: new Date().toISOString() };
    const r = await strapi.documents(UID).update({
      documentId: c.documentId,
      data: { documentos: [...(Array.isArray(c.documentos) ? c.documentos : []), doc].slice(-40) } as any,
      populate: POPULATE as any,
    });
    ctx.body = { data: r, tarea: alta?.documentId ?? null };
  },

  /**
   * «Lo que Lymbika resuelve por ti»: los casos del médico (su ficha en `selected_doctor` o ligados
   * a sus consultas) con cada encargo al equipo, cotización, cita y cirugía (`utils/casos-medico`).
   * Solo lectura; sin notas internas ni tareas confidenciales. Dirección sin ficha ve los ligados
   * a las consultas que escribió. En producción no salen los casos de prueba.
   */
  async casos(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const ligadas = await strapi.db.query(UID).findMany({
      where: { $or: [{ autor: { id: a.userId } }, ...(a.doctor ? [{ doctor: { documentId: a.doctor.documentId } }] : [])], caso: { id: { $notNull: true } } },
      select: ["id"],
      populate: { caso: { select: ["documentId"] } },
      orderBy: { id: "desc" },
      limit: 300,
    });
    const ids = [...new Set(ligadas.map((c: any) => c.caso?.documentId).filter(Boolean))];
    const alcance = [...(a.doctor ? [{ selected_doctor: { documentId: a.doctor.documentId } }, { doctorReferente: { documentId: a.doctor.documentId } }] : []), ...(ids.length ? [{ documentId: { $in: ids } }] : [])];
    if (!alcance.length) return (ctx.body = { data: [] });
    const desde = new Date(Date.now() - 120 * 86_400_000).toISOString();
    const filas = await strapi.db.query("api::case.case").findMany({
      where: {
        $or: alcance,
        updatedAt: { $gte: desde },
        // Como el resto de la operación; `$or` con null porque un caso viejo puede no tener el campo.
        ...(incluirCasosDePrueba() ? {} : { $and: [{ $or: [{ isTest: false }, { isTest: { $null: true } }] }] }),
      },
      select: ["documentId", "caseNumber", "fullName", "estado", "source", "cotizaciones", "quoteAmount", "quotePresented", "quoteValidUntil", "citaConsulta", "citaConfirmada", "surgeryDate", "surgeryDateConfirmed", "cirugiaRealizadaEn", "updatedAt"],
      orderBy: { updatedAt: "desc" },
      limit: 80,
    });
    const tareas = filas.length
      ? await strapi.db.query("api::tarea.tarea").findMany({
          where: { caso: { documentId: { $in: filas.map((f: any) => f.documentId) } }, estado: { $ne: "cancelada" } },
          select: ["titulo", "estado", "aceptacion", "vencimiento", "completadaEn", "confidencial", "origen", "createdAt"],
          populate: { caso: { select: ["documentId"] }, responsable: { select: ["firstName", "username"] } },
          orderBy: { id: "desc" },
          limit: 600,
        })
      : [];
    const porCaso = new Map<string, any[]>();
    for (const t of tareas as any[]) {
      const k = t.caso?.documentId;
      if (k) porCaso.set(k, [...(porCaso.get(k) ?? []), t]);
    }
    // Lo que él ya marcó como atendido y lo respondido en «¿Ya se realizó?» (bitácora del caso).
    const marcas = filas.length
      ? await strapi.db.query("api::actividad.actividad").findMany({
          where: { caso: { documentId: { $in: filas.map((f: any) => f.documentId) } }, $or: [{ opKey: { $startsWith: PREFIJO_MARCA } }, { opKey: { $startsWith: "cirugia-realizada:" } }] },
          select: ["opKey", "datos"],
          populate: { caso: { select: ["documentId"] } },
          orderBy: { id: "desc" },
          limit: 600,
        })
      : [];
    const deCaso = (id: string, prefijo: string) => (marcas as any[]).filter((m) => m.caso?.documentId === id && m.opKey.startsWith(prefijo)).map((m) => m.datos).filter(Boolean);
    const ahora = new Date();
    const conTodo = filas.map((f: any) => ({
      ...f,
      tareas: porCaso.get(f.documentId) ?? [],
      atendidoEn: a.doctor ? (marcaVigente(deCaso(f.documentId, PREFIJO_MARCA).filter((m: any) => m.que !== "mover"), a.doctor.documentId)?.en ?? null) : null,
      registro: deCaso(f.documentId, "cirugia-realizada:"),
    }));
    ctx.body = { data: casosDelMedico(conTodo, hoyLocal(ahora), ahora).slice(0, 40) };
  },

  /**
   * «Coordinar con Lymbika» (visión Lymbika OS, dic-2026): el médico delega desde la consulta
   * referencia, estudios, farmacia, valoración, cotizaciones, aseguradora, financiamiento,
   * cirugía o seguimiento. Si la consulta no tiene caso, se crea uno con lo que ya tiene
   * (nombre, teléfono, diagnóstico) y el consentimiento que confirma el médico, y se liga a la
   * consulta; luego cada necesidad es una tarea del equipo (pedirAlEquipo). Solo pide lo que
   * falta. Responde el caso y las tareas creadas: nada se da por hecho que no lo esté.
   */
  async coordinar(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const c: any = await consultaVisible(a, ctx.params.id);
    if (!c) return ctx.notFound("Consulta no encontrada.");
    if (c.esEjemplo) return ctx.badRequest(NO_SALE_DE_EJEMPLO);
    const body = ctx.request.body?.data ?? {};
    const opKey = typeof body.opKey === "string" && /^[a-zA-Z0-9:_-]{8,120}$/.test(body.opKey) ? body.opKey : null;
    if (!opKey) return ctx.badRequest("Falta la clave de la solicitud.");
    const lista = Array.isArray(body.necesidades) ? body.necesidades : [];
    if (!lista.length || lista.length > 6) return ctx.badRequest("Elige de 1 a 6 cosas que necesitas del equipo.");
    const necesidades = lista.map((n: any) => ({ tipo: String(n?.tipo ?? ""), detalle: texto(n?.detalle, 200) ?? "" }));
    if (necesidades.some((n) => !NECESIDADES[n.tipo])) return ctx.badRequest("Solicitud desconocida.");
    const nota = texto(body.nota, 500) ?? "";

    let caso: { documentId: string; estado?: string | null; caseNumber?: string | null } | null = null;
    let creado = false;
    if (c.caso?.documentId) {
      caso = await strapi.db.query("api::case.case").findOne({ where: { documentId: c.caso.documentId }, select: ["documentId", "estado", "caseNumber"] });
    }
    if (!caso) {
      const nombre = texto(body.pacienteNombre, 120) || (c.pacienteNombre ?? "").trim();
      const telefono = String(body.pacienteTelefono ?? c.pacienteTelefono ?? "").replace(/\D/g, "").slice(-10);
      if (!nombre) return ctx.badRequest("Escribe el nombre del paciente.");
      if (telefono.length !== 10) return ctx.badRequest("Escribe el WhatsApp del paciente (10 dígitos) para que el equipo lo contacte.");
      if (body.consentimiento !== true) return ctx.badRequest("Confirma que el paciente autoriza que Lymbika lo contacte.");
      const r = await casoDelMedico(strapi, {
        nombre,
        telefono,
        doctorDocumentId: a.doctor?.documentId ?? null,
        origenDetalle: `Consulta ${c.folio} · ${a.nombre}`,
        narrativa: [`Desde la consulta ${c.folio} de ${a.nombre}.`, c.diagnostico ? `Dx: ${c.diagnostico}.` : null, c.motivo ? `Motivo: ${c.motivo}` : null].filter(Boolean).join(" "),
      });
      caso = r;
      creado = r.creado;
      await strapi.documents(UID).update({ documentId: c.documentId, data: { caso: r.documentId, pacienteNombre: nombre, pacienteTelefono: telefono } as any });
    }

    const pendientes = await pedirAlEquipo(strapi, { caso: caso!, necesidades, nota, opKey: `consulta:coord:${opKey}`.slice(0, 200), quien: a.nombre, autorId: a.userId });
    ctx.body = { data: { caso: caso!.documentId, folio: caso!.caseNumber ?? null, creado, pendientes: pendientes.length } };
  },

  /**
   * Coordinar con Lymbika sin consulta (25-dic-2026): desde Inicio, «cotiza…», «refiere a…» o
   * «coordina la cirugía de…» de un paciente que aún no tiene caso. Pide solo nombre, WhatsApp
   * y consentimiento; reusa el caso abierto del médico con ese WhatsApp o crea uno (sin nota
   * clínica: no hay consulta) y una tarea del equipo por necesidad, igual que desde la consulta.
   */
  async coordinarSinConsulta(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const body = ctx.request.body?.data ?? {};
    const opKey = typeof body.opKey === "string" && /^[a-zA-Z0-9:_-]{8,120}$/.test(body.opKey) ? body.opKey : null;
    if (!opKey) return ctx.badRequest("Falta la clave de la solicitud.");
    const lista = Array.isArray(body.necesidades) ? body.necesidades : [];
    if (!lista.length || lista.length > 6) return ctx.badRequest("Elige de 1 a 6 cosas que necesitas del equipo.");
    const necesidades = lista.map((n: any) => ({ tipo: String(n?.tipo ?? ""), detalle: texto(n?.detalle, 200) ?? "" }));
    if (necesidades.some((n) => !NECESIDADES[n.tipo])) return ctx.badRequest("Solicitud desconocida.");
    const nota = texto(body.nota, 500) ?? "";
    const nombre = texto(body.pacienteNombre, 120) ?? "";
    const telefono = String(body.pacienteTelefono ?? "").replace(/\D/g, "").slice(-10);
    if (!nombre) return ctx.badRequest("Escribe el nombre del paciente.");
    if (telefono.length !== 10) return ctx.badRequest("Escribe el WhatsApp del paciente (10 dígitos) para que el equipo lo contacte.");
    if (body.consentimiento !== true) return ctx.badRequest("Confirma que el paciente autoriza que Lymbika lo contacte.");

    const caso = await casoDelMedico(strapi, {
      nombre,
      telefono,
      doctorDocumentId: a.doctor?.documentId ?? null,
      origenDetalle: `Referido por ${a.nombre}`,
      narrativa: `Referido por ${a.nombre} desde su Inicio, sin consulta registrada.`,
    });
    const pendientes = await pedirAlEquipo(strapi, { caso, necesidades, nota, opKey: `medico:coord:${opKey}`.slice(0, 200), quien: a.nombre, autorId: a.userId });
    ctx.body = { data: { caso: caso.documentId, folio: caso.caseNumber, creado: caso.creado, pendientes: pendientes.length } };
  },

  /** Dictado: acomoda en los campos lo que el doctor escribió de corrido (no guarda; él revisa). */
  async dictado(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const body = ctx.request.body?.data ?? {};
    // La hoja de una cirugía («Cuéntame la cirugía»): lo dicho nunca se corta; de más, se avisa.
    const cirugia = body.tipo === "cirugia";
    if (cirugia && typeof body.texto === "string" && body.texto.length > MAX_TEXTO) return ctx.badRequest("El dictado es muy largo para acomodarlo; tu texto sigue completo en la pantalla.");
    const t = texto(body.texto, cirugia ? MAX_TEXTO : 8000);
    if (!t || t.length < (cirugia ? 3 : 15)) return ctx.badRequest(cirugia ? "Escribe o dicta la cirugía." : "Escribe o dicta la consulta.");
    try {
      if (cirugia) {
        const c = await estructurarCirugia(t, body.ocultar, body.simular);
        ctx.body = { data: { hoja: c.hoja } };
        return;
      }
      const r = await estructurarDictado(t, body.simular);
      ctx.body = { data: { campos: r.campos, signos: r.signos, receta: r.receta, faltan: r.faltan } };
    } catch (error: any) {
      if (error instanceof ModeloNoDisponible) return ctx.serviceUnavailable?.("El dictado no está disponible ahora; captura a mano.") ?? ctx.badRequest("El dictado no está disponible ahora; captura a mano.");
      throw error;
    }
  },

  /**
   * Agente de la consulta: el doctor escribe o dicta todo revuelto y aquí se
   * ordena en un plan para la consulta abierta. No guarda nada: la pantalla
   * lo aplica (con deshacer) y el doctor confirma seguimiento y referencia.
   * Cada medicamento dictado se busca en la farmacia para traer producto,
   * existencia y precio.
   */
  async agente(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const c = await consultaVisible(a, ctx.params.id);
    if (!c) return ctx.notFound("Consulta no encontrada.");
    // JSON, o multipart con `data` (JSON en texto) y hasta 3 `archivos` (fotos o PDF).
    let body: any = ctx.request.body?.data ?? {};
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch {
        body = {};
      }
    }
    // Lo adjunto se guarda en la consulta (si falla la subida, el agente igual lo lee y se avisa).
    let guardados = 0;
    let errorGuardar: string | null = null;
    const adj = await leerAdjuntos(ctx.request.files?.archivos, async (archivos) => {
      const previos = ((c as any).archivos ?? []).map((f: any) => f.id);
      if (previos.length + archivos.length > MAX_ARCHIVOS_CONSULTA) {
        errorGuardar = `La consulta ya tiene ${previos.length} archivos (máximo ${MAX_ARCHIVOS_CONSULTA}): no se guardaron.`;
        return;
      }
      try {
        const subidos = await strapi.plugin("upload").service("upload").upload({ data: {}, files: archivos });
        const ids = (Array.isArray(subidos) ? subidos : [subidos]).map((f: any) => f.id);
        await strapi.documents(UID).update({ documentId: c.documentId, data: { archivos: [...previos, ...ids] } as any });
        guardados = ids.length;
      } catch (error) {
        strapi.log.error("[consulta.agente] no se pudieron guardar los archivos", error);
        errorGuardar = "No se pudieron guardar los archivos en la consulta; el agente sí los leyó.";
      }
    });
    if ("error" in adj) return ctx.badRequest(adj.error);
    const mensaje = texto(body.mensaje, 8000) ?? (adj.adjuntos.length ? "Lee lo que adjunto." : null);
    if (!mensaje || mensaje.length < 3) return ctx.badRequest("Escribe o dicta qué necesitas.");
    const farmacia = typeof body.farmacia === "string" && ID.test(body.farmacia) ? body.farmacia : null;
    try {
      const { plan } = await pensarConsulta(mensaje, contextoConsulta(c, hoyLocal()), body.simular, adj.adjuntos);
      const productos = await Promise.all(
        plan.recetaAgregar.map(async (l) => {
          const q = l.nombre.split(/\s+/).slice(0, 2).join(" ");
          const encontrados = q.length >= 3 ? await buscarProductos(q, farmacia) : [];
          const p = encontrados[0] ?? null;
          return p ? { documentId: p.documentId, nombre: p.nombre, presentacion: p.presentacion, precio: p.precio, existencia: p.existencia } : null;
        }),
      );
      plan.recetaAgregar = plan.recetaAgregar.map((l, i) => (productos[i] ? { ...l, producto: productos[i]!.documentId } : l));
      const archivos = guardados ? ((await consultaVisible(a, c.documentId)) as any)?.archivos ?? [] : undefined;
      ctx.body = { data: { ...plan, productos }, archivos, guardados, errorGuardar };
    } catch (error: any) {
      if (error instanceof ModeloNoDisponible) return ctx.serviceUnavailable?.("El agente no está disponible ahora; captura a mano.") ?? ctx.badRequest("El agente no está disponible ahora; captura a mano.");
      throw error;
    }
  },

  /**
   * Productos de la farmacia para la receta: por nombre, sal o indicación, con
   * existencia en la farmacia elegida y precio. Lo que hay va primero.
   */
  /**
   * Alergias contra la receta por sustancia (28-dic-2026). Solo lee: la pantalla manda lo que tiene
   * (alergias y líneas, aunque no se haya guardado) y recibe todos los conflictos.
   */
  async revisarAlergias(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const b = ctx.request.body?.data ?? {};
    const alergias = texto(b.alergias, 2000);
    const lineas = Array.isArray(b.lineas) ? b.lineas.slice(0, 25) : [];
    ctx.body = { data: await conflictosDeAlergia(alergias, lineas) };
  },

  async productos(ctx) {
    const a = await acceso(ctx);
    if (!a) return;
    const q = texto(ctx.query?.q, 60);
    if (!q || q.length < 2) {
      ctx.body = { data: [] };
      return;
    }
    const farmacia = typeof ctx.query?.farmacia === "string" && ID.test(ctx.query.farmacia) ? ctx.query.farmacia : null;
    const lista = await buscarProductos(q, farmacia);
    ctx.body = { data: lista };
  },

  // ── POS: lo que ve la farmacia ───────────────────────────────────────────

  async pedidosFarmacia(ctx) {
    if (!ctx.state.user) return ctx.unauthorized();
    const farmacia = String(ctx.query?.farmacia ?? "");
    if (!ID.test(farmacia)) return ctx.badRequest("Falta la farmacia.");
    const filas = await strapi.documents(UID).findMany({
      filters: { pedidoEstado: "pendiente", farmacia: { documentId: farmacia } } as any,
      fields: ["folio", "pacienteNombre", "pedidoEn", "receta", "membrete"],
      populate: { doctor: { fields: ["doctorName"] }, cobroConsulta: { fields: ["documentId"] } } as any,
      sort: ["pedidoEn:asc"],
      limit: 30,
    });
    ctx.body = { data: filas.map(pedidoParaFarmacia) };
  },

  async surtir(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    if (!ID.test(String(ctx.params.id))) return ctx.notFound();
    const c: any = await strapi.db.query(UID).findOne({ where: { documentId: ctx.params.id }, select: ["documentId", "pedidoEstado", "folio"] });
    if (!c || c.pedidoEstado !== "pendiente") return ctx.notFound("No hay un pedido pendiente con ese folio.");
    // Al surtir también se revisa: el catálogo pudo cambiar (sustancia capturada después).
    const completa: any = await strapi.documents(UID).findOne({ documentId: c.documentId, populate: POPULATE as any });
    const retiro = await retirarSiHayConflicto(completa, "la farmacia (al surtir)");
    if (retiro) {
      ctx.status = 409;
      ctx.body = { error: { status: 409, name: "AlergiaSinConfirmar", message: "No surtir: la receta choca con una alergia del paciente. Se retiró y se avisó al médico." } };
      return;
    }
    await strapi.documents(UID).update({
      documentId: c.documentId,
      data: { pedidoEstado: "surtido", surtidoEn: new Date().toISOString(), surtidoPor: String(user.username ?? user.email ?? "POS").slice(0, 120) } as any,
    });
    ctx.body = { data: { folio: c.folio, pedidoEstado: "surtido" } };
  },
}));

/**
 * Especialidad de la ficha para la hoja (28-dic-2026): `credentials` a veces solo trae la cédula
 * («Cédula de especialidad 8536977», caso del Dr. Guinto); entonces va el servicio de su ficha.
 */
function especialidadDeFicha(doctor: any): string | null {
  const c = typeof doctor?.credentials === "string" ? doctor.credentials.trim() : "";
  if (c && !soloCedula(c)) return c;
  return doctor?.services?.[0]?.serviceName ?? (c || null);
}

/** La cédula que venía en `credentials` no se pierde de la hoja: pasa a su campo. */
function cedulaDeFicha(doctor: any): { cedulaEspecialidad?: string } {
  const c = typeof doctor?.credentials === "string" ? doctor.credentials : "";
  const n = soloCedula(c) ? c.match(/\d[\d.-]{4,}/)?.[0] : null;
  return n ? { cedulaEspecialidad: n } : {};
}

const CAMPOS_MEMBRETE = ["nombre", "especialidad", "cedula", "cedulaEspecialidad", "universidad", "telefono", "direccion", "correo"] as const;

/** Solo los campos del membrete, recortados; null si no es un objeto o queda vacío. */
function limpiarMembrete(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const fuera: Record<string, string> = {};
  for (const k of CAMPOS_MEMBRETE) {
    const x = (v as Record<string, unknown>)[k];
    if (typeof x === "string" && x.trim()) fuera[k] = x.trim().slice(0, 200);
  }
  return Object.keys(fuera).length ? fuera : null;
}
