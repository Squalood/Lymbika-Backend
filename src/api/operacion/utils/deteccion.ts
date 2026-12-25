/**
 * Detección proactiva. Corre cada 2 h. La fuente de verdad es el trabajo abierto
 * (Mi trabajo), no los campos viejos de la tabla de operaciones (siguiente paso,
 * responsable del siguiente paso): esos ya no se capturan.
 *
 * - Caso activo que nadie está trabajando (sin ninguna tarea abierta) y con
 *   movimiento reciente: una sola tarea a coordinación médica para que lo delegue.
 *   Los casos quietos de antes no generan tareas (van al brief de coordinación).
 * - Cirugía en 7 días con pendientes: al área que le toca (no a una persona fija).
 * - Seguimiento postoperatorio días 1, 7 y 30: a coordinación médica.
 * - Estudio requerido sin resultado 3 días antes de la cirugía (riesgo).
 * - Cotización presentada sin decisión: seguimiento a los 2 y 5 días hábiles (antes si
 *   la vigencia vence primero) y aviso cuando venció (`seguimientosDeCotizacion`).
 *
 * Lymbika IA resuelve sola lo que ya no aplica: cierra las tareas de detección
 * abiertas cuya condición desapareció (p. ej. alguien ya tomó el caso) y las de
 * reglas viejas («Definir siguiente paso», «Asignar responsable», «Retomar 48 h»).
 *
 * Idempotente: la opKey lleva la condición y el caso. Mientras haya una tarea
 * abierta con la misma condición no se crea otra.
 */
import { diaLocal, sumarDias } from "../../case/utils/fechas";
import { coordinacionMedica } from "./equipo";
import { abierta } from "./jornada";
import { cirugiasConPendientes, cirugiasEnRiesgo } from "./rutinas";
import type { Snapshot } from "./snapshot";
import { type Contexto, crearTareaServidor, hayTareaAbierta, type NuevaTarea } from "./tareas";

export type Hallazgo = NuevaTarea & { prefijo: string };

const POSTOP = [1, 7, 30];

/** Funciones puras: qué tareas habría que crear con esta foto. */
/** Casos con trabajo abierto: alguien ya lo está llevando. */
export function casosConTrabajo(s: Snapshot): Set<string> {
  return new Set(s.tareas.filter((t) => t.casoDocumentId && abierta(t)).map((t) => t.casoDocumentId!));
}

/** Caso activo que nadie trabaja: sin ninguna tarea abierta. `reciente` = movimiento en las últimas 48 h. */
export function casosSinTrabajo(s: Snapshot, ahora: Date) {
  const hace48 = new Date(ahora.getTime() - 48 * 3600_000).toISOString();
  const conTrabajo = casosConTrabajo(s);
  return s.casos
    .filter((c) => c.abierto && !conTrabajo.has(c.documentId))
    .map((c) => ({ caso: c, reciente: [c.ultimaActividad, c.updatedAt, c.createdAt].filter(Boolean).sort().pop()! >= hace48 }));
}

/** Funciones puras: qué tareas habría que crear con esta foto. `coordinadorId`: quien delega y da seguimiento. */
export function hallazgos(s: Snapshot, hoy: string, ahora: Date, coordinadorId: number | null = null): Hallazgo[] {
  const res: Hallazgo[] = [];

  for (const { caso: c, reciente } of casosSinTrabajo(s, ahora)) {
    if (!reciente) continue;
    const prefijo = `det:coordinar:${c.documentId}`;
    res.push({ prefijo, opKey: prefijo, casoDocumentId: c.documentId, titulo: "Coordinar el caso: nadie tiene la siguiente acción", tipo: "seguimiento", origen: "deteccion", vencimiento: hoy, responsableFijoId: coordinadorId, minutos: 5 });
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
      // Al área que le toca (logística o seguimiento), no al responsable viejo del caso.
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
      res.push({ prefijo, opKey: prefijo, casoDocumentId: c.documentId, titulo: `Seguimiento postoperatorio día ${n} de ${c.folio}`, tipo: "seguimiento", origen: "seguimiento_paciente", vencimiento: objetivo, prioridad: n === 1 ? "alta" : "normal", responsableFijoId: coordinadorId, minutos: 15 });
    }
  }
  res.push(...seguimientosDeCotizacion(s, hoy));
  return res;
}

// ── Seguimiento de cotizaciones (25-dic-2026) ───────────────────────────────
// Cuenta desde `cotizacionPresentadaEn`; sin esa fecha (cotizaciones de antes) no hay
// seguimiento automático. Solo mientras el caso siga sin decidir: al programarse,
// operarse o cerrarse, las tareas abiertas se cancelan solas (resolverSolas).

/** Etapas en las que el paciente todavía no decide. */
export const SIN_DECIDIR = ["new", "in_coordination", "in_assessment", "in_decision"];

/** Suma días hábiles (lunes a viernes). */
export function sumarHabiles(dia: string, n: number): string {
  let d = dia;
  let faltan = n;
  while (faltan > 0) {
    d = sumarDias(d, 1);
    const semana = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (semana !== 0 && semana !== 6) faltan--;
  }
  return d;
}

/** Días del seguimiento: 2 y 5 hábiles, recorridos si la cotización vence antes. */
export function diasDeSeguimiento(presentada: string, vence: string | null) {
  let primero = sumarHabiles(presentada, 2);
  let segundo: string | null = sumarHabiles(presentada, 5);
  if (vence) {
    // Vence pronto: el primer contacto un día antes de que venza (si todavía da tiempo).
    const antes = sumarDias(vence, -1);
    if (antes < primero && antes > presentada) primero = antes;
    if (segundo >= vence) segundo = vence;
    if (segundo <= primero) segundo = null;
  }
  return { primero, segundo };
}

export function seguimientosDeCotizacion(s: Snapshot, hoy: string): Hallazgo[] {
  const res: Hallazgo[] = [];
  for (const c of s.casos) {
    if (!c.abierto || !c.quotePresented || !c.cotizacionPresentadaEn || !SIN_DECIDIR.includes(c.estado)) continue;
    const presentada = diaLocal(c.cotizacionPresentadaEn);
    const vence = c.quoteValidUntil ?? null;
    const { primero, segundo } = diasDeSeguimiento(presentada, vence);
    const base = { casoDocumentId: c.documentId, tipo: "seguimiento" as const, origen: "deteccion" as const, minutos: 10 };
    if (vence && hoy > vence) {
      const prefijo = `cot:vencida:${c.documentId}`;
      res.push({ ...base, prefijo, opKey: prefijo, titulo: `Cotización de ${c.folio} vencida (${vence}): renovarla o cerrar el caso con su motivo`, vencimiento: hoy, prioridad: "alta" });
    } else if (segundo && hoy >= segundo) {
      const prefijo = `cot:seg2:${c.documentId}`;
      res.push({ ...base, prefijo, opKey: prefijo, titulo: `Segundo seguimiento a la cotización de ${c.folio}: resolver dudas y opciones de pago${vence ? ` (vence ${vence})` : ""}`, vencimiento: segundo, prioridad: "alta" });
    } else if (hoy >= primero) {
      const prefijo = `cot:seg1:${c.documentId}`;
      res.push({ ...base, prefijo, opKey: prefijo, titulo: `Seguimiento a la cotización de ${c.folio}: ¿la revisó el paciente? ¿tiene dudas?${vence ? ` (vence ${vence})` : ""}`, vencimiento: primero, prioridad: "normal" });
    }
  }
  return res;
}

/** Reglas de detección que ya no existen: sus tareas abiertas se cierran solas. */
const PREFIJOS_VIEJOS = ["det:sin_paso:", "det:sin_resp:", "det:quieto:", "captura:sin_siguiente:"];

/**
 * Avisos que el sistema crea para un día o una semana y que después ya no
 * dicen nada (dic-2026, Dr. Parra: «me dice que hay 60 tareas atrasadas, no
 * creo»): «X no mandó su plan» y «sin reporte» de días pasados (cada día se
 * pregunta otra vez), capturas de rutina de hace más de 2 días (ya no se
 * capturan) y faltantes del tablero de semanas anteriores (el tablero de esta
 * semana los vuelve a pedir si siguen). Se cancelan con la razón, no cuentan
 * como trabajo de nadie.
 */
export function avisosVencidosDelSistema(s: Snapshot, hoy: string): Array<{ documentId: string; razon: string }> {
  const lunes = sumarDias(hoy, -((new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7));
  const fecha = (x: string | undefined) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
  const out: Array<{ documentId: string; razon: string }> = [];
  for (const t of s.tareas.filter((t) => abierta(t) && t.opKey)) {
    const k = t.opKey!;
    const p = k.split(":");
    if (k.startsWith("pm:sinplan:") || k.startsWith("pm:sinreporte:")) {
      const dia = fecha(p[3]);
      if (dia && dia < hoy) out.push({ documentId: t.documentId, razon: `Depurado por Lymbika IA: aviso del ${dia}; ese día ya pasó y cada día se vuelve a preguntar.` });
    } else if (k.startsWith("captura:") && !k.startsWith("captura:sin_siguiente:")) {
      const dia = fecha(p[3]);
      if (dia && dia < sumarDias(hoy, -2)) out.push({ documentId: t.documentId, razon: `Depurado por Lymbika IA: captura de rutina del ${dia}; ya no se va a capturar.` });
    } else if (k.startsWith("tablero:falta:")) {
      const semana = fecha(p[2]);
      if (semana && semana < lunes) out.push({ documentId: t.documentId, razon: `Depurado por Lymbika IA: faltante del tablero de la semana del ${semana}; el tablero de esta semana lo vuelve a pedir si sigue faltando.` });
    }
  }
  return out;
}

export async function ejecutarDeteccion(strapi: any, s: Snapshot, ctx: Contexto, ahora: Date) {
  const coordinador = coordinacionMedica(ctx.equipo)[0]?.id ?? null;
  const lista = hallazgos(s, ctx.hoy, ahora, coordinador);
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
  const resueltas = await resolverSolas(strapi, s, ctx.hoy).catch((error: any) => {
    strapi.log.error(`[operacion] detección (resolver solas): ${error.message}`);
    return 0;
  });
  return { revisados: lista.length, creadas, sobrecargas, resueltas };
}

/**
 * Lymbika IA cierra lo que ya no aplica (cancelada, con la razón como motivo):
 * reglas viejas y «Coordinar el caso» cuando alguien ya tiene trabajo abierto en él.
 */
export async function resolverSolas(strapi: any, s: Snapshot, hoy?: string): Promise<number> {
  const abiertoCaso = new Map(s.casos.map((c) => [c.documentId, c.abierto]));
  const etapaCaso = new Map(s.casos.map((c) => [c.documentId, c.estado]));
  // Avisos automáticos de días o semanas que ya pasaron (dic-2026: inflaban «60 atrasadas»).
  const cerrar: Array<{ documentId: string; razon: string }> = hoy ? avisosVencidosDelSistema(s, hoy) : [];
  for (const t of s.tareas.filter((t) => abierta(t) && t.opKey)) {
    if (PREFIJOS_VIEJOS.some((p) => t.opKey!.startsWith(p))) {
      cerrar.push({ documentId: t.documentId, razon: "Resuelto por Lymbika IA: esta revisión ya no aplica; coordinación médica delega y da seguimiento a los casos." });
    } else if (t.opKey!.startsWith("det:coordinar:") && t.casoDocumentId) {
      // Se cierra sola cuando alguien más ya tiene trabajo abierto en el caso, o el caso se cerró.
      const otros = s.tareas.some((x) => x.documentId !== t.documentId && x.casoDocumentId === t.casoDocumentId && abierta(x));
      if (otros || abiertoCaso.get(t.casoDocumentId) === false)
        cerrar.push({ documentId: t.documentId, razon: "Resuelto por Lymbika IA: el caso ya tiene a alguien con la siguiente acción." });
    } else if (t.opKey!.startsWith("cot:") && t.casoDocumentId) {
      // El paciente ya decidió (se programó, se operó o se cerró): el seguimiento ya no aplica.
      const etapa = etapaCaso.get(t.casoDocumentId);
      if (etapa && !SIN_DECIDIR.includes(etapa))
        cerrar.push({ documentId: t.documentId, razon: "Resuelto por Lymbika IA: el paciente ya decidió sobre la cotización (el caso avanzó o se cerró)." });
    }
  }
  // «cancelada», no «hecha»: no cuenta como trabajo de nadie; el motivo queda como explicación.
  for (const c of cerrar) {
    await strapi.documents("api::tarea.tarea").update({ documentId: c.documentId, data: { estado: "cancelada", motivo: c.razon } as any });
  }
  return cerrar.length;
}
