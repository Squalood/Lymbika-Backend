/**
 * Tareas desde el agente. El responsable se resuelve contra el equipo real
 * (GET /cases/equipo/miembros) por nombre o "yo"; si el nombre coincide con
 * varios, es AMBIGUOUS y el agente debe preguntar.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { esquemaReferencia, obtenerCaso } from "./casos.ts";
import { claveOperacion, diaJuarez } from "./claves.ts";
import { nombreDePila } from "./privacidad.ts";
import { enlaceWhatsapp } from "./triage.ts";

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.");

const normalizar = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** documentId de un miembro del equipo a partir de "yo", su documentId o su nombre. */
export async function resolverMiembro(ctx: Contexto, valor: string): Promise<{ documentId: string; nombre: string }> {
  if (normalizar(valor) === "yo") return { documentId: ctx.usuario.documentId, nombre: ctx.usuario.nombre };
  const r = await ctx.strapi.get("/cases/equipo/miembros");
  const equipo: Array<{ documentId: string; nombre: string }> = r?.data ?? [];
  const exacto = equipo.find((m) => m.documentId === valor || normalizar(m.nombre) === normalizar(valor));
  if (exacto) return exacto;
  const parciales = equipo.filter((m) => normalizar(m.nombre).includes(normalizar(valor)));
  if (parciales.length === 1) return parciales[0];
  if (parciales.length > 1) {
    throw new ErrorDeNegocio("AMBIGUOUS", `"${valor}" coincide con varias personas del equipo.`, {
      opciones: parciales.map((m) => m.nombre),
    });
  }
  throw new ErrorDeNegocio("NOT_FOUND", `No hay nadie del equipo llamado "${valor}".`);
}

/**
 * Tipos de tarea sin caso que el asistente puede crear (trabajo entre el
 * equipo: "Adilene, prepara el brochure para el jueves"; cierre de mes:
 * pagos, nómina, facturación). Los confidenciales los decide Strapi: solo
 * quien ve lo confidencial los crea, y solo para alguien que también lo ve.
 */
export const TIPOS_SIN_CASO_AGENTE = [
  "administracion_apoyo",
  "administracion",
  "control",
  "datos",
  "incidencia",
  "decision_direccion",
  "facturacion",
  "pagos",
  "depositos",
  "conciliacion",
  "honorarios",
  "nomina",
  "contratos",
  // Con o sin caso: la asigna Strapi a quien coordina las citas de especialidad.
  "cita_especialidad",
  // Prospectos y visitas a médicos; trámites de regulación sanitaria.
  "comercial",
  "regulatorio",
] as const;

export const esquemaTarea = z
  .object({
    caso: esquemaReferencia.optional(),
    titulo: z.string().trim().min(1).max(200),
    responsable: z.string().trim().min(1).max(80).optional(),
    vencimiento: FECHA.optional(),
    tipo: z.enum(TIPOS_SIN_CASO_AGENTE).optional(),
  })
  .strict();

export async function crearTarea(ctx: Contexto, entrada: z.input<typeof esquemaTarea>) {
  const e = esquemaTarea.parse(entrada);
  // Con caso: tarea de seguimiento del caso, como siempre. Sin caso: trabajo
  // entre el equipo (por defecto apoyo administrativo).
  const caso = e.caso ? await obtenerCaso(ctx, e.caso) : null;
  // Cita de especialidad: el dueño lo fija Configuración (Strapi), no el modelo.
  const esCita = e.tipo === "cita_especialidad";
  const responsable = e.responsable && !esCita ? await resolverMiembro(ctx, e.responsable) : null;
  const opKey = claveOperacion("tarea", [
    ctx.usuario.id,
    caso?.documentId ?? null,
    e.titulo,
    responsable?.documentId ?? null,
    e.vencimiento ?? null,
    diaJuarez(ctx.ahora()),
  ]);
  const r = await ctx.strapi.post("/tareas", {
    data: {
      caso: caso?.documentId ?? null,
      titulo: e.titulo,
      responsable: responsable?.documentId ?? null,
      vencimiento: e.vencimiento ?? null,
      opKey,
      ...(caso ? (esCita ? { tipoTrabajo: "cita_especialidad" } : {}) : { tipoTrabajo: e.tipo ?? "administracion_apoyo" }),
    },
  });
  const tarea = resumirTarea(r.data);
  // Para otra persona: botón para avisarle por WhatsApp con el mensaje listo (todo el equipo se coordina por ahí).
  const destino = responsable ?? (esCita && r.data?.responsable?.documentId ? { documentId: r.data.responsable.documentId, nombre: r.data.responsable.nombre } : null);
  if (destino && destino.documentId !== ctx.usuario.documentId) {
    await avisarResponsable(ctx, destino, tarea, caso?.documentId ?? null, caso ? nombreDePila(caso.fullName) : null);
  }
  return { tarea, duplicado: Boolean(r.meta?.duplicado) };
}

async function avisarResponsable(
  ctx: Contexto,
  responsable: { documentId: string; nombre: string },
  tarea: ReturnType<typeof resumirTarea>,
  casoDocumentId: string | null,
  paciente: string | null = null,
) {
  let whatsapp: string | null = null;
  try {
    const r = await ctx.strapi.get("/operacion/equipo");
    whatsapp = (r?.data ?? []).find((m: any) => m.documentId === responsable.documentId)?.whatsapp ?? null;
  } catch {
    whatsapp = null; // sin directorio, el mensaje queda para copiar
  }
  const fecha = tarea.vencimiento ? `, para el ${tarea.vencimiento.split("-").reverse().join("/")}` : "";
  // Con el nombre de pila del paciente para reconocerlo sin memorizar el folio (equipo interno, regla 10).
  const quien = tarea.folio ? (paciente ? `${paciente} (${tarea.folio})` : tarea.folio) : null;
  const titulo = quien && tarea.folio && tarea.titulo.includes(tarea.folio) ? tarea.titulo.replace(tarea.folio, quien) : `${tarea.titulo}${quien ? ` — ${quien}` : ""}`;
  const texto = `Hola ${nombreDePila(responsable.nombre)}, te dejé una tarea en el asistente: ${titulo}${fecha}. La ves en lymbika.com/asistente.`;
  (ctx.tarjetas ??= []).push({
    tipo: "aviso_tarea",
    id: `A-${tarea.documentId}`,
    para: responsable.nombre,
    enlace: whatsapp ? enlaceWhatsapp(whatsapp, texto) : null,
    texto,
    folio: tarea.folio,
    casoDocumentId,
  });
}

export const esquemaListarTareas = z
  .object({
    estado: z.enum(["pendiente", "hecha", "cancelada"]).optional(),
    responsable: z.string().trim().min(1).max(80).optional(),
    caso: esquemaReferencia.optional(),
    vencidas: z.boolean().optional(),
  })
  .strict();

export async function listarTareas(ctx: Contexto, entrada: z.input<typeof esquemaListarTareas>) {
  const e = esquemaListarTareas.parse(entrada);
  const consulta: Record<string, string | number> = { pageSize: 50 };
  if (e.estado) consulta.estado = e.estado;
  if (e.vencidas) consulta.vencidas = "true";
  if (e.responsable) {
    consulta.responsable = normalizar(e.responsable) === "ninguno" ? "ninguno" : (await resolverMiembro(ctx, e.responsable)).documentId;
  }
  if (e.caso) consulta.caso = (await obtenerCaso(ctx, e.caso)).documentId;
  const r = await ctx.strapi.get("/tareas", consulta);
  return { total: r?.meta?.pagination?.total ?? 0, tareas: (r?.data ?? []).map(resumirTarea) };
}

function resumirTarea(t: any) {
  return {
    documentId: t.documentId,
    titulo: t.titulo,
    estado: t.estado,
    vencimiento: t.vencimiento,
    folio: t.caso?.caseNumber ?? null,
    responsable: t.responsable?.nombre ?? null,
  };
}
