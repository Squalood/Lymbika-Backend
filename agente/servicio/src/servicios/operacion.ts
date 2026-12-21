/**
 * Operación desde el asistente (encargo LOS): pendientes del día, cirugías por
 * especialista y hospital, estudios, actualizar o escalar tareas, y proponer
 * estudios (con aprobación). Todo con el JWT del usuario: Strapi decide qué ve
 * (especialista, confidencialidad) y el servidor resuelve la identidad.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { esquemaReferencia, obtenerCaso } from "./casos.ts";
import { claveOperacion, diaJuarez } from "./claves.ts";
import { emitirAccion } from "./propuestas.ts";

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.");
const FUENTE_TAREAS = "Tareas de Operación (Strapi)";

const tareaCorta = (t: any) => ({
  documentId: t.documentId,
  titulo: t.confidencial && !t.titulo ? "Tarea confidencial" : t.titulo,
  estado: t.estado,
  prioridad: t.prioridad,
  vencimiento: t.vencimiento,
  porAceptar: t.aceptacion === "pendiente_aceptacion",
  folio: t.caso?.caseNumber ?? null,
  // Escalamiento de vencidos: decir siempre los días de atraso; a los 7, pedir fecha de compromiso.
  diasAtraso: t.diasAtraso ?? 0,
  fechaCompromiso: t.fechaCompromiso ?? null,
  pideCompromiso: Boolean(t.pideCompromiso),
  proyecto: t.proyecto ?? null,
});

/** Proyecto sin caso (Regulatorio Farma RC): avance y requisitos, sin ids de personas. */
const proyectoCorto = (p: any) => ({
  clave: p.clave,
  nombre: p.nombre,
  total: p.total,
  hechas: p.hechas,
  vencidas: p.vencidas,
  sinEvidencia: p.sinEvidencia,
  cerrable: p.cerrable,
  puedeCapturar: Boolean(p.puedeCapturar),
  requisitos: (p.tareas ?? []).map((t: any) => ({ documentId: t.documentId, titulo: t.titulo, estado: t.estado, vencimiento: t.vencimiento, diasAtraso: t.diasAtraso, conEvidencia: Boolean(t.evidencia), responsable: t.responsable })),
});

/** Escalados (decisiones, WhatsApp, cirugías en riesgo): con tipo y nombre corto para presentarlos. */
const escaladoCorto = (t: any) => ({
  ...tareaCorta(t),
  tipo: t.tipoTrabajo ?? null,
  origen: t.origen ?? null,
  paciente: t.caso?.paciente ?? null,
});

/** "¿Qué decido hoy?" de dirección (Strapi, utils/decisiones.ts): solo lo que el modelo necesita. */
const decisionCorta = (i: any) => ({
  clase: i.clase,
  espera: i.espera,
  avisarA: i.avisarA?.nombre ?? null,
  desde: i.desde,
  dias: i.dias,
  que: i.que,
  datos: i.datos,
  folio: i.folio,
  paciente: i.paciente ?? null,
  servicio: i.servicio ?? null,
  tarea: i.tarea,
  clinica: Boolean(i.clinica),
});

/** Panorama de un vistazo (GET /operacion/panorama; Strapi decide quién lo ve): ventas, caja, pacientes, equipo y lo no cumplido. */
export async function panorama(ctx: Contexto) {
  const r = await ctx.strapi.get("/operacion/panorama");
  return r?.data ?? null;
}

export const esquemaCortes = z
  .object({
    dias: z.number().int().min(1).max(31).optional().describe("Cuántos días contando hoy (1 = hoy, 2 = hoy y ayer, 7 = la semana)"),
    farmacia: z.string().trim().min(2).max(60).optional().describe("Nombre de la sucursal para acotar; sin él, todas"),
  })
  .strict();

/** Cortes de caja del POS (GET /operacion/cortes; solo dirección y dirección médica). Solo lectura. */
export async function cortesCaja(ctx: Contexto, entrada: z.input<typeof esquemaCortes>) {
  const e = esquemaCortes.parse(entrada);
  const r = await ctx.strapi.get("/operacion/cortes", { dias: e.dias ?? 1, ...(e.farmacia ? { farmacia: e.farmacia } : {}) });
  return r?.data ?? null;
}

/** Puntos físicos (GET /operacion/puntos): dirección todos; la responsable de un punto, el suyo. */
export async function puntosFisicos(ctx: Contexto) {
  const r = await ctx.strapi.get("/operacion/puntos");
  return r?.data ?? null;
}

export const esquemaPrecios = z
  .object({
    buscar: z.string().trim().min(2).max(60).describe("Producto (nombre, sustancia o código de barras) o «consulta»"),
    farmacia: z.string().trim().min(2).max(60).optional().describe("Nombre de la sucursal para acotar; sin él, todas"),
  })
  .strict();

/** Precio en cada sucursal como lo cobra el POS (GET /operacion/precios), con existencia. Solo lectura. */
export async function preciosSucursal(ctx: Contexto, entrada: z.input<typeof esquemaPrecios>) {
  const e = esquemaPrecios.parse(entrada);
  const r = await ctx.strapi.get("/operacion/precios", { buscar: e.buscar, ...(e.farmacia ? { farmacia: e.farmacia } : {}) });
  return r?.data ?? null;
}

export type ConfigurarPunto = { nombre: string; farmacias?: string[]; doctores?: string[]; responsables?: string[]; origen?: string[]; borrar?: boolean };

/** Alta o cambio de un punto por nombres (PUT /operacion/puntos; solo dirección, lo valida Strapi). */
export async function configurarPunto(ctx: Contexto, e: ConfigurarPunto) {
  if (e.borrar) {
    const clave = e.nombre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const r = await ctx.strapi.put("/operacion/puntos", { data: { borrar: clave } });
    return r?.data ?? null;
  }
  const { borrar: _b, ...datos } = e;
  const r = await ctx.strapi.put("/operacion/puntos", { data: datos });
  return r?.data ?? null;
}

/** Estado de cada persona (GET /operacion/equipo/estado; Strapi decide quién lo ve). */
export async function estadoEquipo(ctx: Contexto) {
  const r = await ctx.strapi.get("/operacion/equipo/estado");
  return r?.data ?? null;
}

export async function misPendientes(ctx: Contexto) {
  const r = await ctx.strapi.get("/operacion/hoy");
  const d = r?.data ?? {};
  const decisiones = d.direccion?.decisiones ?? null;
  return {
    fecha: d.fecha,
    // Proyectos abiertos que esta persona sigue (supervisión, dirección o con requisitos suyos): van primero.
    proyectos: (d.proyectos ?? []).map(proyectoCorto),
    // Lo que alguien le escaló (decisiones, WhatsApp, cirugías en riesgo). Antes no llegaba al
    // asistente: el panel lo manda aparte y "¿qué hago?" respondía que no había nada.
    escalados: (d.escalados ?? []).map(escaladoCorto),
    vencidas: (d.vencidas ?? []).map(tareaCorta),
    hoy: (d.hoy ?? []).map(tareaCorta),
    bloqueadas: (d.bloqueadas ?? []).map(tareaCorta),
    porAceptar: (d.porAceptar ?? []).map(tareaCorta),
    // Solo el número: el detalle (nómina, pagos) se ve en el panel, no pasa por el modelo.
    confidenciales: (d.confidenciales ?? []).length,
    // Para decir en palabras cómo va ("llevas 3 de 5"); null fuera de jornada o sin meta.
    avance: d.avance ? { completadas: d.avance.completadas, meta: d.avance.meta, faltan: d.avance.faltan, porcentaje: d.avance.porcentaje } : null,
    ultimoBrief: d.ultimoBrief ? { titulo: d.ultimoBrief.titulo, puntos: (d.ultimoBrief.contenido?.items ?? []).map((i: any) => i.texto) } : null,
    // Solo dirección: quién espera algo de esta persona, ya ordenado (regla 40).
    decisiones: decisiones ? { total: decisiones.total, porClase: decisiones.porClase, items: (decisiones.items ?? []).map(decisionCorta), fuente: decisiones.fuente } : null,
    fuente: FUENTE_TAREAS,
  };
}

export const esquemaCirugias = z.object({ desde: FECHA.optional(), hasta: FECHA.optional() }).strict();

export async function contarCirugias(ctx: Contexto, entrada: z.input<typeof esquemaCirugias>) {
  const e = esquemaCirugias.parse(entrada);
  const r = await ctx.strapi.get("/reportes/cirugias", { desde: e.desde, hasta: e.hasta });
  const d = r.data;
  return {
    desde: d.desde,
    hasta: d.hasta,
    total: d.total,
    confirmadas: d.confirmadas,
    porEspecialista: d.porEspecialista,
    porHospital: d.porHospital,
    casos: d.casos.map((c: any) => ({ folio: c.folio, fecha: c.fecha, confirmada: c.confirmada, especialista: c.especialista, hospital: c.hospital })),
    fuente: d.fuente,
  };
}

export const esquemaEstudios = z
  .object({ caso: esquemaReferencia.optional(), pendientes: z.boolean().optional(), vencidos: z.boolean().optional(), mios: z.boolean().optional() })
  .strict();

/** Estudios: tipo, estado y fechas. Nunca el contenido del resultado (no existe en el sistema y no se interpreta). */
export async function listarEstudios(ctx: Contexto, entrada: z.input<typeof esquemaEstudios>) {
  const e = esquemaEstudios.parse(entrada);
  const q: Record<string, string | number> = { pageSize: 50 };
  if (e.caso) q.caso = (await obtenerCaso(ctx, e.caso)).documentId;
  if (e.pendientes) q.pendientes = "true";
  if (e.vencidos) q.vencidos = "true";
  if (e.mios) q.responsable = "yo";
  const r = await ctx.strapi.get("/estudios", q);
  return {
    total: r?.meta?.pagination?.total ?? 0,
    estudios: (r?.data ?? []).map((x: any) => ({
      folio: x.caso?.caseNumber ?? null,
      tipo: x.tipo,
      estado: x.estado,
      laboratorio: x.laboratorio?.nombre ?? x.proveedor ?? null,
      fechaPrometida: x.fechaPrometida,
      responsable: x.responsable?.nombre ?? null,
    })),
    fuente: "Estudios de Operación (Strapi)",
  };
}

export const esquemaActualizarTarea = z
  .object({
    tarea: z.string().regex(/^[a-z0-9]{20,32}$/),
    estado: z.enum(["en_curso", "bloqueada", "hecha", "cancelada"]).optional(),
    motivo: z.string().trim().min(1).max(1000).optional(),
    evidencia: z.string().trim().min(1).max(2000).optional(),
    /** Fecha a la que la persona se compromete a cerrar una tarea suya vencida (de hoy a 30 días). */
    fechaCompromiso: FECHA.optional(),
  })
  .strict();

/** Tareas propias; dirección y supervisión además cierran las de otros con evidencia o motivo. */
export async function actualizarTarea(ctx: Contexto, entrada: z.input<typeof esquemaActualizarTarea>) {
  const e = esquemaActualizarTarea.parse(entrada);
  if ((e.estado === "bloqueada" || e.estado === "cancelada") && !e.motivo) {
    throw new ErrorDeNegocio("VALIDATION", e.estado === "bloqueada" ? "Indica qué la bloquea." : "Indica el motivo de la cancelación.");
  }
  const mias = await ctx.strapi.get("/tareas", { responsable: "yo", estado: "abiertas", pageSize: 100 });
  if (!(mias?.data ?? []).some((t: any) => t.documentId === e.tarea)) {
    // Dirección o supervisión cierran lo de otro cuando les consta que ya se hizo (el equipo trabaja
    // mucho por WhatsApp): solo hecha (con evidencia de quién y qué) o cancelada (con motivo).
    // Quién es lo decide Strapi: /operacion/equipo/estado solo responde a esos niveles.
    const cerrar = (e.estado === "hecha" && e.evidencia) || (e.estado === "cancelada" && e.motivo);
    const supervisa = cerrar && !e.fechaCompromiso ? await ctx.strapi.get("/operacion/equipo/estado").then(() => true).catch(() => false) : false;
    if (!supervisa) {
      throw new ErrorDeNegocio(
        "NOT_FOUND",
        e.estado === "hecha" && !e.evidencia ? "Para cerrar la tarea de otra persona indica la evidencia (qué se hizo y quién lo dijo)." : "No tienes abierta esa tarea.",
      );
    }
  }
  // La fecha de compromiso va por su propia ruta: Strapi exige que sea de la persona responsable y que esté vencida.
  let r: any = null;
  if (e.fechaCompromiso) r = await ctx.strapi.put(`/tareas/${e.tarea}/compromiso`, { data: { fecha: e.fechaCompromiso } });
  const datos: Record<string, unknown> = {};
  if (e.estado) datos.estado = e.estado;
  if (e.motivo) datos.motivo = e.motivo;
  if (e.evidencia) datos.evidencia = e.evidencia;
  if (Object.keys(datos).length) r = await ctx.strapi.put(`/tareas/${e.tarea}`, { data: datos });
  if (!r) throw new ErrorDeNegocio("VALIDATION", "Nada que actualizar.");
  return { tarea: tareaCorta(r.data) };
}

export const esquemaEscalar = z
  .object({
    tipo: z.enum(["operativo", "clinico", "precio", "direccion", "urgencia"]),
    caso: esquemaReferencia.optional(),
    tarea: z.string().regex(/^[a-z0-9]{20,32}$/).optional(),
    motivo: z.string().trim().min(1).max(500),
  })
  .strict();

export async function escalar(ctx: Contexto, entrada: z.input<typeof esquemaEscalar>) {
  const e = esquemaEscalar.parse(entrada);
  const caso = e.caso ? (await obtenerCaso(ctx, e.caso)).documentId : undefined;
  const opKey = claveOperacion("escalar", [ctx.usuario.id, e.tipo, caso ?? null, e.tarea ?? null, e.motivo, diaJuarez(ctx.ahora())]);
  if (e.tipo === "urgencia") {
    const r = await ctx.strapi.post("/operacion/alertas", { data: { caso, fuente: "asistente", opKey } });
    return r.data;
  }
  const r = await ctx.strapi.post("/operacion/escalar", { data: { tipo: e.tipo, caso, tarea: e.tarea, motivo: e.motivo, opKey } });
  return r.data;
}

export const esquemaProponerEstudio = z
  .object({
    caso: esquemaReferencia,
    tipo: z.string().trim().min(2).max(120),
    laboratorio: z.string().trim().min(2).max(120).optional(),
    fechaPrometida: FECHA.optional(),
    costo: z.number().nonnegative().max(1_000_000).optional(),
    nota: z.string().trim().min(1).max(2000),
  })
  .strict();

/** Propone registrar un estudio (responsable por defecto: cotizaciones). Se aplica solo con Aprobar. */
export async function proponerEstudio(ctx: Contexto, entrada: z.input<typeof esquemaProponerEstudio>) {
  const e = esquemaProponerEstudio.parse(entrada);
  const caso = await obtenerCaso(ctx, e.caso);
  const p = emitirAccion(ctx, {
    k: "estudio",
    titulo: "Registrar estudio",
    casoDocumentId: caso.documentId,
    folio: caso.caseNumber ?? null,
    nota: e.nota,
    cambios: [
      { campo: "Estudio", actual: null, propuesto: e.tipo },
      ...(e.laboratorio ? [{ campo: "Laboratorio", actual: null, propuesto: e.laboratorio }] : []),
      ...(e.fechaPrometida ? [{ campo: "Fecha prometida", actual: null, propuesto: e.fechaPrometida }] : []),
      ...(e.costo != null ? [{ campo: "Costo", actual: null, propuesto: e.costo }] : []),
    ],
    datos: { tipo: e.tipo, laboratorio: e.laboratorio, fechaPrometida: e.fechaPrometida, costo: e.costo, estado: "solicitado" },
  });
  return { propuestaId: p.propuestaId, folio: p.folio, cambios: p.cambios, estado: "pendiente_de_aprobacion", instruccion: "Se registra solo si el usuario lo aprueba en la interfaz." };
}

// ── Mensajes directos del día (sin grupo de Meta) ─────────────────────────────

/**
 * La lista numerada de hoy de cada persona, como tarjeta con botón de WhatsApp:
 * quien la pide (dirección o supervisión) la manda desde su WhatsApp con un
 * toque. Nada sale solo y Meta no cobra. Al modelo solo le regresa el resumen.
 */
export async function mensajesEquipo(ctx: Contexto) {
  const r = await ctx.strapi.get("/operacion/pm/mensajes");
  const mensajes: Array<{ persona: string; documentId: string; pendientes: number; texto: string; enlace: string | null }> = r?.data?.mensajes ?? [];
  const fecha = r?.data?.fecha ?? "";
  for (const m of mensajes) {
    (ctx.tarjetas ??= []).push({ tipo: "aviso_tarea", id: `D-${m.documentId}-${fecha}`, para: m.persona, enlace: m.enlace, texto: m.texto, folio: null, casoDocumentId: null });
  }
  return {
    fecha,
    personas: mensajes.map((m) => ({ persona: m.persona, pendientes: m.pendientes, sinWhatsapp: !m.enlace })),
    nota: "Cada mensaje ya salió como tarjeta con su botón de WhatsApp: no repitas los textos.",
  };
}

/**
 * Qué pedirle a cada persona esta semana (GET /operacion/semana/pedir): lo
 * chueco en lo suyo con su dato. Cada persona sale como tarjeta con su botón
 * de WhatsApp; al modelo le regresa la lista para resumir, no los textos.
 */
export async function quePedirSemana(ctx: Contexto) {
  const r = await ctx.strapi.get("/operacion/semana/pedir");
  const personas: Array<{ persona: string; documentId: string; pedidos: Array<{ que: string; porque: string }>; texto: string; enlace: string | null }> = r?.data?.personas ?? [];
  const fecha = r?.data?.fecha ?? "";
  for (const p of personas) {
    (ctx.tarjetas ??= []).push({ tipo: "aviso_tarea", id: `P-${p.documentId}-${fecha}`, para: p.persona, enlace: p.enlace, texto: p.texto, folio: null, casoDocumentId: null });
  }
  return {
    fecha,
    personas: personas.map((p) => ({ persona: p.persona, cuantos: p.pedidos.length, porque: p.pedidos.map((x) => x.porque), sinWhatsapp: !p.enlace })),
    nota: "Cada persona ya salió como tarjeta con su botón de WhatsApp y su lista: no repitas los textos.",
  };
}

/** Las vencidas explicadas (GET /operacion/atrasadas): depurables, avisos del sistema y de personas con la acción del asistente. */
export async function atrasadas(ctx: Contexto) {
  const r = await ctx.strapi.get("/operacion/atrasadas");
  return r?.data ?? null;
}

/** Cancela ya los avisos del sistema que no aplican (POST /operacion/atrasadas/depurar). Nunca toca tareas de personas. */
export async function depurarAtrasadas(ctx: Contexto) {
  const r = await ctx.strapi.post("/operacion/atrasadas/depurar", { data: {} });
  return r?.data ?? null;
}

export type ReporteEquipo = { persona: string; numeros: number[]; accion: "hecho" | "no_contesta" | "bloqueado" | "en_curso"; nota?: string };

/** Lo que una persona contestó («1 y 3 hecho») sobre su lista de hoy. */
export async function reporteEquipo(ctx: Contexto, e: ReporteEquipo) {
  const r = await ctx.strapi.post("/operacion/pm/reporte", { data: e });
  return r?.data ?? null;
}
