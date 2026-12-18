/**
 * Modo práctica del doctor (dic-2026, pedido del Dr. Parra): reglas puras, sin Strapi,
 * para probarlas sin base de datos. Las horas se guardan en ISO (UTC) y cada pantalla las muestra
 * en su zona: Delicias y Juárez no comparten horario.
 *
 * Una práctica = una vez que el doctor la abre, hasta que la cierra. Estados: `en_camino`
 * (con hora estimada de llegada), `activa` (consultorio o videollamada) y `cerrada`.
 * Si el doctor olvida cerrarla, se da por cerrada a las HORAS_MAXIMAS de abierta
 * (`cierreAutomatico`), para que la página pública no diga "Atendiendo ahora" toda la noche.
 */

export type Estado = "en_camino" | "activa" | "cerrada";
export type Modalidad = "consultorio" | "videollamada";
export type Evento = { en: string; tipo: "abrio" | "en_camino" | "llego" | "cambio" | "cerro" | "cierre_automatico"; texto: string };

export const HORAS_MAXIMAS = 14;
/** Minutos aceptados para "llego en…": de 5 min a 3 h. */
export const MINUTOS_MIN = 5;
export const MINUTOS_MAX = 180;

export type PracticaLeida = {
  documentId: string;
  estado: Estado;
  modalidad: Modalidad;
  abiertaEn: string;
  llegadaEstimada?: string | null;
  llegoEn?: string | null;
  cerradaEn?: string | null;
  cierreAutomatico?: boolean | null;
  eventos?: Evento[] | null;
};

/** Lo que pide el doctor al abrir: ya está (consultorio o videollamada) o va en camino (minutos). */
export type Apertura = { modalidad: Modalidad; minutos: number | null };

export function validarApertura(datos: any): Apertura | { error: string } {
  const modalidad = datos?.modalidad === "videollamada" ? "videollamada" : datos?.modalidad === "consultorio" || datos?.modalidad == null ? "consultorio" : null;
  if (!modalidad) return { error: "Modalidad no válida." };
  if (datos?.minutos == null || datos?.minutos === "") return { modalidad, minutos: null };
  const minutos = Number(datos.minutos);
  if (!Number.isInteger(minutos) || minutos < MINUTOS_MIN || minutos > MINUTOS_MAX) return { error: `Los minutos van de ${MINUTOS_MIN} a ${MINUTOS_MAX}.` };
  if (modalidad === "videollamada") return { error: "En videollamada no hay hora de llegada." };
  return { modalidad, minutos };
}

/** ¿Ya pasó el tope y hay que darla por cerrada? */
export function vencida(p: Pick<PracticaLeida, "estado" | "abiertaEn">, ahora: Date): boolean {
  if (p.estado === "cerrada") return false;
  return ahora.getTime() - new Date(p.abiertaEn).getTime() > HORAS_MAXIMAS * 3600_000;
}

export function evento(tipo: Evento["tipo"], texto: string, ahora: Date): Evento {
  return { en: ahora.toISOString(), tipo, texto: texto.slice(0, 200) };
}

/** Datos para abrir. Si ya hay una abierta, el controller la actualiza en lugar de crear otra. */
export function datosApertura(a: Apertura, ahora: Date) {
  const llega = a.minutos ? new Date(ahora.getTime() + a.minutos * 60_000) : null;
  return {
    estado: (llega ? "en_camino" : "activa") as Estado,
    modalidad: a.modalidad,
    llegadaEstimada: llega ? llega.toISOString() : null,
    llegoEn: llega ? null : a.modalidad === "consultorio" ? ahora.toISOString() : null,
    evento: llega
      ? evento("en_camino", `En camino (dijo ${a.minutos} min)`, ahora)
      : evento("abrio", a.modalidad === "videollamada" ? "Abrió su práctica por videollamada" : "Abrió su práctica en el consultorio", ahora),
  };
}

export function minutosEntre(desde: string, hasta: string | Date): number {
  return Math.max(0, Math.round((new Date(hasta).getTime() - new Date(desde).getTime()) / 60_000));
}

/** Para el registro del doctor y el panel del equipo. */
export function resumen(p: PracticaLeida & { doctor?: { documentId: string; doctorName?: string; slug?: string } | null }, ahora: Date) {
  const fin = p.cerradaEn ?? (p.estado === "cerrada" ? p.abiertaEn : ahora.toISOString());
  const desdeLlegada = p.llegoEn ?? (p.modalidad === "videollamada" ? p.abiertaEn : null);
  return {
    documentId: p.documentId,
    doctor: p.doctor ? { documentId: p.doctor.documentId, nombre: p.doctor.doctorName ?? "", slug: p.doctor.slug ?? null } : null,
    estado: p.estado,
    modalidad: p.modalidad,
    abiertaEn: p.abiertaEn,
    llegadaEstimada: p.llegadaEstimada ?? null,
    llegoEn: p.llegoEn ?? null,
    cerradaEn: p.cerradaEn ?? null,
    cierreAutomatico: Boolean(p.cierreAutomatico),
    /** Minutos atendiendo: desde que llegó (o abrió por videollamada) hasta que cerró o ahora. */
    minutos: desdeLlegada ? minutosEntre(desdeLlegada, fin) : 0,
    /** Minutos tarde contra la hora que dijo (negativo = llegó antes). */
    retraso: p.llegadaEstimada && p.llegoEn ? Math.round((new Date(p.llegoEn).getTime() - new Date(p.llegadaEstimada).getTime()) / 60_000) : null,
    eventos: Array.isArray(p.eventos) ? p.eventos : [],
  };
}

/**
 * Lo único que ve la página pública: estado y hora estimada. Nada de horas de llegada reales,
 * retrasos ni bitácora (eso es del equipo). Una práctica vencida sale como sin práctica.
 */
export function estadoPublico(p: Pick<PracticaLeida, "estado" | "modalidad" | "abiertaEn" | "llegadaEstimada"> | null, ahora: Date) {
  if (!p || p.estado === "cerrada" || vencida(p, ahora)) return { estado: "sin_practica" as const, modalidad: null, llegadaEstimada: null };
  return { estado: p.estado, modalidad: p.modalidad, llegadaEstimada: p.estado === "en_camino" ? (p.llegadaEstimada ?? null) : null };
}
