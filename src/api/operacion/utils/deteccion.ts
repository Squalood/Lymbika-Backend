/**
 * Detección proactiva (encargo LOS, puntos 3, 15 y 16). Corre cada 2 h y
 * convierte condiciones en tareas que aparecen en el siguiente brief:
 *
 * - caso activo sin siguiente paso, sin responsable o 48 h sin movimiento;
 * - cirugía en 7 días con pendientes (estudios sin resultado, fecha sin confirmar);
 * - seguimiento postoperatorio a los días 1, 7 y 30;
 * - estudio requerido sin resultado 3 días antes de la cirugía (riesgo).
 *
 * Idempotente: la opKey lleva la condición y el caso (y el día o la marca
 * cuando la condición puede repetirse). Mientras haya una tarea abierta con la
 * misma condición no se crea otra.
 */

import { sumarDias } from "../../case/utils/fechas";
import { cirugiasConPendientes, cirugiasEnRiesgo } from "./rutinas";
import type { Snapshot } from "./snapshot";
import { type Contexto, crearTareaServidor, hayTareaAbierta, type NuevaTarea } from "./tareas";

export type Hallazgo = NuevaTarea & { prefijo: string };

const POSTOP = [1, 7, 30];

/** Funciones puras: qué tareas habría que crear con esta foto. */
export function hallazgos(s: Snapshot, hoy: string, ahora: Date): Hallazgo[] {
  const res: Hallazgo[] = [];
  const hace48 = new Date(ahora.getTime() - 48 * 3600_000).toISOString();

  for (const c of s.casos.filter((c) => c.abierto)) {
    if (!c.nextAction) {
      const prefijo = `det:sin_paso:${c.documentId}`;
      res.push({ prefijo, opKey: `${prefijo}:${hoy}`, casoDocumentId: c.documentId, titulo: `Definir siguiente paso de ${c.folio}`, tipo: "seguimiento", origen: "deteccion", vencimiento: hoy, preferidoId: c.ownerId, minutos: 10 });
    }
    if (!c.ownerId) {
      const prefijo = `det:sin_resp:${c.documentId}`;
      res.push({ prefijo, opKey: `${prefijo}:${hoy}`, casoDocumentId: c.documentId, titulo: `Asignar responsable a ${c.folio}`, tipo: "control", origen: "deteccion", vencimiento: hoy, minutos: 5 });
    }
    const ultimo = [c.ultimaActividad, c.updatedAt].filter(Boolean).sort().pop()!;
    if (ultimo < hace48) {
      const prefijo = `det:quieto:${c.documentId}`;
      res.push({ prefijo, opKey: `${prefijo}:${hoy}`, casoDocumentId: c.documentId, titulo: `Retomar ${c.folio}: 48 h sin movimiento`, tipo: "seguimiento", origen: "deteccion", vencimiento: hoy, preferidoId: c.ownerId, minutos: 15 });
    }
  }

  for (const r of cirugiasConPendientes(s, hoy)) {
    const dia = r.caso.surgeryDate!.slice(0, 10);
    const prefijo = `pac:preop:${r.caso.documentId}:${dia}`;
    const estudios = r.pendientes.some((p) => p.startsWith("estudios"));
    res.push({
      prefijo,
      opKey: prefijo,
      casoDocumentId: r.caso.documentId,
      titulo: `Cirugía ${r.caso.folio} (${dia}): cerrar pendientes — ${r.pendientes.filter((p) => !p.startsWith("pago")).join("; ")}`,
      tipo: estudios ? "logistica_quirurgica" : "seguimiento",
      origen: "seguimiento_paciente",
      vencimiento: sumarDias(dia, -3) < hoy ? hoy : sumarDias(dia, -3),
      prioridad: "alta",
      preferidoId: estudios ? null : r.caso.ownerId,
      minutos: 20,
    });
  }

  for (const r of cirugiasEnRiesgo(s, hoy)) {
    const prefijo = `est:riesgo:${r.caso.documentId}:${r.caso.surgeryDate!.slice(0, 10)}`;
    res.push({ prefijo, opKey: prefijo, casoDocumentId: r.caso.documentId, titulo: `Cirugía en riesgo ${r.caso.folio}: ${r.motivo}`, tipo: "estudio", origen: "estudio", vencimiento: hoy, prioridad: "urgente", minutos: 20 });
  }

  for (const c of s.casos.filter((c) => c.surgeryDate && c.estado !== "closed_lost" && c.surgeryDate <= ahora.toISOString())) {
    const dia = c.surgeryDate!.slice(0, 10);
    for (const n of POSTOP) {
      const objetivo = sumarDias(dia, n);
      // Se crea el día que toca (o hasta 2 días después si el servidor estuvo caído).
      if (objetivo > hoy || objetivo < sumarDias(hoy, -2)) continue;
      const prefijo = `pac:postop${n}:${c.documentId}`;
      res.push({ prefijo, opKey: prefijo, casoDocumentId: c.documentId, titulo: `Seguimiento postoperatorio día ${n} de ${c.folio}`, tipo: "seguimiento", origen: "seguimiento_paciente", vencimiento: objetivo, prioridad: n === 1 ? "alta" : "normal", preferidoId: c.ownerId, minutos: 15 });
    }
  }
  return res;
}

export async function ejecutarDeteccion(strapi: any, s: Snapshot, ctx: Contexto, ahora: Date) {
  const lista = hallazgos(s, ctx.hoy, ahora);
  let creadas = 0;
  let sobrecargas = 0;
  for (const h of lista) {
    try {
      if (await hayTareaAbierta(strapi, h.prefijo)) continue;
      const { prefijo, ...tarea } = h;
      const r = await crearTareaServidor(strapi, tarea, ctx);
      if (r.creada) creadas++;
      if (r.sobrecarga) sobrecargas++;
    } catch (error: any) {
      strapi.log.error(`[operacion] detección ${h.prefijo}: ${error.message}`);
    }
  }
  return { revisados: lista.length, creadas, sobrecargas };
}
