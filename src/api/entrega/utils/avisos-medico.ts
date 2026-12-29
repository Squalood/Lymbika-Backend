/**
 * Agente proactivo del médico (fase 1, 28-dic-2026, Dr. Parra). Reglas puras, sin modelo:
 * detecta → prepara → pregunta («Sí, hazlo», «Cambiar», «Ahora no») → ejecuta → avisa cómo terminó.
 *
 * Cada aviso es una fila de `entrega` con `tipo: "aviso_medico"` y destinatario = el médico. Solo
 * él lo ve (nunca resúmenes, grupo, tablero ni correos del equipo: `SIN_AVISOS_MEDICO`). Nada aquí
 * diagnostica, receta, firma ni autoriza: lo clínico (revisar un estudio, «Listo para operar») se
 * le pregunta al médico y lo hace él.
 */

import { createHash } from "node:crypto";

export const TIPO_AVISO = "aviso_medico";
/** Filtro para toda lectura de `entrega` que no sea la del propio médico. */
export const SIN_AVISOS_MEDICO = { tipo: { $ne: TIPO_AVISO } } as const;
export const MAX_AVISOS_DIA = 3;
/** «Ahora no» con la cirugía a 72 h o menos: el pendiente pasa al equipo. */
export const HORAS_URGENCIA = 72;

export type EstadoAviso = "propuesto" | "aceptado" | "cambiado" | "ahora_no" | "en_curso" | "terminado";
export const ESTADOS_AVISO: EstadoAviso[] = ["propuesto", "aceptado", "cambiado", "ahora_no", "en_curso", "terminado"];
export type Perfil = "general" | "especialista" | "cirujano";

/** Qué hace «Sí, hazlo». */
export type Accion =
  /** Requisito de cirugía que falta: «Que Lymbika lo consiga» (tarea con responsable y fecha). */
  | { tipo: "conseguir"; requisito: string }
  /** Algo que el médico tiene que ver él (estudio recibido): «Sí» lo abre; se cierra cuando lo marca revisado. */
  | { tipo: "abrir" }
  /** Encargo al equipo (llamar al paciente, pedir la nota del especialista…). */
  /** Cirugía con fecha pasada sin registrar: «¿Ya se realizó?» (se responde en /cirugia-realizada). */
  | { tipo: "realizada" }
  | { tipo: "tarea"; tipoTrabajo: "seguimiento" | "cita_especialidad" | "estudio" | "logistica_quirurgica"; titulo: string };

export type Candidato = {
  /** Única por médico: lo mismo nunca se avisa dos veces. */
  clave: string;
  caso: string;
  folio: string | null;
  paciente: string;
  texto: string;
  detalle: string;
  /** Lo que el agente ya dejó preparado, en una línea. */
  preparado: string;
  accion: Accion;
  href: string;
  /** Fecha de la cirugía (YYYY-MM-DD) si la hay: sube la prioridad y decide «Ahora no». */
  cirugia: string | null;
  /** Para un requisito de cirugía: su clave en el paquete (para revisar y cerrar). */
  requisito?: string;
  prioridad: number;
  /** Urgente (frena una cirugía en 72 h o menos): sale aunque ya haya 3 avisos. */
  urgente?: boolean;
};

export type AvisoGuardado = {
  documentId: string;
  opKey: string;
  fecha: string;
  estado: EstadoAviso | null;
  pospuestoHasta: string | null;
  respondidaEn: string | null;
  contenido: any;
  tarea: { documentId: string; estado: string; vencimiento: string | null; fechaCompromiso: string | null; responsable: string | null; responsableId?: number | null; titulo?: string | null } | null;
  createdAt?: string;
};

/** Interruptor por médico: slugs en `AGENTE_PROACTIVO_MEDICOS`. Vacío = apagado para todos. */
export function interruptorActivo(slug: string | null | undefined, valor = process.env.AGENTE_PROACTIVO_MEDICOS) {
  if (!slug || !valor) return false;
  return valor
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(slug.toLowerCase());
}

export const opKeyAviso = (doctor: string, clave: string) => `aviso-medico:${doctor}:${clave}`.slice(0, 200);

/** Días naturales entre dos fechas YYYY-MM-DD (b − a). */
export const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** ¿La cirugía es en 72 h o menos (y no ya pasó)? Por día: hoy, mañana, pasado y el siguiente. */
export function cirugiaCercana(cirugia: string | null | undefined, hoy: string) {
  if (!cirugia) return false;
  const d = diasEntre(hoy, cirugia.slice(0, 10));
  return d >= 0 && d * 24 <= HORAS_URGENCIA;
}

/** Avisos que siguen abiertos: sin cerrar por el médico. */
export const abierto = (a: AvisoGuardado) => !a.respondidaEn;

/** Pospuesto con «Ahora no» y todavía no toca. */
export const pospuesto = (a: AvisoGuardado, hoy: string) => a.estado === "ahora_no" && Boolean(a.pospuestoHasta && a.pospuestoHasta > hoy);

/**
 * Cuáles candidatos se vuelven avisos hoy. Máximo 3 nuevos al día por médico (los que ya se
 * crearon hoy cuentan); lo urgente sale aunque ya haya 3 y no gasta ese cupo. Nunca uno cuya clave
 * ya tenga aviso (abierto o cerrado). Primero lo que frena una cirugía próxima.
 */
export function nuevosDeHoy(candidatos: Candidato[], existentes: AvisoGuardado[], doctor: string, hoy: string): Candidato[] {
  const usados = new Set(existentes.map((e) => e.opKey));
  const libres = candidatos.filter((c) => !usados.has(opKeyAviso(doctor, c.clave)));
  const creadosHoy = existentes.filter((e) => e.fecha === hoy && !e.contenido?.urgente).length;
  const cupo = Math.max(0, MAX_AVISOS_DIA - creadosHoy);
  return [...ordenar(libres.filter((c) => c.urgente), hoy), ...ordenar(libres.filter((c) => !c.urgente), hoy).slice(0, cupo)];
}

/** Urgente y todavía le toca decidir: este no lo frena el tope de 3. */
export const urgentePorDecidir = (a: AvisoGuardado, hoy: string) =>
  Boolean(a.contenido?.urgente) && (a.estado === "propuesto" || a.estado === "cambiado" || (a.estado === "ahora_no" && !pospuesto(a, hoy)));

export function ordenar(c: Candidato[], hoy: string) {
  const dias = (x: Candidato) => (x.cirugia ? Math.max(0, diasEntre(hoy, x.cirugia)) : 999);
  return [...c].sort((a, b) => b.prioridad - a.prioridad || dias(a) - dias(b) || a.clave.localeCompare(b.clave));
}

/**
 * Lo que ve el médico en Inicio: máximo 3, más los urgentes que le toca decidir (esos salen
 * siempre). Primero lo urgente, luego lo que terminó (la noticia), luego lo que le toca decidir,
 * luego lo que está en curso. Lo pospuesto no sale hasta su fecha.
 */
export function visibles(avisos: AvisoGuardado[], hoy: string): AvisoGuardado[] {
  const peso = (a: AvisoGuardado) =>
    urgentePorDecidir(a, hoy) ? -1 : a.estado === "terminado" ? 0 : a.estado === "propuesto" || a.estado === "cambiado" || (a.estado === "ahora_no" && !pospuesto(a, hoy)) ? 1 : 2;
  const lista = avisos
    .filter((a) => abierto(a) && !pospuesto(a, hoy))
    .sort((a, b) => peso(a) - peso(b) || String(a.createdAt ?? a.fecha).localeCompare(String(b.createdAt ?? b.fecha)));
  const urgentes = lista.filter((a) => urgentePorDecidir(a, hoy));
  const resto = lista.filter((a) => !urgentePorDecidir(a, hoy)).slice(0, MAX_AVISOS_DIA);
  return [...urgentes, ...resto];
}

/** Estado de la tarea en palabras del médico. «Va retrasado» trae la nueva fecha si la hay. */
export function seguimientoTarea(t: AvisoGuardado["tarea"], hoy: string): { texto: string; retrasado: boolean; nuevaFecha: string | null } | null {
  if (!t) return null;
  if (t.estado === "hecha") return { texto: "Resuelto", retrasado: false, nuevaFecha: null };
  if (t.estado === "cancelada") return { texto: "Cancelado por el equipo", retrasado: false, nuevaFecha: null };
  const quien = t.responsable ? `Lo lleva ${t.responsable}` : "Lo lleva Lymbika";
  if (t.vencimiento && t.vencimiento < hoy) {
    const nueva = t.fechaCompromiso && t.fechaCompromiso >= hoy ? t.fechaCompromiso : null;
    return { texto: nueva ? `Va retrasado · nueva fecha ${fechaCorta(nueva)}` : "Va retrasado · Lymbika ya lo está atendiendo", retrasado: true, nuevaFecha: nueva };
  }
  return { texto: `${quien}${t.vencimiento ? ` · para el ${fechaCorta(t.vencimiento)}` : ""}`, retrasado: false, nuevaFecha: null };
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const fechaCorta = (f: string) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1] ?? ""}`.trim();

/** Respuesta del médico validada. «Cambiar» solo mueve la fecha o quién lo hace (Lymbika o su asistente). */
export type Respuesta = { accion: "si" | "cambiar" | "ahora_no"; fecha: string | null; quien: "lymbika" | "asistente" | null };

export function leerRespuesta(b: any, hoy: string): Respuesta | { error: string } {
  const accion = b?.accion;
  if (!["si", "cambiar", "ahora_no"].includes(accion)) return { error: "accion: si, cambiar o ahora_no." };
  let fecha: string | null = null;
  if (b.fecha != null && b.fecha !== "") {
    if (typeof b.fecha !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.fecha) || Number.isNaN(Date.parse(`${b.fecha}T12:00:00Z`))) return { error: "Fecha no válida." };
    if (b.fecha < hoy) return { error: "La fecha no puede ser antes de hoy." };
    if (diasEntre(hoy, b.fecha) > 60) return { error: "La fecha debe ser en los próximos 60 días." };
    fecha = b.fecha;
  }
  const quien = b.quien == null ? null : b.quien === "lymbika" || b.quien === "asistente" ? b.quien : "x";
  if (quien === "x") return { error: "quien: lymbika o asistente." };
  if (accion === "cambiar" && !fecha && !quien) return { error: "Para cambiar indica la fecha o quién lo hace." };
  return { accion, fecha, quien: quien as Respuesta["quien"] };
}

// ── Confirmaciones clínicas (lado, nivel, alergias, medicamentos, dosis) ─────────────────────
// Lo que se confirma guarda qué, quién y cuándo, más una huella del valor confirmado (no el valor:
// la fuente sigue siendo su campo, p. ej. `consulta.alergias`). Si el valor cambia, la huella ya no
// coincide y la confirmación deja de valer: se pide otra vez. Vacío = «Falta»; «Ninguna» la elige
// el médico (es un valor como cualquier otro, nunca se supone).

export const CRITICOS = ["lado", "nivel", "alergias", "medicamentos", "dosis"] as const;
export type Critico = (typeof CRITICOS)[number];
export type Confirmacion = { huella: string; por: number; nombre: string; en: string };

export const normalizar = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export const huella = (v: unknown) => createHash("sha256").update(normalizar(v)).digest("hex").slice(0, 16);

/** Estado de un dato crítico: falta (vacío), por confirmar (cambió o nunca se confirmó) o confirmado. */
export function estadoCritico(valor: unknown, c: Confirmacion | null | undefined): "falta" | "por_confirmar" | "confirmado" {
  if (!normalizar(valor)) return "falta";
  return c && c.huella === huella(valor) ? "confirmado" : "por_confirmar";
}

/** Quita las confirmaciones cuyo valor cambió (lo que llega en `valores` es el valor nuevo de cada campo). */
export function limpiarConfirmaciones(previas: Record<string, Confirmacion> | null | undefined, valores: Partial<Record<Critico, unknown>>) {
  const out: Record<string, Confirmacion> = { ...(previas ?? {}) };
  for (const [k, v] of Object.entries(valores)) {
    if (out[k] && out[k].huella !== huella(v)) delete out[k];
  }
  return out;
}
