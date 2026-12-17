/**
 * Estado de cada persona del equipo (dic-2026, pedido del Dr. Parra: «dime de
 * todos los miembros»). Una fila por persona con jornada: si mandó su plan hoy
 * por el grupo, cuántas tiene abiertas y vencidas (y la más atrasada), qué
 * cerró hoy y en 7 días, y cuándo se movió por última vez (tarea, registro o
 * respuesta en el grupo). Sin IA; lo lee dirección o supervisión.
 */

import { diaLocal, sumarDias } from "../../case/utils/fechas";
import type { Miembro } from "./equipo";
import type { Lista } from "./pm-grupo";
import type { Snapshot } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";
import { diasAtraso } from "./vencidos";

export type FilaEquipo = {
  persona: string;
  documentId: string;
  plan: number | null; // cosas en su lista de hoy (null = no tiene lista)
  abiertas: number;
  vencidas: number;
  masAtrasada: { titulo: string; dias: number } | null;
  cerradasHoy: number;
  cerradas7: number;
  ultimaActividad: string | null;
};

const abierta = (estado: string) => (ESTADOS_ABIERTOS as readonly string[]).includes(estado);

export function estadoEquipo(s: Snapshot, equipo: Miembro[], hoy: string, listas: Map<number, Lista | null>): FilaEquipo[] {
  const desde = sumarDias(hoy, -6);
  return equipo
    .filter((m) => m.horasJornada > 0 && m.nivel !== "direccion")
    .map((m) => {
      const suyas = s.tareas.filter((t) => t.responsableId === m.id);
      const abiertas = suyas.filter((t) => abierta(t.estado));
      const vencidas = abiertas.filter((t) => diasAtraso(t, hoy) > 0).sort((a, b) => diasAtraso(b, hoy) - diasAtraso(a, hoy));
      const hechas = suyas.filter((t) => t.estado === "hecha" && t.completadaEn);
      const lista = listas.get(m.id) ?? null;
      const marcas = [
        ...suyas.flatMap((t) => [t.completadaEn, t.iniciadaEn]),
        ...s.actividades.filter((a) => a.autorId === m.id).map((a) => a.fecha),
        ...(lista?.items ?? []).map((i) => i.respondidoEn),
      ].filter(Boolean) as string[];
      return {
        persona: m.nombre,
        documentId: m.documentId,
        plan: lista ? lista.items.length : null,
        abiertas: abiertas.length,
        vencidas: vencidas.length,
        masAtrasada: vencidas[0] ? { titulo: vencidas[0].confidencial ? "Tarea confidencial" : vencidas[0].titulo, dias: diasAtraso(vencidas[0], hoy) } : null,
        cerradasHoy: hechas.filter((t) => diaLocal(t.completadaEn!) === hoy).length,
        cerradas7: hechas.filter((t) => diaLocal(t.completadaEn!) >= desde).length,
        ultimaActividad: marcas.sort().at(-1) ?? null,
      };
    })
    .sort((a, b) => b.vencidas - a.vencidas || a.cerradas7 - b.cerradas7);
}
