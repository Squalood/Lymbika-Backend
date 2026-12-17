/**
 * Vigía (dic-2026, fase A): varias veces al día revisa lo que se atora en
 * atención, proceso, sistema y plataforma, y propone la acción.
 *
 * - Detecta con reglas fijas (funciones puras, sin modelo): mismo dato, mismo
 *   resultado; se prueban sin Strapi.
 * - Propone sin enviar nada: cuando la acción es escribirle a un paciente, crea
 *   una tarea de contacto ligada al caso y el flujo de «Mi trabajo» que ya
 *   existe prepara el mensaje («Preparar mensaje» → la persona lo revisa, lo
 *   abre en WhatsApp y lo envía ella). Aquí no hay ninguna vía de envío.
 * - Nada al grupo de WhatsApp: sus hallazgos van al panel (entrega `vigia`,
 *   solo panel) y, en modo activo, como tareas a quien le toca.
 * - Sin datos clínicos: un contacto escalado se nombra por folio y tiempo de
 *   espera, nunca por el motivo (que puede ser un síntoma).
 *
 * Modo (VIGIA_MODO), apagado por defecto:
 * - `apagado`: no corre.
 * - `sombra`: corre sobre los datos reales, pero solo dirección general ve los
 *   hallazgos en su panel; no crea tareas. Sirve para validar la primera
 *   semana antes de que le llegue al equipo.
 * - `activo`: además crea las tareas (idempotentes por opKey `vig:…`) y cierra
 *   solas las que dejaron de aplicar.
 *
 * Corre a las 9:30, 12:30 y 16:30 de los días hábiles (VIGIA_HORAS para
 * cambiarlas), con el mismo interruptor general que las rutinas
 * (OPERACION_CRON=true).
 */

import { entregar, yaEntregada } from "./entregar";
import { hoyLocal } from "../../case/utils/fechas";
import { cargarEquipo, coordinacionMedica, horaLocal, type Miembro } from "./equipo";
import { abierta } from "./jornada";
import { desdeElCorte, tareasDesde } from "./pm-grupo";
import type { Item, Reporte } from "./rutinas";
import { cargarSnapshot, type Snapshot } from "./snapshot";
import { type Contexto, contextoDeAsignacion, crearTareaServidor, hayTareaAbierta, type NuevaTarea } from "./tareas";

export type ModoVigia = "apagado" | "sombra" | "activo";

export function modoVigia(valor = process.env.VIGIA_MODO): ModoVigia {
  const v = (valor ?? "").trim().toLowerCase();
  return v === "sombra" || v === "activo" ? v : "apagado";
}

/** Horas de corrida (HH:MM, separadas por coma). Por defecto 09:30, 12:30 y 16:30. */
export function horasVigia(valor = process.env.VIGIA_HORAS): string[] {
  const horas = (valor ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter((h) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(h))
    .map((h) => h.padStart(5, "0"));
  return horas.length ? [...new Set(horas)].sort() : ["09:30", "12:30", "16:30"];
}

/** Regla de cron por hora («30 9 * * *»): una por horario, para no correr cada 15 min. */
export const reglaCron = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${m} ${h} * * *`;
};

// ── Umbrales ───────────────────────────────────────────────────────────────
/** Caso nuevo sin que nadie del equipo haya registrado nada: primer contacto. */
export const HORAS_PRIMER_CONTACTO = 2;
/** Contacto escalado sin resolver. */
export const HORAS_ESCALADO = 4;
/** Tarea bloqueada sin moverse. */
export const HORAS_BLOQUEADA = 24;
/** Tarea sin responsable (no cupo en la jornada de nadie). */
export const HORAS_SIN_RESPONSABLE = 4;
/** Preguntas que el asistente no supo responder hoy: algo le falta. */
export const MIN_PREGUNTAS_SIN_RESPUESTA = 3;

export type Frente = "atencion" | "proceso" | "sistema" | "plataforma";

export const TITULO_FRENTE: Record<Frente, string> = {
  atencion: "Atención",
  proceso: "Proceso",
  sistema: "Sistema",
  plataforma: "Plataforma",
};

export type Hallazgo = {
  frente: Frente;
  /** Una línea para el panel: folio y hechos, sin nombre ni datos clínicos. */
  texto: string;
  siguientePaso: string;
  caso?: string | null;
  folio?: string | null;
  /** 1 a 5: ordena el panel (lo que más pesa arriba). */
  impacto: number;
  /** En modo activo, la tarea que lo resuelve. `prefijo` = condición + entidad (idempotencia). */
  tarea?: (NuevaTarea & { prefijo: string }) | null;
};

/** Lo que el vigía lee además de la foto de la operación. Null = no se pudo leer (no se reporta). */
export type ExtrasVigia = {
  /** Casos con contacto escalado ahora mismo. */
  escalados: Array<{ documentId: string; folio: string }>;
  /** Entregas de hoy cuyo correo falló. */
  correosFallidos: number | null;
  /** Eventos de Stripe que fallaron en las últimas 24 h (solo el conteo). */
  stripeFallidos: number | null;
  /** Preguntas que el asistente no supo responder hoy. */
  preguntasSinRespuesta: number | null;
};

const horasDesde = (iso: string | null | undefined, ahora: Date) => (iso ? (ahora.getTime() - new Date(iso).getTime()) / 3_600_000 : 0);
const CANAL: Record<string, string> = { whatsapp: "WhatsApp", web: "web", phone: "teléfono", in_person: "presencial" };
const redondo = (h: number) => (h >= 48 ? `${Math.floor(h / 24)} días` : `${Math.floor(h)} h`);

/** Tipos de tarea con los que alguien ya está contactando o atendiendo el caso. */
const TIPOS_CONTACTO = new Set(["seguimiento", "agenda", "cita_especialidad", "cotizacion", "estudio"]);

/** Funciones puras: qué ve el vigía con esta foto. */
export function hallazgosVigia(s: Snapshot, extras: ExtrasVigia, hoy: string, ahora: Date, coordinadorId: number | null = null, desde: string | null = tareasDesde()): Hallazgo[] {
  const res: Hallazgo[] = [];
  // Corte (TAREAS_DESDE): lo creado antes no se reporta; se empieza limpio sin borrar historial.
  const casoNuevo = (iso: string) => !desde || hoyLocal(new Date(iso)) >= desde;

  // ── Atención ─────────────────────────────────────────────────────────────
  // Caso nuevo al que nadie del equipo le ha registrado nada (ni nota, ni
  // captura, ni cambio con autor) y sin nadie contactándolo: primer contacto.
  const conAutor = new Set(s.actividades.filter((a) => a.casoDocumentId && a.autorId != null).map((a) => a.casoDocumentId));
  const contactando = new Set(s.tareas.filter((t) => t.casoDocumentId && abierta(t) && TIPOS_CONTACTO.has(t.tipo)).map((t) => t.casoDocumentId!));
  for (const c of s.casos) {
    if (c.estado !== "new" || conAutor.has(c.documentId) || contactando.has(c.documentId) || !casoNuevo(c.createdAt)) continue;
    const h = horasDesde(c.createdAt, ahora);
    if (h < HORAS_PRIMER_CONTACTO) continue;
    const prefijo = `vig:primer:${c.documentId}`;
    res.push({
      frente: "atencion",
      texto: `${c.folio}: caso nuevo${c.channel ? ` (${CANAL[c.channel] ?? c.channel})` : ""} sin primer contacto desde hace ${redondo(h)}.`,
      siguientePaso: "Escribirle con el mensaje preparado; si ya hablaron por WhatsApp, subir el chat (Asistente › Importar chat) para que quede el registro.",
      caso: c.documentId,
      folio: c.folio,
      impacto: h >= 24 ? 5 : 4,
      tarea: {
        prefijo,
        opKey: prefijo,
        casoDocumentId: c.documentId,
        titulo: "Primer contacto con el paciente",
        motivo: "Caso nuevo sin contacto registrado. Si ya le escribieron por WhatsApp, sube el chat en Asistente › Importar chat en lugar de escribirle otra vez.",
        tipo: "seguimiento",
        origen: "deteccion",
        prioridad: h >= 24 ? "urgente" : "alta",
        vencimiento: hoy,
        preferidoId: c.ownerId ?? c.coordinadorId ?? coordinadorId,
        minutos: 10,
      },
    });
  }

  // Contacto escalado sin resolver: solo folio y tiempo (el motivo puede ser
  // clínico y no se repite aquí). La tarea de escalamiento ya existe; el vigía
  // avisa a dirección que lleva tiempo sin resolverse.
  const ultimoEscalado = new Map<string, string>();
  for (const a of s.actividades) {
    if (a.cambios?.estadoContacto?.a !== "escalado") continue;
    if (!ultimoEscalado.has(a.casoDocumentId) || ultimoEscalado.get(a.casoDocumentId)! < a.fecha) ultimoEscalado.set(a.casoDocumentId, a.fecha);
  }
  for (const e of extras.escalados) {
    const desde = ultimoEscalado.get(e.documentId);
    if (!desde) continue; // sin fecha del escalamiento no se puede decir cuánto lleva
    const h = horasDesde(desde, ahora);
    if (h < HORAS_ESCALADO) continue;
    res.push({
      frente: "atencion",
      texto: `${e.folio}: contacto escalado sin resolver desde hace ${redondo(h)}.`,
      siguientePaso: "Que quien lo tiene registre la decisión o lo reasigne; el paciente espera respuesta del equipo.",
      caso: e.documentId,
      folio: e.folio,
      impacto: 5,
    });
  }

  // ── Proceso ──────────────────────────────────────────────────────────────
  const etiqueta = (t: Snapshot["tareas"][number]) => (t.confidencial ? "una tarea confidencial" : `«${t.titulo.slice(0, 90)}»`);
  for (const t of s.tareas) {
    if (t.estado !== "bloqueada" || !t.bloqueadaDesde || !desdeElCorte(t, desde)) continue;
    const h = horasDesde(t.bloqueadaDesde, ahora);
    if (h < HORAS_BLOQUEADA) continue;
    const prefijo = `vig:bloq:${t.documentId}`;
    res.push({
      frente: "proceso",
      texto: `Bloqueada desde hace ${redondo(h)}: ${etiqueta(t)}${t.folio ? ` (${t.folio})` : ""}.`,
      siguientePaso: "Supervisión: averiguar qué la detiene y quién la destraba.",
      caso: t.casoDocumentId,
      folio: t.folio,
      impacto: h >= 72 ? 4 : 3,
      tarea: { prefijo, opKey: prefijo, titulo: `Destrabar ${etiqueta(t)}`.slice(0, 200), tipo: "control", origen: "deteccion", prioridad: "alta", vencimiento: hoy, minutos: 10 },
    });
  }
  for (const t of s.tareas) {
    if (!abierta(t) || t.responsableId != null || !desdeElCorte(t, desde)) continue;
    const h = horasDesde(t.createdAt, ahora);
    if (h < HORAS_SIN_RESPONSABLE) continue;
    const prefijo = `vig:asignar:${t.documentId}`;
    res.push({
      frente: "proceso",
      texto: `Sin responsable desde hace ${redondo(h)}: ${etiqueta(t)}${t.folio ? ` (${t.folio})` : ""}.`,
      siguientePaso: "Supervisión: asignarla (no cupo en la jornada de nadie) o mover otra cosa.",
      caso: t.casoDocumentId,
      folio: t.folio,
      impacto: 3,
      tarea: { prefijo, opKey: prefijo, titulo: `Asignar ${etiqueta(t)}`.slice(0, 200), tipo: "control", origen: "deteccion", prioridad: "alta", vencimiento: hoy, minutos: 5 },
    });
  }

  // ── Sistema ──────────────────────────────────────────────────────────────
  if (extras.correosFallidos) {
    const prefijo = `vig:correo:${hoy}`;
    res.push({
      frente: "sistema",
      texto: `${extras.correosFallidos} correo(s) de las rutinas fallaron hoy.`,
      siguientePaso: "Revisar el SMTP (Resend) y los logs de Strapi; lo que falló sigue visible en el panel.",
      impacto: 3,
      tarea: { prefijo, opKey: prefijo, titulo: "Revisar por qué fallan los correos de las rutinas", tipo: "incidencia", origen: "deteccion", vencimiento: hoy, minutos: 30 },
    });
  }
  if (extras.stripeFallidos) {
    const prefijo = `vig:stripe:${hoy}`;
    res.push({
      frente: "sistema",
      texto: `${extras.stripeFallidos} evento(s) de Stripe fallaron en las últimas 24 h: puede haber pagos sin reflejar.`,
      siguientePaso: "Revisar los eventos fallidos (stripe-event) y reprocesarlos desde Stripe.",
      impacto: 5,
      tarea: { prefijo, opKey: prefijo, titulo: "Revisar eventos de Stripe fallidos (pagos sin reflejar)", tipo: "incidencia", origen: "deteccion", prioridad: "urgente", vencimiento: hoy, minutos: 30 },
    });
  }

  // ── Plataforma ───────────────────────────────────────────────────────────
  if (extras.preguntasSinRespuesta != null && extras.preguntasSinRespuesta >= MIN_PREGUNTAS_SIN_RESPUESTA) {
    res.push({
      frente: "plataforma",
      texto: `El asistente no supo responder ${extras.preguntasSinRespuesta} preguntas hoy.`,
      siguientePaso: "Revisarlas en Configuración › Aprendizajes: aprobar una regla o pedir el cambio que falta.",
      impacto: 2,
    });
  }

  return res.sort((a, b) => b.impacto - a.impacto);
}

/** Reporte del panel para dirección, agrupado por frente. Null si no hay nada (no se entrega). */
export function reporteVigia(hallazgos: Hallazgo[], modo: ModoVigia, hora: string): Reporte | null {
  if (!hallazgos.length) return null;
  const items: Item[] = hallazgos.map((h) => ({
    texto: `${TITULO_FRENTE[h.frente]} · ${h.texto}`,
    folio: h.folio ?? null,
    caso: h.caso ?? null,
    impacto: h.impacto,
    siguientePaso: h.siguientePaso,
  }));
  const porFrente = (Object.keys(TITULO_FRENTE) as Frente[])
    .map((f) => [f, hallazgos.filter((h) => h.frente === f).length] as const)
    .filter(([, n]) => n);
  const notas = [porFrente.map(([f, n]) => `${TITULO_FRENTE[f]}: ${n}`).join(" · ")];
  if (modo === "sombra") notas.push("Modo sombra: solo tú ves esto; no se creó ninguna tarea. Cuando confirmes que acierta, se pasa a VIGIA_MODO=activo.");
  return { titulo: `Vigía ${hora}`, items, notas, datos: { modo, hallazgos: hallazgos.length } };
}

/** Tareas del vigía que ya no aplican (se cierran solas, como en la detección). */
export function vigiaResueltas(s: Snapshot): Array<{ documentId: string; razon: string }> {
  const tareas = new Map(s.tareas.map((t) => [t.documentId, t]));
  const casos = new Map(s.casos.map((c) => [c.documentId, c]));
  const cerrar: Array<{ documentId: string; razon: string }> = [];
  for (const t of s.tareas.filter((t) => abierta(t) && t.opKey?.startsWith("vig:"))) {
    const [, regla, id] = t.opKey!.split(":");
    const objetivo = tareas.get(id);
    if (regla === "bloq" && (!objetivo || objetivo.estado !== "bloqueada")) cerrar.push({ documentId: t.documentId, razon: "Resuelto por Lymbika IA: la tarea ya no está bloqueada." });
    else if (regla === "asignar" && (!objetivo || !abierta(objetivo) || objetivo.responsableId != null)) cerrar.push({ documentId: t.documentId, razon: "Resuelto por Lymbika IA: la tarea ya tiene responsable." });
    else if (regla === "primer" && casos.get(id) && !casos.get(id)!.abierto) cerrar.push({ documentId: t.documentId, razon: "Resuelto por Lymbika IA: el caso se cerró." });
  }
  return cerrar;
}

// ── Lectura y ejecución ────────────────────────────────────────────────────

async function contar(fn: () => Promise<number>): Promise<number | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

export async function cargarExtrasVigia(strapi: any, s: Snapshot, hoy: string, ahora: Date): Promise<ExtrasVigia> {
  const abiertos = new Set(s.casos.filter((c) => c.abierto).map((c) => c.documentId));
  let escalados: ExtrasVigia["escalados"] = [];
  try {
    const filas = await strapi.db.query("api::case.case").findMany({ where: { estadoContacto: "escalado" }, select: ["documentId", "caseNumber"] });
    // Solo los que están en la foto (respeta la exclusión de casos de prueba en producción).
    escalados = filas.filter((f: any) => abiertos.has(f.documentId)).map((f: any) => ({ documentId: f.documentId, folio: f.caseNumber ?? "sin folio" }));
  } catch (error: any) {
    strapi.log.error(`[vigia] escalados: ${error.message}`);
  }
  const hace24 = new Date(ahora.getTime() - 24 * 3_600_000);
  return {
    escalados,
    correosFallidos: await contar(() => strapi.db.query("api::entrega.entrega").count({ where: { fecha: hoy, correo: "fallido" } })),
    // Solo el conteo: no se toca ni se lee el contenido de pagos.
    stripeFallidos: await contar(() => strapi.db.query("api::stripe-event.stripe-event").count({ where: { estado: "fallido", createdAt: { $gte: hace24 } } })),
    // Desde el inicio del día en Juárez (UTC−7), igual que el resumen del día.
    preguntasSinRespuesta: await contar(() => strapi.db.query("api::aprendizaje.aprendizaje").count({ where: { origen: "pregunta_sin_respuesta", createdAt: { $gte: new Date(`${hoy}T07:00:00Z`) } } })),
  };
}

/** Quién ve el reporte del vigía: dirección general (en sombra, solo ella). */
export const lectoresVigia = (equipo: Miembro[]) => equipo.filter((m) => m.nivel === "direccion");

export type ResultadoVigia = { modo: ModoVigia; hallazgos: number; tareasCreadas: number; resueltas: number; entregas: number };

/**
 * Una corrida. `forzar` (disparo manual) corre aunque esté apagado en sombra:
 * sirve para probar sin crear tareas. `repetir` entrega aunque ya haya salido
 * en ese horario.
 */
export async function ejecutarVigia(strapi: any, opciones: { ahora: Date; hoy: string; forzar?: boolean; repetir?: boolean }): Promise<ResultadoVigia> {
  const configurado = modoVigia();
  const modo: ModoVigia = configurado === "apagado" && opciones.forzar ? "sombra" : configurado;
  if (modo === "apagado") return { modo, hallazgos: 0, tareasCreadas: 0, resueltas: 0, entregas: 0 };

  const { ahora, hoy } = opciones;
  const [s, ctx, equipo] = await Promise.all([cargarSnapshot(strapi, hoy), contextoDeAsignacion(strapi, hoy), cargarEquipo(strapi)]);
  const extras = await cargarExtrasVigia(strapi, s, hoy, ahora);
  const coordinador = coordinacionMedica(ctx.equipo)[0]?.id ?? null;
  const lista = hallazgosVigia(s, extras, hoy, ahora, coordinador);

  let tareasCreadas = 0;
  let resueltas = 0;
  if (modo === "activo") {
    tareasCreadas = await crearTareas(strapi, lista, ctx);
    for (const c of vigiaResueltas(s)) {
      try {
        await strapi.documents("api::tarea.tarea").update({ documentId: c.documentId, data: { estado: "cancelada", motivo: c.razon } as any });
        resueltas++;
      } catch (error: any) {
        strapi.log.error(`[vigia] cerrar ${c.documentId}: ${error.message}`);
      }
    }
  }

  const hora = horaLocal(ahora);
  const reporte = reporteVigia(lista, modo, hora);
  let entregas = 0;
  if (reporte) {
    for (const m of lectoresVigia(equipo)) {
      const base = `vigia:${m.documentId}:${hoy}:${hora.replace(":", "")}`;
      const opKey = opciones.repetir ? `${base}:manual:${ahora.getTime()}` : base;
      if (!opciones.repetir && (await yaEntregada(strapi, opKey))) continue;
      const r = await entregar(strapi, m, "vigia", hoy, reporte, opKey, reporte);
      if (r.creada) entregas++;
    }
  }
  strapi.log.info(`[vigia] ${modo}: ${lista.length} hallazgo(s), ${tareasCreadas} tarea(s), ${resueltas} cerrada(s), ${entregas} entrega(s)`);
  return { modo, hallazgos: lista.length, tareasCreadas, resueltas, entregas };
}

async function crearTareas(strapi: any, lista: Hallazgo[], ctx: Contexto): Promise<number> {
  let creadas = 0;
  for (const h of lista) {
    if (!h.tarea) continue;
    try {
      if (await hayTareaAbierta(strapi, h.tarea.prefijo)) continue;
      const { prefijo, ...tarea } = h.tarea;
      // Una condición que vuelve (p. ej. otra vez bloqueada) usa otra opKey: la anterior ya está cerrada.
      const previa = await strapi.db.query("api::tarea.tarea").findOne({ where: { opKey: tarea.opKey }, select: ["id"] });
      if (previa) tarea.opKey = `${prefijo}:${ctx.hoy}`;
      const r = await crearTareaServidor(strapi, tarea, ctx);
      if (r.creada) creadas++;
    } catch (error: any) {
      strapi.log.error(`[vigia] ${h.tarea.prefijo}: ${error.message}`);
    }
  }
  return creadas;
}
