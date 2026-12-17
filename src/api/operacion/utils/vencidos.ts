/**
 * Presión sobre los vencidos (pedido del Dr. Parra, dic-2026). Para todo el
 * equipo, con los días de atraso siempre a la vista:
 *
 * - 1 día o más  → recordatorio a la persona (una vez por tarea).
 * - 3 días o más → aviso en el resumen del equipo (supervisión "Así va el
 *   equipo" y, cuando exista, el resumen del grupo de WhatsApp). Se calcula
 *   cada vez de los datos: no guarda estado.
 * - 7 días o más → a dirección (en su brief, cada día hasta que se resuelva) y
 *   se le pide a la persona una fecha de compromiso (una vez; otra vez si esa
 *   fecha también se pasa).
 *
 * Días de atraso = días naturales desde el vencimiento original (hora de
 * Ciudad Juárez). La fecha de compromiso no los borra: solo detiene la
 * presión mientras no se pase. Reprogramar el vencimiento (PUT /tareas/:id)
 * sí reinicia el ciclo, porque es una fecha nueva acordada con quien la asignó.
 *
 * Qué ya se le avisó a la persona vive en `tarea.avisoVencido`, para que un
 * reinicio o un tick repetido no mande lo mismo dos veces. Todo sale solo
 * dentro del horario de cada quien (reloj.ts). Funciones puras: se prueban sin Strapi.
 */

import { enCorreo, tareaEnCorreo } from "./modo-correo";
import type { Miembro } from "./equipo";
import type { Item, Reporte } from "./rutinas";
import type { Snapshot, TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";

export const DIAS_RECORDATORIO = 1;
export const DIAS_EQUIPO = 3;
export const DIAS_DIRECCION = 7;

export type AvisoVencido = "recordatorio" | "compromiso" | "compromiso_vencido";

const abierta = (t: Pick<TareaOp, "estado">) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);

/** Días naturales entre dos fechas YYYY-MM-DD (b − a). */
export function diasEntre(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** Días de atraso de una tarea abierta; 0 si no está vencida o no tiene fecha. */
export function diasAtraso(t: Pick<TareaOp, "estado" | "vencimiento">, hoy: string) {
  if (!abierta(t) || !t.vencimiento || t.vencimiento >= hoy) return 0;
  return diasEntre(t.vencimiento, hoy);
}

export const textoDias = (d: number) => `${d} día${d === 1 ? "" : "s"} de atraso`;

/** La fecha de compromiso que puso la persona ya pasó. */
export const compromisoVencido = (t: Pick<TareaOp, "fechaCompromiso">, hoy: string) => Boolean(t.fechaCompromiso && t.fechaCompromiso < hoy);

/** ¿Hay que pedirle (o volver a pedirle) una fecha de compromiso? 7+ días sin compromiso vigente. */
export function pideCompromiso(t: Pick<TareaOp, "estado" | "vencimiento" | "fechaCompromiso"> & { tipo?: string | null }, hoy: string) {
  // Una decisión no se aplaza con fecha: se decide (pideDecision). Pedirle fecha a quien decide no destraba a quien espera.
  if (esDecision(t.tipo)) return false;
  return diasAtraso(t, hoy) >= DIAS_DIRECCION && (!t.fechaCompromiso || compromisoVencido(t, hoy));
}

const DECISIONES = new Set(["decision_direccion", "decision_clinica", "revision_estudio"]);
export const esDecision = (tipo: string | null | undefined) => DECISIONES.has(String(tipo ?? ""));

/** Decisión con 1+ día de atraso: hay que decidir hoy (con opciones), no poner fecha. */
export const pideDecision = (t: Pick<TareaOp, "estado" | "vencimiento"> & { tipo?: string | null }, hoy: string) => esDecision(t.tipo) && diasAtraso(t, hoy) >= 1;

/** El aviso a la persona que toca hoy y aún no se le ha dado, o null. */
export function avisoPendiente(t: Pick<TareaOp, "estado" | "vencimiento" | "fechaCompromiso" | "avisoVencido">, hoy: string): AvisoVencido | null {
  const d = diasAtraso(t, hoy);
  if (d < DIAS_RECORDATORIO) return null;
  if (t.fechaCompromiso) return compromisoVencido(t, hoy) && t.avisoVencido !== "compromiso_vencido" ? "compromiso_vencido" : null;
  if (d >= DIAS_DIRECCION) return t.avisoVencido === "compromiso" || t.avisoVencido === "compromiso_vencido" ? null : "compromiso";
  return t.avisoVencido ? null : "recordatorio";
}

/** Etiqueta de una tarea para quien la lee; lo confidencial sin detalle si no lo ve. */
function etiqueta(t: TareaOp, ve: boolean) {
  if (t.confidencial && !ve) return "Tarea confidencial";
  if (enCorreo()) return tareaEnCorreo(t);
  return t.folio && !t.titulo.includes(t.folio) ? `${t.folio}: ${t.titulo}` : t.titulo;
}

// ── A la persona ────────────────────────────────────────────────────────────

/**
 * Lo que hoy se le avisa a la persona de sus propias tareas vencidas: el
 * recordatorio del primer día y, a los 7, la petición de fecha de compromiso.
 * `datos.avisos` lista qué se marca en cada tarea al entregarlo.
 */
export function avisoVencidosPersona(m: Miembro, s: Snapshot, hoy: string): Reporte | null {
  const avisos = s.tareas
    .filter((t) => t.responsableId === m.id)
    .map((t) => ({ t, aviso: avisoPendiente(t, hoy), dias: diasAtraso(t, hoy) }))
    .filter((x): x is { t: TareaOp; aviso: AvisoVencido; dias: number } => x.aviso != null)
    .sort((a, b) => b.dias - a.dias);
  if (!avisos.length) return null;
  const items: Item[] = avisos.map(({ t, aviso, dias }) => ({
    texto: `${etiqueta(t, true)} — ${textoDias(dias)}${aviso === "compromiso_vencido" ? ` (tu compromiso era el ${t.fechaCompromiso})` : ""}`,
    folio: t.folio,
    caso: t.casoDocumentId,
    tarea: t.documentId,
    impacto: 50 + Math.min(dias, 40),
    ...(esDecision(t.tipo)
      ? { siguientePaso: "Alguien espera tu decisión: decide hoy en el asistente («¿qué decido hoy?») o en Mi trabajo" }
      : aviso === "recordatorio"
      ? { siguientePaso: "Ciérrala hoy o avisa qué la detiene" }
      : { pregunta: "¿Para qué fecha te comprometes a cerrarla? Ponla en el asistente (Fecha de compromiso)." }),
  }));
  const piden = avisos.filter((a) => a.aviso !== "recordatorio" && !esDecision(a.t.tipo)).length;
  return {
    titulo: `Tienes ${avisos.length} ${avisos.length === 1 ? "tarea vencida" : "tareas vencidas"}`,
    items,
    notas: piden ? [`${piden === 1 ? "Una lleva" : `${piden} llevan`} una semana o más: dirección ya la${piden === 1 ? "" : "s"} ve. Pon tu fecha de compromiso.`] : undefined,
    datos: { avisos: avisos.map((a) => ({ tarea: a.t.documentId, aviso: a.aviso, dias: a.dias })) },
  };
}

// ── Al equipo (3+ días) y a dirección (7+ días) ─────────────────────────────

export type VencidoEquipo = {
  persona: string;
  responsableId: number | null;
  titulo: string;
  folio: string | null;
  tarea: string;
  dias: number;
  fechaCompromiso: string | null;
  compromisoVencido: boolean;
  confidencial: boolean;
};

/** Tareas abiertas con al menos `minDias` de atraso, de más a menos atraso. */
export function vencidosDelEquipo(s: Snapshot, equipo: Miembro[], hoy: string, minDias: number, ve: boolean): VencidoEquipo[] {
  const nombre = (id: number | null) => (id == null ? "Sin responsable" : (equipo.find((m) => m.id === id)?.nombre ?? "Fuera del equipo"));
  return s.tareas
    .map((t) => ({ t, dias: diasAtraso(t, hoy) }))
    .filter(({ dias }) => dias >= minDias)
    .sort((a, b) => b.dias - a.dias)
    .map(({ t, dias }) => ({
      persona: nombre(t.responsableId),
      responsableId: t.responsableId,
      titulo: etiqueta(t, ve),
      folio: t.confidencial && !ve ? null : t.folio,
      tarea: t.documentId,
      dias,
      fechaCompromiso: t.fechaCompromiso ?? null,
      compromisoVencido: compromisoVencido(t, hoy),
      confidencial: t.confidencial,
    }));
}

/** Una línea por persona: "Omar: 2 (máx. 9 días de atraso)". */
export function porPersona(v: VencidoEquipo[]) {
  const m = new Map<string, VencidoEquipo[]>();
  for (const x of v) m.set(x.persona, [...(m.get(x.persona) ?? []), x]);
  return [...m.entries()].map(([persona, ts]) => ({ persona, total: ts.length, maxDias: Math.max(...ts.map((t) => t.dias)), tareas: ts }));
}

/** Aviso de 3+ días para el resumen del equipo (supervisión y grupo). */
export function avisoEquipo(s: Snapshot, equipo: Miembro[], hoy: string, ve: boolean): Item | null {
  const v = vencidosDelEquipo(s, equipo, hoy, DIAS_EQUIPO, ve);
  if (!v.length) return null;
  const lineas = porPersona(v).map((p) => `${p.persona} ${p.total} (hasta ${p.maxDias} días)`);
  return {
    texto: `Vencidos de ${DIAS_EQUIPO} días o más: ${v.length} — ${lineas.join("; ")}`,
    impacto: 88,
    pregunta: "¿Qué falta para cerrarlos y quién ayuda hoy?",
  };
}

/** Para el brief de dirección: 7+ días, uno por tarea, con si ya hay fecha de compromiso. */
export function itemsDireccion(s: Snapshot, equipo: Miembro[], hoy: string, ve: boolean): Item[] {
  return vencidosDelEquipo(s, equipo, hoy, DIAS_DIRECCION, ve)
    .slice(0, 10)
    .map((v) => ({
      texto: `Vencida ${textoDias(v.dias)}: ${v.titulo} (${v.persona})${
        v.fechaCompromiso ? (v.compromisoVencido ? ` — también se pasó su compromiso del ${v.fechaCompromiso}` : ` — compromiso: ${v.fechaCompromiso}`) : " — sin fecha de compromiso"
      }`,
      folio: v.folio,
      tarea: v.tarea,
      impacto: 86 + Math.min(v.dias - DIAS_DIRECCION, 9),
      pregunta: v.fechaCompromiso && !v.compromisoVencido ? undefined : `¿Qué necesita ${v.persona} para cerrarla, o se reasigna?`,
    }));
}
