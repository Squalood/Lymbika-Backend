/**
 * Atrasadas, explicadas y con qué hace el asistente (dic-2026, Dr. Parra: «me
 * dice el agente que hay 60 tareas atrasadas, no creo… tiene que ser el que
 * resuelve si los chavos no resuelven»). Un número suelto no sirve: aquí cada
 * vencida queda en uno de tres grupos.
 *
 * - depurables: avisos del sistema de días o semanas pasadas que ya no dicen
 *   nada (deteccion.ts, `avisosVencidosDelSistema`); el asistente los cancela.
 * - automáticas: avisos vigentes del sistema (vigía, farmacias, caducidades,
 *   tablero, detección); se cierran solos cuando deja de aplicar la condición.
 * - de personas: trabajo real, por persona, cada una con lo que el asistente
 *   hace por ella (`accion`), para que no se quede en contar.
 * Sin IA. De un caso solo el folio; las confidenciales sin texto si el lector
 * no las ve.
 */

import { avisosVencidosDelSistema } from "./deteccion";
import type { Miembro } from "./equipo";
import type { Snapshot, TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";
import { diasAtraso } from "./vencidos";

const abierta = (estado: string) => (ESTADOS_ABIERTOS as readonly string[]).includes(estado);
// Avisos del sistema sobre el sistema. Los de pacientes (pac:preop, pac:postop, est:riesgo) son trabajo real de coordinación.
const AUTOMATICAS = ["vig:", "farm:", "caduca:", "tablero:", "det:", "pm:", "captura:"];
const DECISIONES = new Set(["decision_direccion", "decision_clinica", "revision_estudio"]);

export const esAutomatica = (t: Pick<TareaOp, "opKey">) => AUTOMATICAS.some((p) => (t.opKey ?? "").startsWith(p));

export type Atrasada = { documentId: string; titulo: string; dias: number; folio: string | null; tipo: string; bloqueada: boolean; accion: string };
export type GrupoPersona = { persona: string; documentId: string | null; tareas: Atrasada[] };

/** Lo que el asistente hace por una vencida real: preparar, preguntar, asignar o cerrar con la palabra de quien sabe. */
export function accionDelAsistente(t: TareaOp, persona: string | null, lectorId: number): string {
  const quien = persona ?? "alguien";
  if (!t.responsableId) return "Se la asigno a quien tenga menos carga en esa área y le aviso.";
  if (DECISIONES.has(t.tipo)) return t.responsableId === lectorId ? "Te toca decidir: dime qué y la cierro con tu decisión." : `Le pido a ${quien} la decisión con las opciones listas.`;
  if (t.estado === "bloqueada") return `Le pregunto a ${quien} qué falta y quién lo tiene, y lo escalo si es de otra área.`;
  if (t.casoDocumentId && ["seguimiento", "contacto", "cotizacion", "estudio"].includes(t.tipo)) return `Dejo listo el mensaje para el paciente${t.folio ? ` de ${t.folio}` : ""} y se lo paso a ${quien} para que lo mande.`;
  return `Le pregunto a ${quien} si ya quedó; si me dices que sí, la cierro con tu palabra como evidencia.`;
}

export function analizarAtrasadas(s: Snapshot, equipo: Miembro[], hoy: string, lector: Miembro, todas: boolean) {
  const nombre = new Map(equipo.map((m) => [m.id, m]));
  const depurar = new Set(avisosVencidosDelSistema(s, hoy).map((x) => x.documentId));
  const vencidas = s.tareas.filter((t) => abierta(t.estado) && diasAtraso(t, hoy) > 0 && (todas || t.responsableId === lector.id));
  const depurables = vencidas.filter((t) => depurar.has(t.documentId));
  const automaticas = vencidas.filter((t) => !depurar.has(t.documentId) && esAutomatica(t));
  const reales = vencidas.filter((t) => !depurar.has(t.documentId) && !esAutomatica(t));
  const grupos = new Map<string, GrupoPersona>();
  for (const t of reales.sort((a, b) => diasAtraso(b, hoy) - diasAtraso(a, hoy))) {
    const m = t.responsableId ? nombre.get(t.responsableId) ?? null : null;
    const clave = m?.documentId ?? "sin";
    if (!grupos.has(clave)) grupos.set(clave, { persona: m?.nombre ?? (t.responsableId ? "Fuera del equipo" : "Sin responsable"), documentId: m?.documentId ?? null, tareas: [] });
    grupos.get(clave)!.tareas.push({
      documentId: t.documentId,
      titulo: t.confidencial && !lector.veConfidencial ? "Tarea confidencial" : t.titulo.replace(/\s+/g, " ").slice(0, 120),
      dias: diasAtraso(t, hoy),
      folio: t.folio,
      tipo: t.tipo,
      bloqueada: t.estado === "bloqueada",
      accion: accionDelAsistente(t, m?.nombre.split(/\s+/)[0] ?? null, lector.id),
    });
  }
  return {
    fecha: hoy,
    total: vencidas.length,
    depurables: depurables.length,
    automaticas: { total: automaticas.length, porTipo: contar(automaticas.map(tipoAutomatica)) },
    dePersonas: { total: reales.length, porPersona: [...grupos.values()].sort((a, b) => b.tareas.length - a.tareas.length) },
  };
}

function tipoAutomatica(t: TareaOp): string {
  const k = t.opKey ?? "";
  if (k.startsWith("vig:")) return "vigía (atención y procesos)";
  if (k.startsWith("farm:")) return "revisión de farmacias";
  if (k.startsWith("caduca:")) return "caducidades";
  if (k.startsWith("tablero:")) return "faltantes del tablero";
  if (k.startsWith("pm:")) return "plan y reportes del día";
  if (k.startsWith("captura:")) return "capturas de rutina";
  return "detección de casos";
}

function contar(xs: string[]) {
  return Object.fromEntries([...xs.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]));
}
