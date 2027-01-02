/**
 * «Ya lo atendí» (1-ene-2027, Dr. Parra: «los pacientes atrasados del Dr. Guinto ya fueron
 * atendidos, quiero poder modificar o darle visto»). Reglas puras de qué se cierra en la lista del
 * equipo cuando el médico resuelve un atrasado. Nunca cobro, cotización, estudios ni confidencial:
 * eso lo cierra el equipo, y al médico ya no se le muestra como atrasado.
 */
import { esDeCobro, esDeEstudio, tareasPreoperatorias } from "../../entrega/utils/cirugia-pasada";

export type Que = "atendido" | "operado" | "mover" | "deshacer";
export const QUE: Que[] = ["atendido", "operado", "mover", "deshacer"];
export const PREFIJO_MARCA = "atendido:";

export type TareaAtrasada = {
  documentId: string;
  titulo: string | null;
  tipoTrabajo: string | null;
  estado: string;
  vencimiento?: string | null;
  confidencial?: boolean | null;
  estudio?: { documentId: string; estado?: string | null } | null;
};
/** Lo que queda en la bitácora: sirve para quitar el atraso de su vista y para deshacer. */
export type Marca = {
  que: Exclude<Que, "deshacer">;
  en: string;
  doctor: string;
  nombre: string;
  tareas: Array<{ id: string; estado: string; vencimiento: string | null }>;
  /** Solo «operado»: cómo estaba el caso. */
  antes?: { estado: string | null } | null;
  fecha?: string | null;
  deshecha?: string | null;
};

const ABIERTAS = ["pendiente", "en_curso", "bloqueada"];
const vencida = (t: TareaAtrasada, hoy: string) => ABIERTAS.includes(t.estado) && !t.confidencial && Boolean(t.vencimiento && t.vencimiento < hoy);
/** Lo que se resuelve con que el paciente ya fue visto: su seguimiento o su cita. */
const DE_VER_AL_PACIENTE = ["seguimiento", "agenda", "cita_especialidad"];

export function tareasPorCerrar(tareas: TareaAtrasada[], hoy: string, que: "atendido" | "operado"): TareaAtrasada[] {
  const visibles = tareas.filter((t) => !t.confidencial);
  if (que === "operado") {
    const ids = new Set(tareasPreoperatorias(visibles as any).filter((t) => t.marcada).map((t) => t.documentId));
    return visibles.filter((t) => ids.has(t.documentId));
  }
  return visibles.filter((t) => vencida(t, hoy) && DE_VER_AL_PACIENTE.includes(t.tipoTrabajo ?? "") && !esDeCobro(t) && !esDeEstudio(t));
}

/** «Cambiar fecha»: todo lo vencido que el médico ve, menos lo de cobro. */
export const tareasPorMover = (tareas: TareaAtrasada[], hoy: string) => tareas.filter((t) => vencida(t, hoy) && !["pagos", "facturacion", "depositos", "conciliacion", "honorarios"].includes(t.tipoTrabajo ?? ""));

/** La última marca que sigue valiendo (las deshechas no cuentan). «Mover» no da por atendido. */
export function marcaVigente(datos: unknown[], doctor?: string | null): Marca | null {
  const m = (datos as Marca[]).filter((d) => d && QUE.includes(d.que) && !d.deshecha && (!doctor || d.doctor === doctor));
  return m.sort((a, b) => b.en.localeCompare(a.en))[0] ?? null;
}
