/**
 * PM del grupo de WhatsApp del equipo (dic-2026). El asistente va detrás del
 * trabajo, como un project manager, en el grupo donde están todos:
 *
 * - 9:00 (`manana`): los pendientes de cada quien, numerados.
 * - 12:30 y 16:30 (`mediodia`, `tarde`): pregunta por lo que sigue abierto.
 *   Cada quien contesta con el número («1 hecho», «2 no contesta»,
 *   «3 bloqueado porque…», «1 en curso») y la tarea se actualiza.
 * - 18:00 (`cierre`): marcador del día (cerradas por persona, a tiempo y
 *   rachas). Reconocer en público; nunca exhibir.
 * - Quien no reporta en 3 h: tarea privada para supervisión (control), en su
 *   panel. Nunca se dice en el grupo.
 *
 * La lista de cada persona se guarda por día (entrega `grupo`, solo panel)
 * para que los números no cambien durante el día: lo nuevo se agrega al final.
 *
 * Orden de la lista (la «secuencia» del día): pacientes, prospectos, construir
 * empresa y lo demás; dentro de cada bloque, lo más atrasado primero.
 *
 * Corte (TAREAS_DESDE=AAAA-MM-DD): las tareas creadas antes no entran a las
 * listas ni al vigía. Sirve para empezar limpio sin borrar historial.
 *
 * Privacidad (lo lee todo el grupo): de cada paciente, folio y nombre de pila;
 * lo confidencial y lo clínico sin detalle («pendiente confidencial», «pendiente
 * clínico, ver panel»); nada de teléfonos. Las decisiones no se cierran desde
 * el grupo (requieren escribir la decisión en el panel).
 */

import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import type { Miembro } from "./equipo";
import { nombreDePila } from "./grupo";
import { abierta } from "./jornada";
import type { CasoOp, Snapshot, TareaOp } from "./snapshot";
import type { TipoTrabajo } from "./tipos";

export const MOMENTOS = ["manana", "mediodia", "tarde", "cierre"] as const;
export type Momento = (typeof MOMENTOS)[number];

export const ACCIONES = ["hecho", "no_contesta", "bloqueado", "en_curso"] as const;
export type Accion = (typeof ACCIONES)[number];

/** Horas sin reportar antes de avisarle (en privado) a supervisión. */
// 2 h (dic-2026, pedido del Dr. Parra: más ritmo); antes 3 h.
export const HORAS_SIN_REPORTE = 2;
const MAX_POR_PERSONA = 8;

export type ItemLista = { n: number; tarea: string; preguntadoEn: string | null; respondidoEn: string | null; respuesta: Accion | null };
export type Lista = { items: ItemLista[] };

/** Tipos que no se describen en el grupo (lo puede leer cualquiera del equipo). */
const TIPOS_CLINICOS = new Set(["decision_clinica", "revision_estudio"]);
/** Tipos que se cierran escribiendo una decisión en el panel, no con «hecho». */
const TIPOS_DECISION = new Set(["decision_clinica", "decision_direccion", "revision_estudio"]);

export const tituloParaGrupo = (t: TareaOp, nombres: Map<string, string>) => {
  if (t.confidencial) return "pendiente confidencial";
  if (TIPOS_CLINICOS.has(t.tipo)) return "pendiente clínico (ver panel)";
  const pila = t.casoDocumentId ? nombres.get(t.casoDocumentId) : null;
  const titulo = t.folio ? t.titulo.replace(`${t.folio}: `, "").replace(t.folio, "").replace(/\s{2,}/g, " ").trim() : t.titulo;
  const quien = t.folio ? `${t.folio}${pila ? ` ${pila}` : ""}: ` : "";
  return `${quien}${titulo}`.slice(0, 140);
};

/** Corte de tareas viejas (TAREAS_DESDE, AAAA-MM-DD). Null = sin corte. */
export function tareasDesde(valor = process.env.TAREAS_DESDE): string | null {
  const v = (valor ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** ¿La tarea entra (creada desde el corte)? */
export const desdeElCorte = (t: TareaOp, desde: string | null) => !desde || hoyLocal(new Date(t.createdAt)) >= desde;

export const SECCIONES = ["pacientes", "prospectos", "construir", "otros"] as const;
export type Seccion = (typeof SECCIONES)[number];
export const TITULO_SECCION: Record<Seccion, string> = { pacientes: "Pacientes", prospectos: "Prospectos", construir: "Construir empresa", otros: "Otros pendientes" };

const ETAPAS_PROSPECTO = new Set(["new", "in_coordination", "in_assessment", "in_decision"]);
/** Prospecto: caso abierto antes de agendarse, con interés en costo, agenda o indicación (misma regla que el reporte de prospectos). */
const esProspecto = (c: CasoOp | undefined) =>
  Boolean(c && c.abierto && ETAPAS_PROSPECTO.has(c.estado) && (["yes", "unsure"].includes(c.surgeryIndicated ?? "") || ["cost", "schedule"].includes(c.intent ?? "")));
const TIPOS_CONSTRUIR = new Set(["comercial", "administracion_apoyo", "datos", "regulatorio", "comunidades", "contratos"]);

export function seccionDe(t: TareaOp, casos: Map<string, CasoOp>): Seccion {
  if (t.casoDocumentId) return esProspecto(casos.get(t.casoDocumentId)) ? "prospectos" : "pacientes";
  if (t.origen === "planeador" || t.origen === "compromiso" || t.objetivo || t.proyecto || TIPOS_CONSTRUIR.has(t.tipo)) return "construir";
  return "otros";
}

/**
 * Pendientes del día de una persona: abiertos que vencen hoy o antes (o sin
 * fecha), creados desde el corte. En orden: pacientes, prospectos, construir
 * empresa y lo demás; dentro de cada bloque, lo más atrasado primero.
 */
export function pendientesDe(m: Miembro, s: Snapshot, hoy: string, desde: string | null = tareasDesde()): TareaOp[] {
  const casos = new Map(s.casos.map((c) => [c.documentId, c]));
  const orden = (t: TareaOp) => SECCIONES.indexOf(seccionDe(t, casos));
  return s.tareas
    .filter((t) => t.responsableId === m.id && abierta(t) && (!t.vencimiento || t.vencimiento <= hoy) && desdeElCorte(t, desde))
    .sort((a, b) => orden(a) - orden(b) || (a.vencimiento ?? hoy).localeCompare(b.vencimiento ?? hoy) || a.createdAt.localeCompare(b.createdAt));
}

/** La lista del día: conserva los números de la mañana y agrega al final lo nuevo (hasta 8). */
export function actualizarLista(previa: Lista | null, m: Miembro, s: Snapshot, hoy: string): Lista {
  const items = [...(previa?.items ?? [])];
  const ya = new Set(items.map((i) => i.tarea));
  for (const t of pendientesDe(m, s, hoy)) {
    if (items.length >= MAX_POR_PERSONA) break;
    if (ya.has(t.documentId)) continue;
    items.push({ n: items.length + 1, tarea: t.documentId, preguntadoEn: null, respondidoEn: null, respuesta: null });
  }
  return { items };
}

/** Lo que sigue abierto de la lista (lo que se pregunta). */
export function abiertosDe(lista: Lista, s: Snapshot): Array<{ item: ItemLista; t: TareaOp }> {
  const porId = new Map(s.tareas.map((t) => [t.documentId, t]));
  return lista.items.map((item) => ({ item, t: porId.get(item.tarea)! })).filter((x) => x.t && abierta(x.t));
}

export const PIDE_PLAN = "¿Qué 3 cosas sacan hoy? Contesten así: «hoy: llamar a Ana LYM-2026-000102, cotización de Luis, visitar al Dr. Ríos».";
const COMO_CONTESTAR = "Contesten con el número: «1 hecho», «2 no contesta», «3 bloqueado porque…» o «1 en curso».";

/** Texto de la mañana o de una revisión. Null si nadie tiene nada abierto. */
export function textoPm(momento: Exclude<Momento, "cierre">, listas: Array<{ m: Miembro; lista: Lista }>, s: Snapshot, nombres: Map<string, string>): string | null {
  const bloques: string[] = [];
  for (const { m, lista } of listas) {
    const abiertos = abiertosDe(lista, s);
    if (!abiertos.length) continue;
    const pila = nombreDePila(m.nombre) ?? m.nombre;
    const encabezado = momento === "manana" ? `*${pila}*` : `*${pila}*, ¿cómo van?`;
    // Por bloque (pacientes, prospectos, construir…), con título solo si hay más de uno.
    const casos = new Map(s.casos.map((c) => [c.documentId, c]));
    const porSeccion = SECCIONES.map((sec) => [sec, abiertos.filter(({ t }) => seccionDe(t, casos) === sec)] as const).filter(([, l]) => l.length);
    const lineas = porSeccion.flatMap(([sec, l]) => [
      ...(porSeccion.length > 1 ? [`_${TITULO_SECCION[sec]}_`] : []),
      ...l.map(({ item, t }) => `${item.n}) ${tituloParaGrupo(t, nombres)}${t.estado === "bloqueada" ? " (bloqueada)" : ""}`),
    ]);
    bloques.push([encabezado, ...lineas].join("\n"));
  }
  if (momento === "manana") {
    // Cada mañana se pide el plan aunque nadie tenga pendientes: el plan de cada quien llena su lista.
    const sinLista = listas.filter(({ lista }) => !abiertosDe(lista, s).length).map(({ m }) => nombreDePila(m.nombre) ?? m.nombre);
    if (!listas.length) return null;
    const partes = [bloques.length ? "Buenos días, equipo. Esto toca hoy:" : "Buenos días, equipo."];
    if (bloques.length) partes.push("", bloques.join("\n\n"));
    partes.push("", PIDE_PLAN);
    if (sinLista.length) partes.push(`Sin lista todavía: ${sinLista.join(", ")}.`);
    if (bloques.length) partes.push("", COMO_CONTESTAR);
    return partes.join("\n");
  }
  if (!bloques.length) return null;
  const saludo = momento === "mediodia" ? "Revisión de mediodía:" : "Revisión de la tarde, antes del cierre:";
  return [saludo, "", bloques.join("\n\n"), "", COMO_CONTESTAR].join("\n");
}

/** Un renglón del mensaje directo: lo de la lista con lo que lo hace concreto. */
export type RenglonDirecto = { n: number; titulo: string; rutina: boolean; atraso: number; venceHoy: boolean; desde: string | null; motivo: string | null; bloqueada: boolean };

const MAX_DIRECTO = 3;
const fechaCorta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const corto = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);

/**
 * Mensaje directo de la mañana para una persona (sin grupo). Concreto (dic-2026,
 * Dr. Parra: «muy inespecífico, igual que la vez pasada»): primero lo puntual,
 * cada cosa con su atraso o si vence hoy, desde cuándo sigue abierta y para qué;
 * la rutina diaria (capturas) va junta al final en una línea. Lo manda dirección
 * o supervisión desde su WhatsApp.
 */
export function textoMensajeDirecto(pila: string, renglones: RenglonDirecto[], hoy: string): string {
  // Fluido y corto (21-dic-2026, Dr. Parra: «lo da todo pegado en WhatsApp, algo más fluido y menos cantidad»):
  // máximo 3 cosas, lo atrasado primero, una por párrafo; el resto queda en su lista y se le pasa al cerrar estas.
  if (!renglones.length) return `Buenos días ${pila} 👋\n\nHoy no tienes pendientes en el sistema. ¿Qué 3 cosas sacas hoy?\n\nContéstame así: «hoy: …»`;
  const puntuales = renglones
    .filter((r) => !r.rutina)
    .sort((a, b) => b.atraso - a.atraso || Number(b.venceHoy) - Number(a.venceHoy) || a.n - b.n);
  const rutina = renglones.filter((r) => r.rutina);
  const visibles = puntuales.slice(0, MAX_DIRECTO);
  const resto = puntuales.length - visibles.length;
  const atrasados = visibles.some((r) => r.atraso > 0);
  const cuando = (r: RenglonDirecto) =>
    r.bloqueada ? "está detenido: dime qué falta" : r.atraso > 0 ? `lleva ${r.atraso} día${r.atraso === 1 ? "" : "s"} atrasado` : r.venceHoy ? "vence hoy" : r.desde && r.desde < hoy ? `abierto desde el ${fechaCorta(r.desde)}` : "para hoy";
  const partes = [`Buenos días ${pila} 👋`, visibles.length ? (visibles.length === 1 ? "Hoy te toca esto:" : "Hoy te tocan estas:") : "Hoy solo tienes tu rutina."];
  for (const r of visibles) partes.push(`*${r.n}.* ${corto(r.titulo, 90)}\n_${cuando(r)}_`);
  if (resto > 0) partes.push(`Tienes ${resto} más en tu lista; te las paso cuando cierres estas.`);
  if (atrasados) partes.push("Lo atrasado tiene que quedar hoy, sin falta.");
  if (rutina.length && !visibles.length) partes.push(rutina.map((r) => `*${r.n}.* ${corto(r.titulo, 60)}`).join("\n"));
  else if (rutina.length) partes.push("Y no se te pase tu captura del día.");
  partes.push(`Contéstame «${visibles[0]?.n ?? rutina[0]?.n ?? 1} listo» o dime qué te falta.`);
  return partes.join("\n\n");
}

/** Personas con pendientes preguntados hace 3 h o más que no han reportado nada desde entonces. */
export function sinReporte(listas: Array<{ m: Miembro; lista: Lista }>, s: Snapshot, ahora: Date, horas = HORAS_SIN_REPORTE) {
  const limite = ahora.getTime() - horas * 3_600_000;
  return listas
    .map(({ m, lista }) => {
      const pendientes = abiertosDe(lista, s).filter(
        ({ item }) => item.preguntadoEn && new Date(item.preguntadoEn).getTime() <= limite && (!item.respondidoEn || item.respondidoEn < item.preguntadoEn),
      );
      const desde = pendientes.map((p) => p.item.preguntadoEn!).sort()[0] ?? null;
      return { m, total: pendientes.length, desde };
    })
    .filter((x) => x.total > 0);
}

// ── Marcador del cierre ────────────────────────────────────────────────────

const diaDe = (iso: string) => hoyLocal(new Date(iso));

/** ¿Cerró todo lo que vencía ese día, a tiempo? (null = no tenía nada ese día). */
function cerroElDia(m: Miembro, s: Snapshot, dia: string): boolean | null {
  const delDia = s.tareas.filter((t) => t.responsableId === m.id && t.vencimiento === dia && t.estado !== "cancelada");
  if (!delDia.length) return null;
  return delDia.every((t) => t.estado === "hecha" && t.completadaEn && diaDe(t.completadaEn) <= dia);
}

/** Días hábiles seguidos (hasta hoy) cerrando todo lo de su día. Los días sin nada no cortan la racha. */
export function racha(m: Miembro, s: Snapshot, hoy: string, habiles: number[], maxDias = 20): number {
  let n = 0;
  let d = hoy;
  for (let i = 0; i < maxDias * 2 && n < maxDias; i++, d = sumarDias(d, -1)) {
    if (!habiles.includes(new Date(`${d}T12:00:00Z`).getUTCDay())) continue;
    const r = cerroElDia(m, s, d);
    if (r === false) break;
    if (r === true) n++;
  }
  return n;
}

export function marcador(s: Snapshot, equipo: Miembro[], hoy: string, habiles: number[]) {
  const personas = equipo
    .map((m) => {
      const hechas = s.tareas.filter((t) => t.responsableId === m.id && t.estado === "hecha" && t.completadaEn && diaDe(t.completadaEn) === hoy);
      const aTiempo = hechas.filter((t) => !t.vencimiento || t.vencimiento >= hoy).length;
      const quedan = pendientesDe(m, s, hoy).length;
      return { m, hechas: hechas.length, aTiempo, quedan, racha: racha(m, s, hoy, habiles) };
    })
    .filter((p) => p.hechas || p.quedan);
  // Quien no cerró nada ni tiene nada en el día: se nombra en el cierre (sin plan = sin trabajo visible).
  const sinNada = equipo.filter((m) => !personas.some((p) => p.m.id === m.id));
  return { personas, sinNada, total: personas.reduce((a, p) => a + p.hechas, 0), aTiempo: personas.reduce((a, p) => a + p.aTiempo, 0), quedan: personas.reduce((a, p) => a + p.quedan, 0) };
}

export function textoCierre(r: ReturnType<typeof marcador>): string | null {
  if (!r.personas.length && !r.sinNada?.length) return null;
  const lineas = [`Cierre del día: el equipo cerró *${r.total}* pendiente${r.total === 1 ? "" : "s"}${r.total ? ` (${r.aTiempo} a tiempo)` : ""}.`, ""];
  for (const p of [...r.personas].sort((a, b) => b.hechas - a.hechas)) {
    lineas.push(`• ${nombreDePila(p.m.nombre) ?? p.m.nombre}: ${p.hechas} cerrada${p.hechas === 1 ? "" : "s"}${p.quedan ? `, ${p.quedan} pasa${p.quedan === 1 ? "" : "n"} a mañana` : ""}`);
  }
  const rachas = r.personas.filter((p) => p.racha >= 2).sort((a, b) => b.racha - a.racha);
  if (rachas.length) lineas.push("", `🔥 ${rachas.map((p) => `${nombreDePila(p.m.nombre)} lleva ${p.racha} días cerrando todo lo de su día`).join("; ")}.`);
  if (r.sinNada?.length) lineas.push("", `Sin plan ni cierres hoy: ${r.sinNada.map((m) => nombreDePila(m.nombre) ?? m.nombre).join(", ")}. Mañana a las 9:00 manden su «hoy: …».`);
  const top = [...r.personas].sort((a, b) => b.hechas - a.hechas)[0];
  if (top?.hechas >= 3) lineas.push("", `Gracias, ${nombreDePila(top.m.nombre)}: hoy fuiste quien más cerró. 👏`);
  return lineas.join("\n");
}

// ── Respuestas ─────────────────────────────────────────────────────────────

export type Cambio = { tarea: string; datos: Record<string, unknown>; bitacora: string | null };
export type Resultado = { n: number; ok: boolean; motivo?: string; cambio?: Cambio };

/**
 * Qué hacer con «N acción» sobre una tarea de la lista. Función pura: el
 * controlador escribe. Solo el responsable mueve su tarea.
 */
export function resolverRespuesta(n: number, accion: Accion, nota: string, lista: Lista, s: Snapshot, m: Miembro, ahora: Date): Resultado {
  const item = lista.items.find((i) => i.n === n);
  if (!item) return { n, ok: false, motivo: `no tienes un ${n} en tu lista de hoy` };
  const t = s.tareas.find((x) => x.documentId === item.tarea);
  if (!t) return { n, ok: false, motivo: `no encontré el ${n}` };
  if (t.responsableId !== m.id) return { n, ok: false, motivo: `el ${n} ya no es tuyo` };
  if (!abierta(t)) return { n, ok: false, motivo: `el ${n} ya estaba cerrado` };
  const ya = ahora.toISOString();
  const hoy = hoyLocal(ahora);
  const conNota = (base: string) => (nota ? `${base}: ${nota}` : base).slice(0, 500);
  switch (accion) {
    case "hecho":
      if (TIPOS_DECISION.has(t.tipo)) return { n, ok: false, motivo: `el ${n} pide escribir la decisión: ciérralo en el panel` };
      return { n, ok: true, cambio: { tarea: t.documentId, datos: { estado: "hecha", completadaEn: ya, evidencia: conNota("Reportado en el grupo") }, bitacora: conNota(`Hecho (reportado en el grupo): ${t.titulo}`) } };
    case "en_curso":
      return { n, ok: true, cambio: { tarea: t.documentId, datos: { estado: "en_curso", iniciadaEn: t.iniciadaEn ?? ya, bloqueadaDesde: null }, bitacora: null } };
    case "bloqueado":
      if (!nota) return { n, ok: false, motivo: `dime qué lo detiene: «${n} bloqueado porque…»` };
      return { n, ok: true, cambio: { tarea: t.documentId, datos: { estado: "bloqueada", bloqueadaDesde: t.bloqueadaDesde ?? ya, motivo: nota.slice(0, 300) }, bitacora: `Bloqueado (reportado en el grupo): ${nota}`.slice(0, 500) } };
    case "no_contesta":
      // Se reintenta el siguiente día hábil; queda en la bitácora del caso.
      if (!t.casoDocumentId) return { n, ok: false, motivo: `el ${n} no es de un paciente; usa «${n} bloqueado porque…»` };
      return { n, ok: true, cambio: { tarea: t.documentId, datos: { vencimiento: sumarDias(hoy, 1) }, bitacora: conNota("Intento de contacto sin respuesta (reportado en el grupo)") } };
  }
}

/** Respuesta corta para el grupo. */
export function textoAcuse(pila: string, resultados: Resultado[], quedan: number): string {
  const bien = resultados.filter((r) => r.ok).map((r) => r.n);
  const mal = resultados.filter((r) => !r.ok);
  const partes: string[] = [];
  if (bien.length) partes.push(`${pila}, anotado ${bien.join(", ")} ✅.${quedan ? ` Te quedan ${quedan} para hoy.` : " Terminaste lo de hoy. 👏"}`);
  for (const r of mal) partes.push(`${pila}, ${r.motivo}.`);
  return partes.join("\n");
}

// ── Plan del día («hoy: …» en el grupo) ─────────────────────────────────────

export const MAX_PLAN = 5;
/** «hoy: a, b, c» o «hoy:» con renglones / «1) a 2) b». null si no es un plan. */
export function partirPlan(texto: string): string[] | null {
  const m = /^\s*(?:hoy|plan(?: de hoy)?)\s*[:\-–]\s*([\s\S]+)$/i.exec(texto ?? "");
  if (!m) return null;
  const cuerpo = m[1].trim();
  const porRenglon = /\n|;|(?:^|\s)\d{1,2}[).-]\s/.test(cuerpo);
  const partes = (porRenglon ? cuerpo.split(/\n|;|(?:^|\s)\d{1,2}[).-]\s+/) : cuerpo.split(/,|\sy\s(?=[a-záéíóúñ])/i))
    .map((x) => x.replace(/^[\s•*\-–]+|[\s.]+$/g, "").replace(/\s+/g, " ").trim())
    .filter((x) => x.length >= 3)
    .map((x) => (x[0].toUpperCase() + x.slice(1)).slice(0, 200));
  return partes.length ? [...new Set(partes)].slice(0, MAX_PLAN) : null;
}

export const FOLIO = /LYM-\d{4}-\d{6}/i;

/** Tipo de trabajo de una cosa del plan: con caso, seguimiento; sin caso, por su área. */
export function tipoParaPlan(m: Pick<Miembro, "areas">, conCaso: boolean): TipoTrabajo {
  if (conCaso) return "seguimiento";
  const porArea: Partial<Record<string, TipoTrabajo>> = {
    comercial: "comercial", agenda: "agenda", cotizaciones: "cotizacion", administracion: "administracion_apoyo",
    control: "control", datos: "datos", regulatorio: "regulatorio",
  };
  for (const a of m.areas) if (porArea[a]) return porArea[a]!;
  return "administracion_apoyo";
}

export function textoPlanAnotado(pila: string, anotadas: Array<{ n: number; titulo: string }>, total: number) {
  if (!anotadas.length) return `${pila}, eso ya lo tenías en tu lista de hoy.`;
  return [`${pila}, anotado:`, ...anotadas.map((a) => `${a.n}) ${a.titulo}`), "", `Llevas ${total} para hoy. Cuando termines una: «${anotadas[0].n} hecho».`].join("\n");
}

// ── «Ya envié los PNOs» en el grupo ─────────────────────────────────────────
// El equipo avisa por WhatsApp lo que termina; si no se registra, el sistema
// cree que nada avanza. Aquí se reconoce el aviso y se cruza con lo abierto de
// quien escribe (o sin responsable en sus áreas, p. ej. requisitos de proyecto).

export const AVISO_HECHO = /\b(?:ya\s+(?:envi[eé]|mand[eé]|qued[oó]|qued[aá]ron|est[aá]n?|termin[eé]|sub[ií]|entregu[eé]|hice|pagu[eé]|llam[eé]|cerr[eé]|captur[eé]|registr[eé]|actualic[eé])|list[oa]s?\b|terminad[oa]s?|entregad[oa]s?)/i;

const VACIAS = new Set(["para", "como", "con", "los", "las", "del", "que", "una", "uno", "por", "sus", "este", "esta", "todo", "todos", "ya", "envie", "envié", "mande", "mandé", "quedo", "quedó", "listo", "lista", "hice", "termine", "terminé", "subi", "subí", "entregue", "entregué", "mas", "más", "farma", "hoy"]);

/** Palabras con significado (sin acentos, raíz de 5 letras) para comparar. */
export function raices(texto: string): Set<string> {
  return new Set(
    texto
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9ñ]+/)
      .filter((w) => w.length >= 3 && !VACIAS.has(w))
      .map((w) => w.slice(0, 5)),
  );
}

/** «ya envié PNOs, regulaciones y libro de antibióticos» → ["PNOs", "regulaciones", "libro de antibióticos"]. */
export function partesDelAviso(texto: string): string[] {
  const sinVerbo = texto.replace(AVISO_HECHO, " ").replace(/^\s*(?:y|ya|tambi[eé]n)\s+/i, "");
  return sinVerbo.split(/,|;|\n|\sy\s|\stambi[eé]n\s/i).map((x) => x.trim()).filter((x) => raices(x).size > 0);
}

/** La tarea abierta que mejor coincide con una parte del aviso (null si ninguna o empate). */
export function tareaDelAviso<T extends { documentId: string; titulo: string }>(parte: string, tareas: T[]): { tarea: T; puntos: number } | null {
  const r = raices(parte);
  const puntuadas = tareas
    .map((t) => {
      const rt = raices(t.titulo);
      return { tarea: t, puntos: [...r].filter((w) => rt.has(w)).length };
    })
    .filter((x) => x.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos);
  if (!puntuadas.length) return null;
  // Con 2+ palabras en el aviso pide 2 coincidencias («ya está el paciente» no cierra cualquier cosa con «paciente»).
  if (r.size >= 2 && puntuadas[0].puntos < 2) return null;
  if (puntuadas[1] && puntuadas[1].puntos === puntuadas[0].puntos) return null;
  return puntuadas[0];
}

export function textoAvisoHecho(pila: string, cerradas: string[], dudas: string[]) {
  const out: string[] = [];
  if (cerradas.length) out.push(`${pila}, lo marqué como hecho: ${cerradas.map((t) => `«${t}»`).join(", ")}. Si no era eso, avísame.`);
  if (dudas.length) out.push(`${cerradas.length ? "No encontré" : `${pila}, no encontré`} a qué pendiente corresponde: ${dudas.map((t) => `«${t}»`).join(", ")}. Si es de tu lista, contesta «N hecho».`);
  return out.join("\n");
}
