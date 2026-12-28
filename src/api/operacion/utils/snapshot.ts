/**
 * Foto de la operación para las rutinas: casos, tareas, estudios, bitácora
 * reciente, entregas del día y facturas. Se carga una vez por ciclo y las
 * rutinas (funciones puras en rutinas.ts) calculan sobre ella.
 *
 * Regla 12: aquí no entra el nombre del paciente ni su teléfono; solo folio.
 */

import { incluirCasosDePrueba } from "../../resumen/utils/datos";
import { leerAjustes } from "./ajustes";
import { combinarProyectos, type Proyecto } from "./proyectos";
import { sumarDias } from "../../case/utils/fechas";
import { SIN_AVISOS_MEDICO } from "../../entrega/utils/avisos-medico";

export type CasoOp = {
  id: number;
  documentId: string;
  folio: string;
  estado: string;
  abierto: boolean;
  priority: string | null;
  emergencyFlag: boolean;
  nextAction: string | null;
  ownerId: number | null;
  /** Coordinador del caso (quien lo lleva); para contar quién registró cada contacto. */
  coordinadorId: number | null;
  nextActionDue: string | null;
  nextReviewDate: string | null;
  blocker: string | null;
  surgeryDate: string | null;
  surgeryDateConfirmed: boolean;
  quotePresented: boolean;
  /** Vigencia de la cotización (YYYY-MM-DD). Opcional en las fotos de prueba. */
  quoteValidUntil?: string | null;
  /** Cuándo se presentó la cotización (lifecycle de case, 25-dic-2026). */
  cotizacionPresentadaEn?: string | null;
  surgeryIndicated: string | null;
  intent: string | null;
  channel: string | null;
  closeReason: string | null;
  especialista: string | null;
  hospital: string | null;
  especialidad: string | null;
  createdAt: string;
  updatedAt: string;
  ultimaActividad: string | null;
};

export type TareaOp = {
  documentId: string;
  titulo: string;
  estado: string;
  tipo: string;
  confidencial: boolean;
  prioridad: string;
  vencimiento: string | null;
  minutos: number;
  responsableId: number | null;
  sugeridoId: number | null;
  aceptacion: string;
  evidencia: string | null;
  completadaEn: string | null;
  bloqueadaDesde: string | null;
  /** Cuándo la empezó su responsable (botón Empezar): cuenta como avance. */
  iniciadaEn: string | null;
  origen: string | null;
  opKey: string | null;
  casoDocumentId: string | null;
  folio: string | null;
  createdAt: string;
  /** Quién la creó (quien escaló o delegó): a quién se le responde una decisión. */
  autorId?: number | null;
  /** Objetivo del contexto de empresa al que aporta (tareas del planeador). */
  objetivo?: string | null;
  /** Clave del proyecto sin caso al que pertenece (proyectos.ts). */
  proyecto?: string | null;
  /** Fecha que puso la persona al tener 7+ días de atraso (vencidos.ts). */
  fechaCompromiso?: string | null;
  /** Último aviso de vencida que ya se le dio a la persona. */
  avisoVencido?: string | null;
};

export type EstudioOp = {
  documentId: string;
  tipo: string;
  estado: string;
  fechaPrometida: string | null;
  /** Cuándo se pidió (puntos físicos: estudios de la semana). */
  createdAt?: string | null;
  requerido: boolean;
  casoDocumentId: string | null;
  folio: string | null;
  responsableId: number | null;
};

/** casoDocumentId y folio vacíos ("") en los registros diarios sin caso (tipoRegistro). */
export type ActividadOp = { casoDocumentId: string; folio: string; autorId: number | null; tipo: string; fecha: string; cambios: any; tipoRegistro?: string | null; dia?: string | null };
export type EntregaOp = { tipo: string; destinatarioId: number | null; respondida: boolean; respondidaEn: string | null; fecha: string };
export type FacturaOp = { estado: string; estadoPago: string | null; total: number; fecha: string | null };

export type Snapshot = {
  casos: CasoOp[];
  tareas: TareaOp[];
  estudios: EstudioOp[];
  actividades: ActividadOp[];
  entregasHoy: EntregaOp[];
  facturas: FacturaOp[] | null; // null = no se pudo leer (ND)
  /** Proyectos sin caso (abiertos y cerrados). Opcional para las pruebas puras. */
  proyectos?: Proyecto[];
};

const iso = (v: any) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const CERRADAS = ["closed_won", "closed_lost"];

export async function cargarSnapshot(strapi: any, hoy: string): Promise<Snapshot> {
  const filtrosCaso: any[] = [];
  if (!incluirCasosDePrueba()) filtrosCaso.push({ isTest: { $ne: true } });
  const desdeActividad = `${sumarDias(hoy, -40)}T00:00:00.000Z`;

  const [casos, tareas, estudios, actividades, entregas] = await Promise.all([
    strapi.db.query("api::case.case").findMany({
      where: filtrosCaso.length ? { $and: filtrosCaso } : {},
      select: [
        "documentId", "caseNumber", "estado", "priority", "emergencyFlag", "nextAction", "nextActionDue",
        "nextReviewDate", "blocker", "surgeryDate", "surgeryDateConfirmed", "quotePresented", "quoteValidUntil", "cotizacionPresentadaEn", "surgeryIndicated",
        "intent", "channel", "closeReason", "createdAt", "updatedAt",
      ],
      populate: {
        nextActionOwner: { select: ["id"] },
        coordinator: { select: ["id"] },
        selected_doctor: { select: ["doctorName"] },
        hospital: { select: ["hospitalName"] },
        medical_service: { select: ["name"], populate: { specialty: { select: ["serviceName"] } } },
      },
    }),
    strapi.db.query("api::tarea.tarea").findMany({
      select: ["documentId", "titulo", "estado", "tipoTrabajo", "confidencial", "prioridad", "vencimiento", "minutosEstimados", "aceptacion", "evidencia", "completadaEn", "bloqueadaDesde", "iniciadaEn", "origen", "opKey", "createdAt", "proyecto", "objetivo", "fechaCompromiso", "avisoVencido"],
      populate: { responsable: { select: ["id"] }, responsableSugerido: { select: ["id"] }, autor: { select: ["id"] }, caso: { select: ["documentId", "caseNumber"] } },
    }),
    strapi.db.query("api::estudio.estudio").findMany({
      // Requisitos de cirugía sin pedir («falta») o que no aplican no son estudios pedidos ni atrasados.
      where: { estado: { $notIn: ["falta", "no_aplica"] } },
      select: ["documentId", "tipo", "estado", "fechaPrometida", "requeridoParaCirugia", "createdAt"],
      populate: { caso: { select: ["documentId", "caseNumber"] }, responsable: { select: ["id"] } },
    }),
    strapi.db.query("api::actividad.actividad").findMany({
      where: { fecha: { $gte: desdeActividad } },
      select: ["tipo", "fecha", "cambios", "tipoRegistro", "dia"],
      populate: { caso: { select: ["documentId", "caseNumber"] }, autor: { select: ["id"] } },
    }),
    strapi.db.query("api::entrega.entrega").findMany({
      // Los avisos del médico son solo suyos: nunca cuentan en resúmenes ni rutinas del equipo.
      where: { $and: [{ fecha: { $eq: hoy } }, SIN_AVISOS_MEDICO] },
      select: ["tipo", "fecha", "respondidaEn"],
      populate: { destinatario: { select: ["id"] } },
    }),
  ]);

  // leerAjustes nunca lanza: sin ajustes quedan los proyectos iniciales.
  const proyectos = combinarProyectos((await leerAjustes(strapi)).proyectos);

  let facturas: FacturaOp[] | null = null;
  try {
    const f = await strapi.db.query("api::factura.factura").findMany({ select: ["estado", "estadoPago", "total", "fecha"] });
    facturas = f.map((x: any) => ({ estado: x.estado, estadoPago: x.estadoPago ?? null, total: Number(x.total ?? 0), fecha: iso(x.fecha) }));
  } catch {
    facturas = null;
  }

  const ultima = new Map<string, string>();
  const acts: ActividadOp[] = [];
  for (const a of actividades) {
    const registro = { tipoRegistro: a.tipoRegistro ?? null, dia: a.dia ?? null };
    // Registros diarios sin caso: cuentan en el ritmo de quien los hizo, no en ningún caso.
    if (!a.caso?.documentId) {
      if (a.tipoRegistro) acts.push({ casoDocumentId: "", folio: "", autorId: a.autor?.id ?? null, tipo: a.tipo, fecha: iso(a.fecha)!, cambios: a.cambios, ...registro });
      continue;
    }
    const fecha = iso(a.fecha)!;
    acts.push({ casoDocumentId: a.caso.documentId, folio: a.caso.caseNumber, autorId: a.autor?.id ?? null, tipo: a.tipo, fecha, cambios: a.cambios, ...registro });
    if (!ultima.has(a.caso.documentId) || ultima.get(a.caso.documentId)! < fecha) ultima.set(a.caso.documentId, fecha);
  }

  return {
    casos: casos.map((c: any) => ({
      id: c.id,
      documentId: c.documentId,
      folio: c.caseNumber ?? "sin folio",
      estado: c.estado,
      abierto: !CERRADAS.includes(c.estado),
      priority: c.priority ?? null,
      emergencyFlag: Boolean(c.emergencyFlag),
      nextAction: c.nextAction ?? null,
      ownerId: c.nextActionOwner?.id ?? null,
      coordinadorId: c.coordinator?.id ?? null,
      nextActionDue: c.nextActionDue ?? null,
      nextReviewDate: c.nextReviewDate ?? null,
      blocker: c.blocker ?? null,
      surgeryDate: iso(c.surgeryDate),
      surgeryDateConfirmed: Boolean(c.surgeryDateConfirmed),
      quotePresented: Boolean(c.quotePresented),
      quoteValidUntil: c.quoteValidUntil ? String(c.quoteValidUntil).slice(0, 10) : null,
      cotizacionPresentadaEn: iso(c.cotizacionPresentadaEn),
      surgeryIndicated: c.surgeryIndicated ?? null,
      intent: c.intent ?? null,
      channel: c.channel ?? null,
      closeReason: c.closeReason ?? null,
      especialista: c.selected_doctor?.doctorName ?? null,
      hospital: c.hospital?.hospitalName ?? null,
      especialidad: c.medical_service?.specialty?.serviceName ?? c.medical_service?.name ?? null,
      createdAt: iso(c.createdAt)!,
      updatedAt: iso(c.updatedAt)!,
      ultimaActividad: ultima.get(c.documentId) ?? null,
    })),
    tareas: tareas.map((t: any) => ({
      documentId: t.documentId,
      titulo: t.titulo,
      estado: t.estado,
      tipo: t.tipoTrabajo ?? "seguimiento",
      confidencial: Boolean(t.confidencial),
      prioridad: t.prioridad ?? "normal",
      vencimiento: t.vencimiento ?? null,
      minutos: t.minutosEstimados ?? 30,
      responsableId: t.responsable?.id ?? null,
      sugeridoId: t.responsableSugerido?.id ?? null,
      aceptacion: t.aceptacion ?? "aceptada",
      evidencia: t.evidencia ?? null,
      completadaEn: iso(t.completadaEn),
      bloqueadaDesde: iso(t.bloqueadaDesde),
      iniciadaEn: iso(t.iniciadaEn),
      origen: t.origen ?? null,
      objetivo: t.objetivo ?? null,
      opKey: t.opKey ?? null,
      casoDocumentId: t.caso?.documentId ?? null,
      folio: t.caso?.caseNumber ?? null,
      createdAt: iso(t.createdAt)!,
      autorId: t.autor?.id ?? null,
      proyecto: t.proyecto ?? null,
      fechaCompromiso: t.fechaCompromiso ?? null,
      avisoVencido: t.avisoVencido ?? null,
    })),
    estudios: estudios.map((e: any) => ({
      documentId: e.documentId,
      tipo: e.tipo,
      estado: e.estado,
      fechaPrometida: e.fechaPrometida ?? null,
      createdAt: iso(e.createdAt),
      requerido: e.requeridoParaCirugia !== false,
      casoDocumentId: e.caso?.documentId ?? null,
      folio: e.caso?.caseNumber ?? null,
      responsableId: e.responsable?.id ?? null,
    })),
    actividades: acts,
    entregasHoy: entregas.map((e: any) => ({ tipo: e.tipo, destinatarioId: e.destinatario?.id ?? null, respondida: Boolean(e.respondidaEn), respondidaEn: iso(e.respondidaEn), fecha: e.fecha })),
    facturas,
    proyectos,
  };
}
