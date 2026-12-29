/**
 * Cirugía cuya fecha ya pasó y nadie registró que se hizo (28-dic-2026, Dr. Parra). No se muestra
 * como atrasada: se pregunta «¿Ya se realizó?» con cuatro respuestas.
 *  - «Sí, ese día» / «Sí, otra fecha» → `cirugiaRealizadaEn`; el caso pasa a seguimiento (lo hace
 *    el lifecycle del caso, `etapaPorCirugiaRealizada`).
 *  - «Se reprogramó» / «Se canceló» → tarea para Lymbika; el caso no se toca hasta que el equipo
 *    ponga la fecha nueva o lo cierre.
 * Cada respuesta queda en la bitácora del caso (`actividad` tipo sistema: qué, quién, cuándo y desde dónde).
 * Reglas puras, sin base de datos.
 */

import { ANTES_DE_OPERAR } from "../../case/utils/etapa-cirugia";

export type RespuestaRealizada = "si_ese_dia" | "si_otra_fecha" | "reprogramada" | "cancelada";
export const RESPUESTAS_REALIZADA: RespuestaRealizada[] = ["si_ese_dia", "si_otra_fecha", "reprogramada", "cancelada"];
export const TEXTO_RESPUESTA: Record<RespuestaRealizada, string> = {
  si_ese_dia: "Sí, ese día",
  si_otra_fecha: "Sí, otra fecha",
  reprogramada: "Se reprogramó",
  cancelada: "Se canceló",
};

export type Registro = {
  respuesta: RespuestaRealizada;
  /** La fecha de cirugía por la que se preguntó (YYYY-MM-DD). */
  fechaCirugia: string;
  realizadaEn?: string | null;
  nuevaFecha?: string | null;
  por: number;
  nombre: string;
  origen: "medico" | "operacion";
  en: string;
};

export type CasoPasado = { surgeryDate?: string | null; cirugiaRealizadaEn?: string | null; estado?: string | null; registro?: Registro[] | null };

export const diaDe = (f: string | null | undefined) => (f ? String(f).slice(0, 10) : null);

/**
 * ¿Hay que preguntar «¿Ya se realizó?»? La fecha pasó (antes de hoy), no hay `cirugiaRealizadaEn`,
 * el caso sigue antes de operar y nadie dijo ya que esa fecha se reprogramó o se canceló.
 */
export function preguntarRealizada(c: CasoPasado, hoy: string): boolean {
  const f = diaDe(c.surgeryDate);
  if (!f || c.cirugiaRealizadaEn || f >= hoy) return false;
  if (!c.estado || !ANTES_DE_OPERAR.includes(c.estado)) return false;
  const reg = Array.isArray(c.registro) ? c.registro : [];
  return !reg.some((r) => r.fechaCirugia === f && (r.respuesta === "reprogramada" || r.respuesta === "cancelada"));
}

/** Valida la respuesta. «Sí, otra fecha» pide una fecha que no sea futura; reprogramar puede traer la nueva. */
export function leerRespuestaRealizada(b: any, c: CasoPasado, hoy: string): { respuesta: RespuestaRealizada; realizadaEn: string | null; nuevaFecha: string | null } | { error: string } {
  const respuesta = b?.respuesta;
  if (!RESPUESTAS_REALIZADA.includes(respuesta)) return { error: "respuesta: si_ese_dia, si_otra_fecha, reprogramada o cancelada." };
  const fechaValida = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
  const f = diaDe(c.surgeryDate);
  if (respuesta === "si_ese_dia") {
    if (!f || f > hoy) return { error: "La cirugía no tiene una fecha pasada." };
    return { respuesta, realizadaEn: f, nuevaFecha: null };
  }
  if (respuesta === "si_otra_fecha") {
    if (!fechaValida(b.fecha)) return { error: "Indica el día en que se operó." };
    if (b.fecha > hoy) return { error: "La fecha en que se operó no puede ser futura." };
    return { respuesta, realizadaEn: b.fecha, nuevaFecha: null };
  }
  if (respuesta === "reprogramada" && b?.fecha != null && b.fecha !== "") {
    if (!fechaValida(b.fecha)) return { error: "Fecha nueva no válida." };
    if (b.fecha < hoy) return { error: "La fecha nueva no puede ser antes de hoy." };
    return { respuesta, realizadaEn: null, nuevaFecha: b.fecha };
  }
  return { respuesta, realizadaEn: null, nuevaFecha: null };
}

export type TareaAbierta = { documentId: string; titulo: string | null; tipoTrabajo: string | null; estado: string; estudio?: { documentId: string; estado?: string | null } | null };

/** Cobro: nunca se propone cerrar. */
const COBRO_TIPOS = ["pagos", "facturacion", "depositos", "conciliacion", "honorarios", "cotizacion"];
const COBRO = /\b(?:cobr\w*|pag[oa]\w*|factur\w*|anticipo|saldo|deposit\w*|honorario\w*|cotizaci\w*)\b/;
/** Estudios y seguimiento: tampoco (un resultado pendiente o el control después de operar siguen). */
const ESTUDIO_TIPOS = ["estudio", "revision_estudio"];
const SEGUIMIENTO = /\b(?:seguimiento|posoperatori\w*|postoperatori\w*|post ?quirurgic\w*|posquirurgic\w*|revision|control|retiro de puntos|curacion|resultado\w*|patologia|biopsia)\b/;
/** Lo que solo servía antes de operar. */
const PREOPERATORIO = /\b(?:preoperatori\w*|prequirurgic\w*|antes de (?:la )?cirugia|preanestesic\w*|valoracion (?:pre|anest)\w*|autorizacion|programar (?:la )?cirugia|confirmar (?:la )?cirugia|quirofano|consentimiento|ayuno|internamiento|ingreso hospitalario|conseguir|indicaciones medicas)\b/;

const sin = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Tareas abiertas del caso que solo servían antes de operar: logística quirúrgica o un título de
 * preparación. Nunca cobro, estudios (pendientes de resultado o por revisar) ni seguimiento.
 */
export function tareasPreoperatorias(tareas: TareaAbierta[]): TareaAbierta[] {
  return tareas.filter((t) => {
    if (!["pendiente", "en_curso", "bloqueada"].includes(t.estado)) return false;
    const titulo = sin(String(t.titulo ?? ""));
    const tipo = t.tipoTrabajo ?? "";
    if (COBRO_TIPOS.includes(tipo) || COBRO.test(titulo)) return false;
    if (ESTUDIO_TIPOS.includes(tipo) || t.estudio?.documentId) return false;
    if (tipo === "seguimiento" || SEGUIMIENTO.test(titulo)) return false;
    return tipo === "logistica_quirurgica" || PREOPERATORIO.test(titulo);
  });
}
