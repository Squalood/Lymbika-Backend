/**
 * Archivar tareas viejas (limpieza de dirección). No borra: cancela las tareas
 * abiertas creadas antes de una fecha, con un motivo que dice el lote y el
 * estado anterior, para poder deshacerlo (vuelven tal como estaban).
 *
 * Lo clínico (decisión clínica, revisión de estudio) se queda salvo que se pida
 * explícitamente: es de pacientes y lo debe cerrar el médico.
 */

import { diaLocal } from "../../case/utils/fechas";

export const ABIERTAS = ["pendiente", "en_curso", "bloqueada"] as const;
export const CLINICAS = ["decision_clinica", "revision_estudio"] as const;

export type TareaArchivable = {
  documentId: string;
  estado: string;
  tipoTrabajo?: string | null;
  createdAt: string;
  responsable?: string | null;
};

export const fechaValida = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));

/** Las que entran al lote: abiertas, creadas (día local) antes de `antes`, sin lo clínico salvo que se pida. */
export function seleccionar<T extends TareaArchivable>(tareas: T[], antes: string, incluirClinicas = false): T[] {
  return tareas.filter(
    (t) =>
      (ABIERTAS as readonly string[]).includes(t.estado) &&
      diaLocal(t.createdAt) < antes &&
      (incluirClinicas || !(CLINICAS as readonly string[]).includes(String(t.tipoTrabajo ?? ""))),
  );
}

/** Conteo para la vista previa: total, por persona y por tipo. */
export function resumen(tareas: TareaArchivable[]) {
  const contar = (clave: (t: TareaArchivable) => string) => {
    const m = new Map<string, number>();
    for (const t of tareas) m.set(clave(t), (m.get(clave(t)) ?? 0) + 1);
    return [...m.entries()].map(([nombre, n]) => ({ nombre, n })).sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre));
  };
  return {
    total: tareas.length,
    porPersona: contar((t) => t.responsable || "Sin responsable"),
    porTipo: contar((t) => t.tipoTrabajo || "sin tipo"),
  };
}

/** Lote legible y único por minuto: arch-AAAAMMDD-HHMM. */
export const nuevoLote = (ahora = new Date()) => `arch-${ahora.toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}`;

export const motivoArchivo = (lote: string, antes: string, estado: string) =>
  `Archivada en limpieza (${lote}): creada antes del ${antes}. Estado anterior: ${estado}.`;

/** Del motivo de una tarea archivada: su lote y el estado al que vuelve. Null si no es de una limpieza. */
export function leerMotivo(motivo: string | null | undefined): { lote: string; estado: string } | null {
  const m = /^Archivada en limpieza \((arch-\d{8}-\d{4})\):.*Estado anterior: (pendiente|en_curso|bloqueada)\.$/.exec(motivo ?? "");
  return m ? { lote: m[1], estado: m[2] } : null;
}
