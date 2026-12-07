/**
 * "¿Qué decido hoy?" para dirección: quién está esperando algo de ti, ya
 * ordenado. Función pura sobre la foto de la operación (snapshot.ts); sin IA.
 *
 * Se arma desde lo que necesita cada persona del equipo, no desde lo que
 * falta en el sistema. Reparto pedido por el Dr. Parra (2-dic-2026): el día a
 * día del equipo lo necesita de dirección médica; dirección crea el camino,
 * también el digital.
 *
 * Dirección médica (día a día del equipo):
 *   cirugia   — un paciente opera en ≤3 días y le falta un estudio o la
 *               confirmación de la fecha (lo más caro si se cae).
 *   pregunta  — alguien le escaló una decisión. Su respuesta destraba a esa persona.
 *   bloqueo   — alguien lleva más de un día con una tarea bloqueada que
 *               coordinación no ha resuelto.
 *   atraso    — alguien de su dominio acumula trabajo vencido hace 2 días o
 *               más: quitarle algo o decirle qué va primero.
 *   aprobar   — casos abiertos sin nadie trabajándolos (sin tarea abierta): el
 *               asistente los prepara y ella solo aprueba (regla 32).
 * Dirección (el camino):
 *   pregunta  — decisiones que le escalaron (precio, porcentaje, excepción).
 *   proyecto  — encargos y proyectos sin caso vencidos o bloqueados.
 *   digital   — sugerencias nuevas del equipo para el asistente (7 días).
 * Si no hay nadie de dirección médica en el equipo, dirección recibe todo.
 *
 * Atrasos de dirección médica: solo su dominio (cotizaciones, estudios,
 * logística quirúrgica, administración y decisiones clínicas), igual que en la
 * bandeja. Lo confidencial solo para quien lo ve. Regla 12: aquí no entra el
 * nombre del paciente; el controller agrega el nombre corto al responder.
 */

import { diaLocal, sumarDias } from "../../case/utils/fechas";
import { coordinacionMedica, type Miembro } from "./equipo";
import type { CasoOp, EstudioOp, Snapshot, TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";

export type ClaseDecision = "cirugia" | "pregunta" | "bloqueo" | "atraso" | "aprobar" | "proyecto" | "digital";

export type Decision = {
  clase: ClaseDecision;
  /** Quién espera: nombre de la persona del equipo, "paciente", "pacientes" o "el equipo". */
  espera: string;
  /** A quién se le avisa lo que decidas; null si no hay a quién. */
  avisarA: { documentId: string; nombre: string } | null;
  /** Día local desde el que espera (null si no aplica). */
  desde: string | null;
  /** Días esperando (0 = desde hoy). */
  dias: number;
  /** Qué pide o qué pasa, en una línea. */
  que: string;
  /** Hechos del sistema que sostienen las opciones. Nada inventado. */
  datos: string[];
  folio: string | null;
  caso: string | null;
  /** Tarea a cerrar con la decisión (responder_decision); null si no hay. */
  tarea: string | null;
  /** Decisión clínica: el asistente da datos y opciones, no recomienda. */
  clinica: boolean;
  impacto: number;
};

export type Decisiones = {
  total: number;
  porClase: Record<ClaseDecision, number>;
  items: Decision[];
  fuente: string;
};

/** Lo que supervisa dirección médica (mismo criterio que la bandeja). */
const DOMINIO_DIRECCION_MEDICA = new Set([
  "cotizacion", "estudio", "logistica_quirurgica", "facturacion", "pagos", "depositos",
  "conciliacion", "honorarios", "nomina", "contratos", "administracion", "decision_clinica",
]);

/** Trabajo sin caso que es camino de dirección aunque no lo haya pedido ella misma. */
const TIPOS_CAMINO = new Set(["comercial", "regulatorio", "administracion_apoyo", "datos"]);

/** Sugerencia del equipo para el asistente (colección sugerencia). */
export type SugerenciaOp = { autorId: number | null; tipo: string; texto: string; createdAt: string };

const MAX_ITEMS = 10;
const abierta = (t: TareaOp) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);
const esCaptura = (t: TareaOp) => (t.opKey ?? "").startsWith("captura:");
const sinResultado = (e: EstudioOp) => ["solicitado", "agendado", "realizado"].includes(e.estado);
const diaCirugia = (c: CasoOp) => (c.surgeryDate ? diaLocal(c.surgeryDate) : null);

/** Días enteros de `desde` a `hasta` (YYYY-MM-DD); nunca negativo. */
export function diasEntre(desde: string, hasta: string) {
  const ms = Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

/** "Decisión de dirección (o de precio, o clínica) en LYM-…: motivo" → "motivo". */
export function motivoDeTitulo(titulo: string) {
  const m = /^Decisi[oó]n (?:de direcci[oó]n|de precio|cl[ií]nica) en [^:]+:\s*(.+)$/i.exec(titulo);
  return (m ? m[1] : titulo).trim();
}

/** Lo que falta para la cirugía de un caso (estudios requeridos sin resultado, fecha sin confirmar). */
function faltantesCirugia(c: CasoOp, s: Snapshot) {
  const est = s.estudios.filter((e) => e.casoDocumentId === c.documentId && e.requerido && sinResultado(e));
  const falta: string[] = [];
  if (est.length) falta.push(`${est.map((e) => e.tipo).join(", ")} sin resultado`);
  if (!c.surgeryDateConfirmed) falta.push("fecha sin confirmar");
  return falta;
}

/** Datos del caso que ayudan a decidir: cirugía, especialista, hospital, cotización. */
function datosDelCaso(c: CasoOp | undefined, s: Snapshot, hoy: string) {
  if (!c) return [];
  const d: string[] = [];
  const dia = diaCirugia(c);
  if (dia && dia >= hoy) {
    const falta = faltantesCirugia(c, s);
    d.push(`Cirugía ${dia} (en ${diasEntre(hoy, dia)} días)${falta.length ? `: falta ${falta.join("; ")}` : ""}`);
  }
  if (c.especialista) d.push(`Especialista: ${c.especialista}`);
  if (c.hospital) d.push(`Hospital: ${c.hospital}`);
  if (c.quotePresented) d.push("Cotización ya presentada al paciente");
  if (c.blocker) d.push(`Bloqueo del caso: ${c.blocker}`);
  return d;
}

export function quienTeEspera(
  lector: Miembro,
  s: Snapshot,
  equipo: Miembro[],
  hoy: string,
  ahora: Date,
  sugerencias: SugerenciaOp[] = [],
): Decisiones {
  const coordina = coordinacionMedica(equipo).some((m) => m.id === lector.id);
  const medica = lector.nivel === "direccion_medica" || coordina;
  // El día a día va a quien coordina (coordinación médica; si no hay, dirección médica);
  // dirección lo recibe solo si no hay nadie en ninguna de las dos.
  const diaADia = coordina || coordinacionMedica(equipo).length === 0;
  const camino = !medica;
  const porId = new Map(equipo.map((m) => [m.id, m]));
  const casoPorDoc = new Map(s.casos.map((c) => [c.documentId, c]));
  const persona = (id: number | null | undefined) => (id != null ? porId.get(id) ?? null : null);
  const aviso = (m: Miembro | null) => (m && m.id !== lector.id ? { documentId: m.documentId, nombre: m.nombre } : null);
  const visible = (t: TareaOp) => !t.confidencial || lector.veConfidencial;
  const enDominio = (t: TareaOp) => !medica || DOMINIO_DIRECCION_MEDICA.has(t.tipo);
  // Encargo o proyecto sin caso: para dirección se presenta como camino, no como atraso o bloqueo.
  const esCamino = (t: TareaOp) => camino && !t.casoDocumentId && (t.autorId === lector.id || TIPOS_CAMINO.has(t.tipo));
  const items: Decision[] = [];

  // ── 2. Preguntas: lo que te escalaron a ti ───────────────────────────────
  const preguntas = s.tareas.filter(
    (t) =>
      t.responsableId === lector.id &&
      abierta(t) &&
      visible(t) &&
      (t.tipo === "decision_direccion" || t.tipo === "decision_clinica" || t.origen === "escalamiento" || t.origen === "whatsapp"),
  );
  const foliosConPregunta = new Set<string>();
  for (const t of preguntas) {
    const c = t.casoDocumentId ? casoPorDoc.get(t.casoDocumentId) : undefined;
    const autor = persona(t.autorId);
    const desde = diaLocal(t.createdAt);
    const dias = diasEntre(desde, hoy);
    const dia = c ? diaCirugia(c) : null;
    const operaPronto = Boolean(dia && dia >= hoy && dia <= sumarDias(hoy, 7));
    if (c) foliosConPregunta.add(c.documentId);
    items.push({
      clase: "pregunta",
      espera: autor && autor.id !== lector.id ? autor.nombre : "el sistema",
      avisarA: aviso(autor),
      desde,
      dias,
      que: motivoDeTitulo(t.titulo),
      datos: datosDelCaso(c, s, hoy),
      folio: t.folio,
      caso: t.casoDocumentId,
      tarea: t.documentId,
      clinica: t.tipo === "decision_clinica",
      impacto: 85 + Math.min(dias, 5) * 2 + (operaPronto ? 6 : 0) + (t.prioridad === "urgente" ? 5 : 0),
    });
  }

  // ── 1. Cirugías que se pueden caer (≤3 días) ─────────────────────────────
  for (const c of diaADia ? s.casos : []) {
    const dia = diaCirugia(c);
    if (!c.abierto || !dia || dia < hoy || dia > sumarDias(hoy, 3)) continue;
    if (foliosConPregunta.has(c.documentId)) continue; // ya va en la pregunta de ese paciente
    const falta = faltantesCirugia(c, s);
    if (!falta.length) continue;
    const dueno = persona(c.ownerId) ?? persona(c.coordinadorId);
    const enDias = diasEntre(hoy, dia);
    items.push({
      clase: "cirugia",
      espera: "paciente",
      avisarA: aviso(dueno),
      desde: null,
      dias: 0,
      que: `Cirugía ${enDias === 0 ? "hoy" : enDias === 1 ? "mañana" : `en ${enDias} días`} (${dia}): falta ${falta.join("; ")}`,
      datos: [
        ...datosDelCaso(c, s, hoy).filter((d) => !d.startsWith("Cirugía ")),
        dueno ? `Lo lleva: ${dueno.nombre}` : "Nadie lleva el caso",
      ],
      folio: c.folio,
      caso: c.documentId,
      tarea: null,
      clinica: false,
      impacto: 95 + (3 - enDias),
    });
  }

  // ── 3. Bloqueos de más de un día ─────────────────────────────────────────
  // Sin filtro de dominio: quien lleva un día bloqueado necesita a alguien con
  // autoridad, sea del área que sea (coordinación ya tuvo su oportunidad).
  const hace24h = new Date(ahora.getTime() - 24 * 3_600_000).toISOString();
  for (const t of diaADia ? s.tareas : []) {
    if (t.estado !== "bloqueada" || !t.responsableId || t.responsableId === lector.id || !visible(t) || esCamino(t)) continue;
    const desdeIso = t.bloqueadaDesde ?? t.createdAt;
    if (desdeIso > hace24h) continue; // coordinación todavía está a tiempo
    const quien = persona(t.responsableId);
    if (!quien) continue;
    const c = t.casoDocumentId ? casoPorDoc.get(t.casoDocumentId) : undefined;
    const desde = diaLocal(desdeIso);
    const dias = diasEntre(desde, hoy);
    const dia = c ? diaCirugia(c) : null;
    items.push({
      clase: "bloqueo",
      espera: quien.nombre,
      avisarA: aviso(quien),
      desde,
      dias,
      que: `Bloqueada desde ${desde}: ${t.titulo}`,
      datos: datosDelCaso(c, s, hoy),
      folio: t.folio,
      caso: t.casoDocumentId,
      tarea: t.documentId,
      clinica: false,
      impacto: 65 + Math.min(dias, 5) * 2 + (dia && dia >= hoy && dia <= sumarDias(hoy, 7) ? 10 : 0),
    });
  }

  // ── 4. Trabajo atrasado (≥2 días), por persona ───────────────────────────
  const limite = sumarDias(hoy, -2);
  const atrasadas = new Map<number, TareaOp[]>();
  for (const t of diaADia ? s.tareas : []) {
    if (!["pendiente", "en_curso"].includes(t.estado) || !t.vencimiento || t.vencimiento > limite) continue;
    if (!t.responsableId || t.responsableId === lector.id || esCaptura(t) || !visible(t) || !enDominio(t) || esCamino(t)) continue;
    atrasadas.set(t.responsableId, [...(atrasadas.get(t.responsableId) ?? []), t]);
  }
  for (const [id, lista] of atrasadas) {
    const quien = persona(id);
    if (!quien) continue;
    lista.sort((a, b) => a.vencimiento!.localeCompare(b.vencimiento!));
    const vieja = lista[0];
    const dias = diasEntre(vieja.vencimiento!, hoy);
    items.push({
      clase: "atraso",
      espera: quien.nombre,
      avisarA: aviso(quien),
      desde: vieja.vencimiento,
      dias,
      que: `${lista.length} ${lista.length === 1 ? "tarea vencida" : "tareas vencidas"}; la más vieja: ${vieja.titulo}`,
      datos: lista.slice(1, 4).map((t) => `También: ${t.titulo} (venció ${t.vencimiento})`),
      folio: vieja.folio,
      caso: vieja.casoDocumentId,
      tarea: vieja.documentId,
      clinica: false,
      impacto: 45 + Math.min(dias, 10) + Math.min(lista.length, 5),
    });
  }

  // ── 5. Casos esperando tu Aprobar (los prepara el asistente) ─────────────
  if (diaADia) {
    // Fuente de verdad: el trabajo abierto (Mi trabajo), no los campos viejos de la tabla de operaciones.
    const conTrabajo = new Set(s.tareas.filter((t) => t.casoDocumentId && abierta(t)).map((t) => t.casoDocumentId!));
    const sinPaso = s.casos
      .filter((c) => c.abierto && !conTrabajo.has(c.documentId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (sinPaso.length) {
      const desde = diaLocal(sinPaso[0].createdAt);
      items.push({
        clase: "aprobar",
        espera: "pacientes",
        avisarA: null,
        desde,
        dias: diasEntre(desde, hoy),
        que: `${sinPaso.length} ${sinPaso.length === 1 ? "caso abierto" : "casos abiertos"} sin nadie trabajándolo`,
        datos: [`Los más antiguos: ${sinPaso.slice(0, 5).map((c) => c.folio).join(", ")}`],
        folio: null,
        caso: null,
        tarea: null,
        clinica: false,
        impacto: 40,
      });
    }
  }

  // ── 6. Proyectos y encargos detenidos (el camino) ───────────────────────
  const yaVan = new Set(items.map((i) => i.tarea).filter(Boolean));
  for (const t of camino ? s.tareas : []) {
    if (t.casoDocumentId || !abierta(t) || esCaptura(t) || !visible(t) || yaVan.has(t.documentId)) continue;
    if (!t.responsableId || t.responsableId === lector.id) continue;
    if (!esCamino(t)) continue;
    const bloqueada = t.estado === "bloqueada";
    const vencida = Boolean(t.vencimiento && t.vencimiento < hoy);
    if (!bloqueada && !vencida) continue;
    const quien = persona(t.responsableId);
    if (!quien) continue;
    const desde = bloqueada ? diaLocal(t.bloqueadaDesde ?? t.createdAt) : t.vencimiento!;
    const dias = diasEntre(desde, hoy);
    items.push({
      clase: "proyecto",
      espera: quien.nombre,
      avisarA: aviso(quien),
      desde,
      dias,
      que: `${t.titulo} — ${bloqueada ? `bloqueado desde ${desde}` : `venció ${desde}`}`,
      datos: [t.autorId === lector.id ? "Lo pediste tú" : `Tipo: ${t.tipo}`],
      folio: null,
      caso: null,
      tarea: t.documentId,
      clinica: false,
      impacto: 70 + Math.min(dias, 5) * 2 + (bloqueada ? 5 : 0),
    });
  }

  // ── 7. Lo digital: lo que el equipo pide del asistente ───────────────────
  const hace7 = sumarDias(hoy, -7);
  const nuevas = camino ? sugerencias.filter((x) => diaLocal(x.createdAt) >= hace7).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
  if (nuevas.length) {
    items.push({
      clase: "digital",
      espera: "el equipo",
      avisarA: null,
      desde: diaLocal(nuevas[nuevas.length - 1].createdAt),
      dias: diasEntre(diaLocal(nuevas[nuevas.length - 1].createdAt), hoy),
      que: `${nuevas.length} ${nuevas.length === 1 ? "sugerencia nueva" : "sugerencias nuevas"} del equipo para el asistente esta semana`,
      datos: nuevas.slice(0, 3).map((x) => `${persona(x.autorId)?.nombre ?? "Alguien"} (${x.tipo}): ${x.texto.replace(/\s+/g, " ").slice(0, 140)}`),
      folio: null,
      caso: null,
      tarea: null,
      clinica: false,
      impacto: 35,
    });
  }

  items.sort((a, b) => b.impacto - a.impacto || b.dias - a.dias);
  const porClase = { cirugia: 0, pregunta: 0, bloqueo: 0, atraso: 0, aprobar: 0, proyecto: 0, digital: 0 } as Record<ClaseDecision, number>;
  for (const i of items) porClase[i.clase]++;
  return {
    total: items.length,
    porClase,
    items: items.slice(0, MAX_ITEMS),
    fuente: "Tareas, casos y estudios de Operación (Strapi)",
  };
}
