/**
 * Citas en el dashboard (dic-2026): qué se puede hacer con cada una, en qué pestaña sale y qué
 * WhatsApp se le manda al paciente. Lógica pura, sin base de datos (la prueban las unitarias).
 */
import { ZONAS, instante, reloj } from "./agendador";

export type EstadoCita = "apartada" | "confirmada" | "cancelada" | "asistio" | "no_asistio";
export type AccionCita = "confirmar" | "cancelar" | "asistio" | "no_asistio";
export type VistaCitas = "por_confirmar" | "proximas" | "anteriores" | "agenda";

export const VISTAS: readonly VistaCitas[] = ["por_confirmar", "proximas", "anteriores", "agenda"];
export const ESTADO_DE: Record<AccionCita, EstadoCita> = { confirmar: "confirmada", cancelar: "cancelada", asistio: "asistio", no_asistio: "no_asistio" };
export const esAccion = (a: unknown): a is AccionCita => typeof a === "string" && Object.keys(ESTADO_DE).includes(a);

/**
 * Antes de la hora se confirma o se cancela; ya pasada, solo se anota si el paciente vino (y se
 * puede corregir). Una cancelada no revive: su hora pudo tomarla otra persona.
 */
export function accionesDe(estado: EstadoCita, inicio: Date, ahora = new Date()): AccionCita[] {
  if (estado === "cancelada") return [];
  if (inicio.getTime() > ahora.getTime()) {
    return estado === "apartada" ? ["confirmar", "cancelar"] : estado === "confirmada" ? ["cancelar"] : [];
  }
  return (["asistio", "no_asistio"] as const).filter((a) => a !== estado);
}

/** Por qué no se puede, en palabras para quien lo intentó (casi siempre alguien se adelantó). */
export function motivoDeRechazo(estado: EstadoCita, inicio: Date, ahora = new Date()): string {
  if (estado === "cancelada") return "Esta cita ya está cancelada.";
  if (inicio.getTime() <= ahora.getTime()) return "La hora de esta cita ya pasó: anota si el paciente asistió.";
  if (estado === "confirmada") return "Esta cita ya está confirmada.";
  return "Todavía no es la hora de esta cita.";
}

/** Inicio del día de hoy en la zona de operación. */
export function inicioDeHoy(ahora = new Date()): Date {
  return instante(reloj(ahora, ZONAS[0]).fecha, "00:00", ZONAS[0]);
}

/**
 * Las tres pestañas del equipo parten todas las citas sin repetir ninguna; lo de hoy sigue a la
 * vista aunque ya haya pasado la hora. «agenda» es la del médico: lo vigente de hoy en adelante.
 */
export function filtroDeVista(vista: VistaCitas, ahora = new Date()) {
  const hoy = inicioDeHoy(ahora).toISOString();
  if (vista === "por_confirmar") return { estado: { $eq: "apartada" }, inicio: { $gte: hoy } };
  if (vista === "proximas") return { estado: { $eq: "confirmada" }, inicio: { $gte: hoy } };
  if (vista === "agenda") return { estado: { $in: ["apartada", "confirmada"] }, inicio: { $gte: hoy } };
  return { $or: [{ inicio: { $lt: hoy } }, { estado: { $in: ["cancelada", "asistio", "no_asistio"] } }] };
}

export type CitaParaMensaje = { estado: EstadoCita; paciente: string; doctor: string; cuando: string; lugar: string | null; folio: string };

/** Habla de «la cita de <paciente>» porque el teléfono puede ser de un familiar. */
export function mensajeWhatsapp(c: CitaParaMensaje): string {
  const cita = `la cita de ${c.paciente} con ${c.doctor}`;
  if (c.estado === "confirmada") {
    return [`Hola, somos el equipo de Lymbika. Queda confirmada ${cita}.`, `Cuándo: ${c.cuando}`, c.lugar && `Lugar: ${c.lugar}`, `Folio: ${c.folio}`, "Si no puede asistir, avísenos por este medio para dar el lugar a alguien más."]
      .filter(Boolean)
      .join("\n");
  }
  if (c.estado === "cancelada") {
    return `Hola, somos el equipo de Lymbika. Se canceló ${cita} del ${c.cuando} (folio ${c.folio}). Si quiere otra fecha, con gusto le ayudamos.`;
  }
  return `Hola, somos el equipo de Lymbika. Le escribimos por ${cita}: ${c.cuando} (folio ${c.folio}).`;
}
