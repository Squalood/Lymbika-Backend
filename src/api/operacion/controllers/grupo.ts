/**
 * grupo controller — grupo de WhatsApp del equipo (Parte 2, dic-2026).
 *
 * Solo lo llama el servicio del agente, servidor a servidor, con el
 * encabezado `X-Grupo-Clave` = GRUPO_WHATSAPP_CLAVE (≥ 32 caracteres). Sin esa
 * variable estas rutas responden 404: el grupo está apagado. Van con
 * `auth: false` porque no hay sesión de usuario: la autenticación es la clave
 * (mismo criterio que el webhook de Stripe con su firma).
 *
 * - POST /operacion/grupo/identificar { whatsapp }  → quién es (solo equipo con jornada).
 * - POST /operacion/grupo/sesion      { whatsapp }  → JWT de 15 min de esa persona:
 *   el agente responde y guarda con SUS permisos (Strapi sigue decidiendo qué ve).
 * - GET  /operacion/grupo/equipo                     → a quién invitar (nombre y WhatsApp).
 * - GET  /operacion/grupo/resumen                    → texto del resumen de la mañana y si ya salió hoy.
 * - POST /operacion/grupo/resumen/enviado            → marca que ya salió hoy (no se repite).
 * - GET  /operacion/grupo/pm/:momento                 → PM: texto de manana|mediodia|tarde|cierre y si ya salió
 *   (en mediodía y tarde, además, avisa en privado a supervisión de quien no ha reportado).
 * - POST /operacion/grupo/pm/enviado    { momento }   → marca que salió y desde cuándo se preguntó.
 * - POST /operacion/grupo/pm/respuesta  { whatsapp, numeros, accion, nota } → «1 hecho»… sobre SU lista.
 *
 * Quién es del equipo: usuario no bloqueado con jornada capturada
 * (`horasJornada`) y su WhatsApp en el perfil. Cualquier otro número se ignora.
 */

import { AREA_POR_TIPO, type TipoTrabajo } from "../utils/tipos";
import crypto from "node:crypto";
import { hoyLocal } from "../../case/utils/fechas";
import { leerAjustes, marcarCorridas } from "../utils/ajustes";
import { cargarEquipo, idsDeDoctores, miembroPorId, type Miembro } from "../utils/equipo";
import { resolverNombres } from "../utils/puntos";
import { enlaceWhatsapp } from "../utils/trabajo";
import { claveGrupo, claveValida, diezDigitos, nombreDePila, textoResumenGrupo } from "../utils/grupo";
import { resumenEquipo } from "../utils/rutinas";
import { cargarSnapshot, type Snapshot } from "../utils/snapshot";
import { ACCIONES, AVISO_HECHO, textoMensajeDirecto, FOLIO, MOMENTOS, abiertosDe, partesDelAviso, tareaDelAviso, textoAvisoHecho, partirPlan, textoPlanAnotado, tipoParaPlan, actualizarLista, marcador, pendientesDe, resolverRespuesta, sinReporte, textoAcuse, textoCierre, textoPm, tituloParaGrupo, type Accion, type Lista, type Momento } from "../utils/pm-grupo";
import { diasHabiles } from "../utils/reloj";
import { contextoDeAsignacion, crearTareaServidor } from "../utils/tareas";
import { diasAtraso } from "../utils/vencidos";
import { horaLocal } from "../utils/equipo";

const ENTREGA = "api::entrega.entrega";
const TAREA = "api::tarea.tarea";

/**
 * Quién está en el PM del grupo: equipo con jornada y WhatsApp, sin dirección
 * general (a ella le llega aparte) ni quien esté en GRUPO_PM_EXCLUIR
 * (documentId de usuario, separados por coma).
 */
async function miembrosPm(): Promise<Miembro[]> {
  const excluir = new Set((process.env.GRUPO_PM_EXCLUIR ?? "").split(",").map((x) => x.trim()).filter(Boolean));
  // Los doctores no son empleados: no reciben lista del equipo.
  const [equipo, doctores] = await Promise.all([cargarEquipo(strapi), idsDeDoctores(strapi)]);
  return equipo.filter((m) => diezDigitos(m.whatsapp) && m.nivel !== "direccion" && !excluir.has(m.documentId) && !doctores.has(m.id));
}

const opKeyLista = (m: Miembro, hoy: string) => `grupo:${m.documentId}:${hoy}`;

async function leerLista(m: Miembro, hoy: string): Promise<{ documentId: string | null; lista: Lista | null }> {
  const fila = await strapi.db.query(ENTREGA).findOne({ where: { opKey: opKeyLista(m, hoy) }, select: ["documentId", "contenido"] });
  return { documentId: fila?.documentId ?? null, lista: fila?.contenido?.lista ?? null };
}

/** Guarda la lista del día (entrega `grupo`, solo panel: la persona la ve también en su panel). */
async function guardarLista(m: Miembro, hoy: string, documentId: string | null, lista: Lista, s: Snapshot, nombres: Map<string, string>) {
  const porId = new Map(s.tareas.map((t) => [t.documentId, t]));
  const contenido = {
    titulo: "Tu lista del grupo",
    items: lista.items.filter((i) => porId.get(i.tarea)).map((i) => ({ texto: `${i.n}) ${tituloParaGrupo(porId.get(i.tarea)!, nombres)}`, tarea: i.tarea, impacto: 1 })),
    notas: ["Contesta en el grupo con el número: «1 hecho», «2 no contesta», «3 bloqueado porque…»."],
    lista,
  };
  if (documentId) await strapi.documents(ENTREGA).update({ documentId, data: { contenido } as any });
  else await strapi.documents(ENTREGA).create({ data: { tipo: "grupo", destinatario: m.id, fecha: hoy, titulo: "Tu lista del grupo", contenido, correo: "solo_panel", opKey: opKeyLista(m, hoy) } as any });
}

async function nombresDeCasos(s: Snapshot): Promise<Map<string, string>> {
  const casos = [...new Set(s.tareas.map((t) => t.casoDocumentId).filter(Boolean))] as string[];
  const filas = casos.length ? await strapi.db.query("api::case.case").findMany({ where: { documentId: { $in: casos } }, select: ["documentId", "fullName"], limit: casos.length }) : [];
  return new Map<string, string>(filas.map((c: any) => [c.documentId, nombreDePila(c.fullName) ?? ""]).filter(([, n]) => n) as Array<[string, string]>);
}

/**
 * Aplica «1 hecho», «2 no contesta»… sobre la lista del día de una persona y
 * devuelve el acuse. Lo usan el grupo (por su WhatsApp) y los mensajes
 * directos (dirección o supervisión pegan lo que contestó la persona).
 */
async function aplicarRespuesta(m: Miembro, lista: Lista, documentId: string, s: Snapshot, numeros: number[], accion: Accion, nota: string, ahora: Date): Promise<string> {
  const hoy = hoyLocal(ahora);
  const pila = nombreDePila(m.nombre) ?? m.nombre;
  const resultados = numeros.map((n) => resolverRespuesta(n, accion, nota, lista, s, m, ahora));
  for (const r of resultados) {
    if (!r.ok || !r.cambio) continue;
    try {
      await strapi.documents(TAREA).update({ documentId: r.cambio.tarea, data: r.cambio.datos as any });
      const t = s.tareas.find((x) => x.documentId === r.cambio!.tarea)!;
      Object.assign(t, { estado: (r.cambio.datos.estado as string) ?? t.estado, vencimiento: (r.cambio.datos.vencimiento as string) ?? t.vencimiento });
      if (r.cambio.bitacora && t.casoDocumentId) {
        await strapi.service("api::actividad.actividad").registrar({
          casoDocumentId: t.casoDocumentId,
          autorId: m.id,
          tipo: accion === "hecho" ? "sistema" : "nota",
          texto: r.cambio.bitacora,
          opKey: `grupo:${r.cambio.tarea}:${accion}:${ahora.getTime()}`.slice(0, 200),
          ...(accion === "no_contesta" ? { tipoRegistro: "mensajes" } : {}),
        });
      }
      const item = lista.items.find((i) => i.n === r.n)!;
      item.respondidoEn = ahora.toISOString();
      item.respuesta = accion;
    } catch (error: any) {
      strapi.log.error(`[grupo] respuesta ${r.n} de ${m.documentId}: ${error.message}`);
      Object.assign(r, { ok: false, motivo: `no pude guardar el ${r.n}; intenta de nuevo o hazlo en el panel` });
    }
  }
  // Cualquier respuesta cuenta como reporte: pausa el aviso a supervisión para sus demás pendientes.
  for (const i of lista.items) if (!i.respondidoEn || (i.preguntadoEn && i.respondidoEn < i.preguntadoEn)) i.respondidoEn = ahora.toISOString();
  await guardarLista(m, hoy, documentId, lista, s, await nombresDeCasos(s));
  return textoAcuse(pila, resultados, pendientesDe(m, s, hoy).length);
}

const marcaPm = (momento: Momento) => `grupo_pm_${momento}`;

const VIGENCIA_SESION = "15m";
const MARCA_RESUMEN = "grupo_resumen";

/** null si la petición no trae la clave correcta (o el grupo está apagado). */
function autorizado(ctx: any): boolean {
  const clave = claveGrupo();
  if (!clave) {
    ctx.status = 404;
    ctx.body = { error: { status: 404, code: "NOT_FOUND", message: "Not Found" } };
    return false;
  }
  if (!claveValida(ctx.request.header["x-grupo-clave"], clave)) {
    ctx.status = 401;
    ctx.body = { error: { status: 401, code: "UNAUTHENTICATED", message: "Clave inválida." } };
    return false;
  }
  return true;
}

async function miembroPorWhatsapp(valor: unknown): Promise<Miembro | null> {
  const buscado = diezDigitos(valor);
  if (!buscado) return null;
  const equipo = await cargarEquipo(strapi);
  // Dos perfiles con el mismo número: ambiguo, mejor no identificar a nadie.
  const iguales = equipo.filter((m) => diezDigitos(m.whatsapp) === buscado);
  return iguales.length === 1 ? iguales[0] : null;
}

const fechaLarga = (hoy: string) =>
  new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${hoy}T12:00:00Z`));

export default {
  async identificar(ctx) {
    if (!autorizado(ctx)) return;
    const m = await miembroPorWhatsapp(ctx.request.body?.whatsapp);
    if (!m) return ctx.notFound("No es del equipo.");
    ctx.body = { data: { documentId: m.documentId, nombre: m.nombre, nivel: m.nivel } };
  },

  async sesion(ctx) {
    if (!autorizado(ctx)) return;
    const m = await miembroPorWhatsapp(ctx.request.body?.whatsapp);
    if (!m) return ctx.notFound("No es del equipo.");
    const jwt = strapi.plugin("users-permissions").service("jwt").issue({ id: m.id }, { expiresIn: VIGENCIA_SESION });
    strapi.log.info(`[grupo] sesión de ${VIGENCIA_SESION} para el usuario ${m.id}`);
    ctx.body = { data: { jwt, usuario: { documentId: m.documentId, nombre: m.nombre, nivel: m.nivel } } };
  },

  async equipo(ctx) {
    if (!autorizado(ctx)) return;
    const equipo = await cargarEquipo(strapi);
    ctx.body = {
      data: equipo.filter((m) => diezDigitos(m.whatsapp)).map((m) => ({ documentId: m.documentId, nombre: m.nombre, whatsapp: diezDigitos(m.whatsapp) })),
      meta: { sinWhatsapp: equipo.filter((m) => !diezDigitos(m.whatsapp)).map((m) => m.nombre) },
    };
  },

  async resumen(ctx) {
    if (!autorizado(ctx)) return;
    const hoy = hoyLocal();
    const [equipo, s, ajustes] = await Promise.all([cargarEquipo(strapi), cargarSnapshot(strapi, hoy), leerAjustes(strapi)]);
    const r = resumenEquipo(s, equipo, hoy);
    const casos = [...new Set(r.personas.flatMap((p) => p.tareas.map((t) => t.caso)).filter(Boolean))] as string[];
    const filas = casos.length
      ? await strapi.db.query("api::case.case").findMany({ where: { documentId: { $in: casos } }, select: ["documentId", "fullName"] })
      : [];
    const nombres = new Map<string, string>(filas.map((c: any) => [c.documentId, nombreDePila(c.fullName) ?? ""]).filter(([, n]) => n) as Array<[string, string]>);
    const ultima = ajustes.ultimasCorridas?.[MARCA_RESUMEN] ?? null;
    ctx.body = { data: { fecha: hoy, yaEnviado: Boolean(ultima && hoyLocal(new Date(ultima)) === hoy), texto: textoResumenGrupo(r, nombres, fechaLarga(hoy)) } };
  },

  async pm(ctx) {
    if (!autorizado(ctx)) return;
    const momento = ctx.params.momento as Momento;
    if (!(MOMENTOS as readonly string[]).includes(momento)) return ctx.badRequest(`momento inválido (${MOMENTOS.join(", ")}).`);
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    const [miembros, s, ajustes] = await Promise.all([miembrosPm(), cargarSnapshot(strapi, hoy), leerAjustes(strapi)]);
    const ultima = ajustes.ultimasCorridas?.[marcaPm(momento)] ?? null;
    const yaEnviado = Boolean(ultima && hoyLocal(new Date(ultima)) === hoy);
    if (momento === "cierre") {
      ctx.body = { data: { fecha: hoy, yaEnviado, texto: textoCierre(marcador(s, miembros, hoy, diasHabiles())) } };
      return;
    }
    const nombres = await nombresDeCasos(s);
    const listas: Array<{ m: Miembro; lista: Lista }> = [];
    for (const m of miembros) {
      const previa = await leerLista(m, hoy);
      const lista = actualizarLista(previa.lista, m, s, hoy);
      if (!yaEnviado && lista.items.length) await guardarLista(m, hoy, previa.documentId, lista, s, nombres);
      listas.push({ m, lista });
    }
    // Quien no reportó lo preguntado hace 3 h: aviso privado a supervisión (nunca en el grupo).
    let avisos = 0;
    if (momento !== "manana" && !yaEnviado) {
      const ctxAsignacion = await contextoDeAsignacion(strapi, hoy);
      for (const x of sinReporte(listas, s, ahora)) {
        const pila = nombreDePila(x.m.nombre) ?? x.m.nombre;
        const r = await crearTareaServidor(
          strapi,
          {
            titulo: `${pila} no ha reportado ${x.total} pendiente${x.total === 1 ? "" : "s"} del grupo (preguntado a las ${horaLocal(new Date(x.desde!))})`,
            motivo: "Pregúntale en privado cómo va y si necesita ayuda; su lista está en su panel.",
            tipo: "control",
            origen: "deteccion",
            prioridad: "alta",
            vencimiento: hoy,
            minutos: 5,
            opKey: `pm:sinreporte:${x.m.documentId}:${hoy}:${momento}`,
          },
          ctxAsignacion,
        ).catch((error: any) => (strapi.log.error(`[grupo] aviso de ${x.m.documentId}: ${error.message}`), null));
        if (r?.creada) avisos++;
      }
    }
    // Mediodía: quien no tiene lista ni mandó su plan, aviso privado a supervisión.
    if (momento === "mediodia" && !yaEnviado) {
      const ctxAsignacion = await contextoDeAsignacion(strapi, hoy);
      for (const { m, lista } of listas) {
        if (lista.items.length) continue;
        const pila = nombreDePila(m.nombre) ?? m.nombre;
        const r = await crearTareaServidor(
          strapi,
          { titulo: `${pila} no mandó su plan de hoy al grupo`, motivo: "Pregúntale en privado en qué está trabajando y que lo mande con «hoy: …».", tipo: "control", origen: "deteccion", prioridad: "normal", vencimiento: hoy, minutos: 5, opKey: `pm:sinplan:${m.documentId}:${hoy}` },
          ctxAsignacion,
        ).catch((error: any) => (strapi.log.error(`[grupo] sin plan de ${m.documentId}: ${error.message}`), null));
        if (r?.creada) avisos++;
      }
    }
    ctx.body = { data: { fecha: hoy, yaEnviado, texto: textoPm(momento, listas, s, nombres), avisos } };
  },

  async pmEnviado(ctx) {
    if (!autorizado(ctx)) return;
    const momento = ctx.request.body?.momento as Momento;
    if (!(MOMENTOS as readonly string[]).includes(momento)) return ctx.badRequest("momento inválido.");
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    if (momento !== "cierre") {
      // Desde cuándo se preguntó cada pendiente abierto (para el aviso de 3 h).
      const [miembros, s] = await Promise.all([miembrosPm(), cargarSnapshot(strapi, hoy)]);
      const nombres = await nombresDeCasos(s);
      for (const m of miembros) {
        const { documentId, lista } = await leerLista(m, hoy);
        if (!documentId || !lista) continue;
        const abiertos = new Set(abiertosDe(lista, s).map((x) => x.item.tarea));
        for (const i of lista.items) if (abiertos.has(i.tarea)) i.preguntadoEn = ahora.toISOString();
        await guardarLista(m, hoy, documentId, lista, s, nombres);
      }
    }
    await marcarCorridas(strapi, [marcaPm(momento)], ahora);
    ctx.body = { data: { ok: true } };
  },

  // ── Mensajes directos (sin grupo de Meta, gratis) ───────────────────────────
  /**
   * GET /operacion/pm/mensajes (JWT; dirección, dirección médica o supervisión).
   * La lista numerada del día de cada persona, con su texto y el enlace wa.me
   * para mandarlo desde el WhatsApp de quien lo envía: nada sale solo y Meta no
   * cobra. Usa la misma lista que el grupo (mismos números todo el día).
   */
  async pmMensajes(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const yo = await miembroPorId(strapi, user.id);
    if (!yo || !["direccion", "direccion_medica", "control"].includes(yo.nivel)) return ctx.forbidden("Solo dirección o supervisión.");
    const hoy = hoyLocal(new Date());
    const [miembros, s] = await Promise.all([miembrosPm(), cargarSnapshot(strapi, hoy)]);
    const nombres = await nombresDeCasos(s);
    const listas: Array<{ m: Miembro; abiertos: ReturnType<typeof abiertosDe> }> = [];
    for (const m of miembros) {
      if (m.documentId === yo.documentId) continue;
      const previa = await leerLista(m, hoy);
      const lista = actualizarLista(previa.lista, m, s, hoy);
      if (lista.items.length) await guardarLista(m, hoy, previa.documentId, lista, s, nombres);
      listas.push({ m, abiertos: abiertosDe(lista, s) });
    }
    // Para qué es cada pendiente (motivo de la tarea): lo que lo hace concreto.
    const ids = listas.flatMap((x) => x.abiertos.map(({ t }) => t.documentId));
    const detalles = ids.length ? await strapi.db.query(TAREA).findMany({ where: { documentId: { $in: ids } }, select: ["documentId", "motivo"], limit: ids.length }) : [];
    const motivo = new Map<string, string | null>(detalles.map((d: any) => [d.documentId, typeof d.motivo === "string" ? d.motivo.replace(/\s+/g, " ").trim() || null : null]));
    const mensajes = listas.map(({ m, abiertos }) => {
      const renglones = abiertos.map(({ item, t }) => ({
        n: item.n,
        titulo: tituloParaGrupo(t, nombres),
        rutina: (t.opKey ?? "").startsWith("captura:"),
        atraso: diasAtraso(t, hoy),
        venceHoy: t.vencimiento === hoy,
        desde: hoyLocal(new Date(t.createdAt)),
        // El porqué solo en lo que no es de un paciente (proyectos, encargos): el de un caso puede traer datos clínicos.
        motivo: t.confidencial || t.casoDocumentId ? null : motivo.get(t.documentId) ?? null,
        bloqueada: t.estado === "bloqueada",
      }));
      const texto = textoMensajeDirecto(nombreDePila(m.nombre) ?? m.nombre, renglones, hoy);
      return { persona: m.nombre, documentId: m.documentId, pendientes: renglones.length, texto, enlace: enlaceWhatsapp(m.whatsapp, texto) };
    });
    ctx.body = { data: { fecha: hoy, mensajes } };
  },

  /**
   * POST /operacion/pm/reporte (JWT; dirección, dirección médica o supervisión)
   * { persona, numeros, accion, nota? }: lo que la persona contestó por WhatsApp
   * («1 y 3 hecho») sobre SU lista de hoy. Misma regla que en el grupo.
   */
  async pmReporte(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const yo = await miembroPorId(strapi, user.id);
    if (!yo || !["direccion", "direccion_medica", "control"].includes(yo.nivel)) return ctx.forbidden("Solo dirección o supervisión.");
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const accion = body.accion as Accion;
    if (!(ACCIONES as readonly string[]).includes(accion)) return ctx.badRequest("accion inválida.");
    const numeros = Array.isArray(body.numeros) ? [...new Set(body.numeros.map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 20))] as number[] : [];
    if (!numeros.length) return ctx.badRequest("Faltan los números.");
    const nota = typeof body.nota === "string" ? body.nota.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    const persona = typeof body.persona === "string" ? body.persona.trim().slice(0, 80) : "";
    const r = resolverNombres([persona], await miembrosPm(), (x: Miembro) => x.nombre);
    if (!r.ok.length) return ctx.badRequest(`No identifiqué a «${persona}» en el equipo${r.noEncontrados[0]?.includes("coinciden") ? " (coincide con varias personas)" : ""}.`);
    const m = r.ok[0] as Miembro;
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    const [{ documentId, lista }, s] = await Promise.all([leerLista(m, hoy), cargarSnapshot(strapi, hoy)]);
    if (!documentId || !lista) return ctx.badRequest(`${nombreDePila(m.nombre) ?? m.nombre} todavía no tiene lista hoy: pide primero los mensajes del día.`);
    ctx.body = { data: { persona: m.nombre, texto: await aplicarRespuesta(m, lista, documentId, s, numeros, accion, nota, ahora) } };
  },

  async pmRespuesta(ctx) {
    if (!autorizado(ctx)) return;
    const body = ctx.request.body ?? {};
    const m = await miembroPorWhatsapp(body.whatsapp);
    if (!m) return ctx.notFound("No es del equipo.");
    const accion = body.accion as Accion;
    if (!(ACCIONES as readonly string[]).includes(accion)) return ctx.badRequest("accion inválida.");
    const numeros = Array.isArray(body.numeros) ? [...new Set(body.numeros.map(Number).filter((n: number) => Number.isInteger(n) && n >= 1 && n <= 20))] as number[] : [];
    if (!numeros.length) return ctx.badRequest("Faltan los números.");
    const nota = typeof body.nota === "string" ? body.nota.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    const pila = nombreDePila(m.nombre) ?? m.nombre;
    const [{ documentId, lista }, s] = await Promise.all([leerLista(m, hoy), cargarSnapshot(strapi, hoy)]);
    if (!documentId || !lista) {
      ctx.body = { data: { texto: `${pila}, hoy todavía no tienes lista en el grupo; sale a las 9:00.` } };
      return;
    }
    ctx.body = { data: { texto: await aplicarRespuesta(m, lista, documentId, s, numeros, accion, nota, ahora) } };
  },

  /**
   * «hoy: a, b, c» desde el grupo: cada cosa es una tarea de quien escribe, para
   * hoy (con folio, ligada a su caso), y entra a su lista numerada. Idempotente
   * por persona, día y texto.
   */
  async pmPlan(ctx) {
    if (!autorizado(ctx)) return;
    const body = ctx.request.body ?? {};
    const m = await miembroPorWhatsapp(body.whatsapp);
    if (!m) return ctx.notFound("No es del equipo.");
    const cosas = partirPlan(String(body.texto ?? ""));
    if (!cosas) return ctx.badRequest("No es un plan («hoy: …»).");
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    const pila = nombreDePila(m.nombre) ?? m.nombre;
    const ctxAsignacion = await contextoDeAsignacion(strapi, hoy);
    const ids: string[] = [];
    for (const cosa of cosas) {
      const folio = FOLIO.exec(cosa)?.[0]?.toUpperCase() ?? null;
      const caso = folio ? await strapi.db.query("api::case.case").findOne({ where: { caseNumber: folio }, select: ["documentId"] }) : null;
      const clave = crypto.createHash("sha1").update(cosa.toLowerCase()).digest("hex").slice(0, 10);
      const r = await crearTareaServidor(
        strapi,
        {
          titulo: cosa,
          casoDocumentId: caso?.documentId ?? null,
          tipo: tipoParaPlan(m, Boolean(caso)),
          origen: "whatsapp",
          vencimiento: hoy,
          opKey: `plan:${m.documentId}:${hoy}:${clave}`,
          responsableFijoId: m.id,
        },
        ctxAsignacion,
      ).catch((error: any) => (strapi.log.error(`[grupo] plan de ${m.documentId}: ${error.message}`), null));
      if (r?.documentId) ids.push(r.documentId);
    }
    const s = await cargarSnapshot(strapi, hoy);
    const nombres = await nombresDeCasos(s);
    const previa = await leerLista(m, hoy);
    const lista = actualizarLista(previa.lista, m, s, hoy);
    const ya = new Set(lista.items.map((i) => i.tarea));
    // Lo que dijo entra aunque la lista ya esté llena: es su compromiso del día.
    for (const id of ids) if (!ya.has(id)) lista.items.push({ n: lista.items.length + 1, tarea: id, preguntadoEn: null, respondidoEn: null, respuesta: null });
    const sello = ahora.toISOString();
    for (const i of lista.items) if (ids.includes(i.tarea)) { i.preguntadoEn ??= sello; i.respondidoEn = sello; }
    await guardarLista(m, hoy, previa.documentId, lista, s, nombres);
    const porId = new Map(s.tareas.map((t) => [t.documentId, t]));
    const anotadas = lista.items.filter((i) => ids.includes(i.tarea) && previa.lista?.items.every((p) => p.tarea !== i.tarea) !== false).map((i) => ({ n: i.n, titulo: tituloParaGrupo(porId.get(i.tarea)!, nombres) }));
    ctx.body = { data: { texto: textoPlanAnotado(pila, anotadas, abiertosDe(lista, s).length), creadas: ids.length } };
  },

  /**
   * «ya envié los PNOs, regulaciones y el libro de antibióticos» en el grupo:
   * cada parte se cruza con lo abierto de quien escribe (o sin responsable en
   * sus áreas o de un proyecto) y, si hay una sola coincidencia clara, se marca
   * hecha con su mensaje como evidencia. Sin coincidencia, no contesta nada.
   */
  async pmDetectar(ctx) {
    if (!autorizado(ctx)) return;
    const body = ctx.request.body ?? {};
    const m = await miembroPorWhatsapp(body.whatsapp);
    if (!m) return ctx.notFound("No es del equipo.");
    const texto = String(body.texto ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!AVISO_HECHO.test(texto)) {
      ctx.body = { data: { texto: null, cerradas: 0 } };
      return;
    }
    const ahora = new Date();
    const hoy = hoyLocal(ahora);
    const s = await cargarSnapshot(strapi, hoy);
    const DECISION = new Set(["decision_clinica", "decision_direccion", "revision_estudio"]);
    const candidatas = s.tareas.filter(
      (t) =>
        ["pendiente", "en_curso", "bloqueada"].includes(t.estado) &&
        !DECISION.has(t.tipo) &&
        (m.veConfidencial || !t.confidencial) &&
        (t.responsableId === m.id || (!t.responsableId && (Boolean(t.proyecto) || m.areas.includes(AREA_POR_TIPO[t.tipo as TipoTrabajo])))),
    );
    const pila = nombreDePila(m.nombre) ?? m.nombre;
    const cerradas: string[] = [];
    const dudas: string[] = [];
    const usadas = new Set<string>();
    for (const parte of partesDelAviso(texto)) {
      const x = tareaDelAviso(parte, candidatas.filter((t) => !usadas.has(t.documentId)));
      if (!x) {
        dudas.push(parte.slice(0, 60));
        continue;
      }
      usadas.add(x.tarea.documentId);
      try {
        await strapi.documents(TAREA).update({
          documentId: x.tarea.documentId,
          data: { estado: "hecha", completadaEn: ahora.toISOString(), evidencia: `Avisado en el grupo por ${pila}: «${texto}»`.slice(0, 2000), ...(x.tarea.responsableId ? {} : { responsable: m.id }) } as any,
        });
        if (x.tarea.casoDocumentId) {
          await strapi.service("api::actividad.actividad").registrar({
            casoDocumentId: x.tarea.casoDocumentId,
            autorId: m.id,
            tipo: "sistema",
            texto: `Hecho (avisado en el grupo): ${x.tarea.titulo}`,
            opKey: `grupo:aviso:${x.tarea.documentId}`.slice(0, 200),
          });
        }
        cerradas.push(tituloParaGrupo(x.tarea, new Map()));
      } catch (error: any) {
        strapi.log.error(`[grupo] aviso de hecho ${x.tarea.documentId}: ${error.message}`);
        dudas.push(parte.slice(0, 60));
      }
    }
    // Sin ninguna coincidencia no se contesta: un «ya llegué» no merece respuesta.
    ctx.body = { data: { texto: cerradas.length ? textoAvisoHecho(pila, cerradas, dudas) : null, cerradas: cerradas.length } };
  },

  async resumenEnviado(ctx) {
    if (!autorizado(ctx)) return;
    await marcarCorridas(strapi, [MARCA_RESUMEN], new Date());
    ctx.body = { data: { ok: true } };
  },
};
