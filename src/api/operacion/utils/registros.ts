/**
 * Registros diarios del equipo (lo que cada quien hizo, en lenguaje natural).
 *
 * No hay colección nueva: un registro es una `actividad` tipo "captura" con
 * `tipoRegistro`, `datos` (los campos del catálogo), `cantidad` y `dia`. Así
 * cuenta solo en el ritmo de la jornada (registros del día, falta de captura) y
 * queda en la misma bitácora inmutable e idempotente por `opKey`.
 *
 * El catálogo dice qué preguntar según la actividad: el asistente pide solo los
 * campos requeridos que falten (POST /registros responde `faltan`). Es la única
 * fuente de verdad: el servicio del asistente lo lee de GET /registros/tipos.
 */

import crypto from "node:crypto";

export const TIPOS_REGISTRO = [
  "mensajes",
  "consulta",
  "estudio",
  "cotizacion",
  "prospecto",
  "solicitud_medico",
  "farmacia",
  "administrativa",
  "entregable",
  "compromiso",
  "decision",
  "negociacion",
  "incidencia",
  "pedido_resurtido",
  "otro",
] as const;
export type TipoRegistro = (typeof TIPOS_REGISTRO)[number];

export type CampoRegistro = { clave: string; etiqueta: string; requerido: boolean; opciones?: string[]; formato?: "fecha" | "booleano" };
export type DefRegistro = { tipo: TipoRegistro; etiqueta: string; campos: CampoRegistro[] };

const req = (clave: string, etiqueta: string, opciones?: string[]): CampoRegistro => ({ clave, etiqueta, requerido: true, ...(opciones ? { opciones } : {}) });
const opc = (clave: string, etiqueta: string, extra: Partial<CampoRegistro> = {}): CampoRegistro => ({ clave, etiqueta, requerido: false, ...extra });

/** Opcionales de cualquier registro (se agregan al final de cada tipo si no los trae ya). */
export const CAMPOS_COMUNES: CampoRegistro[] = [
  opc("siguienteAccion", "Siguiente acción"),
  opc("fechaSiguiente", "Fecha de la siguiente acción", { formato: "fecha" }),
  opc("nota", "Nota"),
  opc("confidencial", "Confidencial", { formato: "booleano" }),
];

const BASE: Array<Omit<DefRegistro, "campos"> & { campos: CampoRegistro[] }> = [
  { tipo: "mensajes", etiqueta: "Mensajes y llamadas atendidos", campos: [req("campana", "Campaña publicitaria u origen"), req("especialidad", "Especialidad"), req("resultado", "Resultado")] },
  {
    tipo: "consulta",
    etiqueta: "Consulta agendada o realizada",
    campos: [req("medico", "Médico"), req("especialidad", "Especialidad"), req("origen", "Origen (campaña o canal)"), req("estado", "Estado", ["agendada", "confirmada", "realizada", "no_asistio"])],
  },
  {
    tipo: "estudio",
    etiqueta: "Estudio coordinado",
    campos: [req("estudio", "Estudio"), req("especialidad", "Especialidad"), req("proveedor", "Proveedor"), req("estado", "Estado", ["solicitado", "agendado", "realizado", "resultado_entregado", "cancelado"])],
  },
  {
    tipo: "cotizacion",
    etiqueta: "Cotización o caso quirúrgico",
    campos: [
      req("procedimiento", "Procedimiento"),
      req("especialidad", "Especialidad"),
      req("proveedor", "Hospital o proveedor"),
      req("estado", "Estado", ["solicitada", "entregada", "aceptada", "programada", "realizada", "perdida"]),
      opc("resultado", "Resultado"),
    ],
  },
  {
    tipo: "prospecto",
    etiqueta: "Médico prospecto contactado",
    campos: [req("medico", "Médico"), req("especialidad", "Especialidad"), req("brochure", "¿Se entregó brochure?", ["si", "no"]), req("siguienteAccion", "Siguiente acción")],
  },
  { tipo: "solicitud_medico", etiqueta: "Solicitud de médico cliente", campos: [req("medico", "Médico"), req("asunto", "Asunto"), req("resultado", "Resultado")] },
  { tipo: "farmacia", etiqueta: "Actividad de farmacia", campos: [req("asunto", "Asunto"), req("resultado", "Resultado")] },
  { tipo: "administrativa", etiqueta: "Gestión administrativa", campos: [req("asunto", "Asunto"), req("resultado", "Resultado")] },
  {
    tipo: "entregable",
    etiqueta: "Entregable digital",
    campos: [req("medico", "Médico o proyecto"), req("que", "Qué se hizo"), req("estado", "Estado"), opc("enlace", "Enlace"), opc("siguienteAccion", "Siguiente acción")],
  },
  {
    tipo: "compromiso",
    etiqueta: "Seguimiento de compromiso del equipo",
    campos: [req("responsable", "Responsable"), req("asunto", "Asunto"), req("estado", "Estado", ["cumplido", "vencido", "bloqueado", "reprogramado"]), opc("fecha", "Fecha comprometida", { formato: "fecha" })],
  },
  { tipo: "decision", etiqueta: "Decisión o gestión de dirección", campos: [req("asunto", "Asunto"), req("resultado", "Resultado")] },
  { tipo: "negociacion", etiqueta: "Negociación comercial", campos: [req("contraparte", "Contraparte"), req("asunto", "Asunto"), req("siguienteAccion", "Siguiente acción")] },
  {
    tipo: "incidencia",
    etiqueta: "Entregable o incidencia técnica",
    campos: [req("asunto", "Asunto"), req("estado", "Estado"), opc("evidencia", "Evidencia"), opc("siguienteAccion", "Siguiente acción")],
  },
  {
    // Puntos que no usan el POS (Wiebe, dic-2026): su pedido semanal se le dicta al asistente.
    tipo: "pedido_resurtido",
    etiqueta: "Pedido de resurtido de un punto",
    campos: [req("punto", "Punto o farmacia que pidió"), opc("piezas", "Piezas"), opc("monto", "Monto del pedido")],
  },
  { tipo: "otro", etiqueta: "Otra actividad", campos: [req("asunto", "Asunto"), req("resultado", "Resultado")] },
];

/** Catálogo completo: los campos de cada tipo más los comunes que no traiga. */
export const CATALOGO_REGISTROS: DefRegistro[] = BASE.map((d) => ({
  ...d,
  campos: [...d.campos, ...CAMPOS_COMUNES.filter((c) => !d.campos.some((x) => x.clave === c.clave))],
}));

export const defRegistro = (tipo: unknown) => CATALOGO_REGISTROS.find((d) => d.tipo === tipo) ?? null;
export const etiquetaRegistro = (tipo: string) => defRegistro(tipo)?.etiqueta ?? tipo;

export const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const normal = (s: string) => sinAcentos(String(s)).toLowerCase().trim().replace(/\s+/g, " ");
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TEXTO = 300;

export class RegistroInvalido extends Error {}

export type Validacion = { datos: Record<string, string | boolean>; faltan: Array<{ clave: string; etiqueta: string }> };

// ── Tolerancia al lenguaje natural (24-dic-2026, Marco: «le añado datos y dice
// que no captó nada») ──────────────────────────────────────────────────────
// El asistente arma `campos` a partir de lo que la persona dicta. Antes, una
// sola clave fuera del catálogo («canal», «hora») o un estado dicho a su manera
// («agendó», «no vino») rechazaba el registro completo y no se guardaba nada.
// Ahora: los sinónimos van a su campo, lo demás se conserva en la nota, y los
// estados se reconocen por su raíz. Los datos de paciente se siguen rechazando.

/** Claves que nunca se guardan en un registro (datos de paciente o clínicos). */
const CLAVES_PROHIBIDAS = /^(paciente|nombre(paciente|completo|del?paciente)?|telefono|tel|celular|cel|whatsapp|correo|email|curp|diagnostico|dx|edad|sintomas?|expediente)$/;

/** Sinónimos frecuentes → clave del catálogo (solo si el tipo la tiene). */
const SINONIMOS: Record<string, string[]> = {
  medico: ["doctor", "doctora", "dr", "dra", "especialista", "medica"],
  especialidad: ["area", "servicio"],
  origen: ["canal", "fuente", "via", "medio", "campana", "plataforma"],
  campana: ["campaña", "origen", "canal", "fuente", "anuncio"],
  proveedor: ["hospital", "laboratorio", "lab", "clinica", "gabinete"],
  procedimiento: ["cirugia", "operacion"],
  estudio: ["examen", "prueba"],
  asunto: ["tema", "motivo", "que", "actividad", "descripcion", "detalle"],
  resultado: ["resultados", "respuesta", "como_quedo", "quedo"],
  siguienteAccion: ["siguiente", "siguiente_accion", "proximo_paso", "pendiente", "accion"],
  fechaSiguiente: ["fecha_siguiente", "proxima_fecha"],
  nota: ["notas", "comentario", "comentarios", "observacion", "observaciones"],
  contraparte: ["empresa", "con_quien"],
  responsable: ["quien", "encargado"],
};

const claveNormal = (k: string) => normal(k).replace(/[\s-]+/g, "_");

function acomodarCampos(def: DefRegistro, entrada: Record<string, unknown>) {
  const validas = new Set(def.campos.map((c) => c.clave));
  const salida: Record<string, unknown> = {};
  const extras: string[] = [];
  const prohibidas: string[] = [];
  for (const [k, v] of Object.entries(entrada)) {
    if (v == null || v === "") continue;
    if (validas.has(k)) {
      salida[k] = v;
      continue;
    }
    const kn = claveNormal(k);
    if (CLAVES_PROHIBIDAS.test(kn.replace(/_/g, ""))) {
      prohibidas.push(k);
      continue;
    }
    const exacta = def.campos.find((c) => claveNormal(c.clave) === kn);
    const destino = exacta?.clave ?? Object.keys(SINONIMOS).find((d) => validas.has(d) && SINONIMOS[d].some((s) => claveNormal(s) === kn));
    if (destino && entrada[destino] == null && salida[destino] == null) salida[destino] = v;
    else extras.push(`${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  }
  if (prohibidas.length) {
    throw new RegistroInvalido(
      `Campos no válidos para "${def.etiqueta}": ${prohibidas.join(", ")} (datos de paciente: no se guardan en registros; usa el folio en caso). Quítalos y vuelve a registrar. Válidos: ${def.campos.map((c) => c.clave).join(", ")}.`,
    );
  }
  // Lo que no tiene campo no se pierde: va a la nota.
  if (extras.length && validas.has("nota")) {
    salida.nota = [salida.nota, ...extras].filter((x) => x != null && x !== "").map(String).join("; ");
  }
  return salida;
}

/** Palabras con que se dice cada estado. */
const ALIAS_OPCION: Record<string, string[]> = {
  agendada: ["agendo", "agende", "agendamos", "agendadas", "agendado", "cita", "programo"],
  confirmada: ["confirmo", "confirme", "confirmadas", "confirmado"],
  realizada: ["realizo", "realizadas", "realizado", "atendida", "atendidas", "atendio", "atendi", "hecha", "hecho", "vino", "asistio", "se_atendio", "completada", "lista"],
  no_asistio: ["no_vino", "falto", "no_llego", "no_se_presento", "no_asistieron", "inasistencia", "plantado"],
  solicitado: ["solicite", "solicito", "pedido", "pedi", "solicitada"],
  agendado: ["agende", "agendo", "agendada", "programado", "cita"],
  realizado: ["realizo", "realizada", "hecho", "hecha", "tomado", "tomada"],
  resultado_entregado: ["entregado", "entregue", "resultados_entregados", "entregados", "resultado"],
  cancelado: ["cancelo", "cancelada", "cancelamos", "cancele"],
  solicitada: ["solicite", "solicito", "pedi", "pedida", "solicitado"],
  entregada: ["entregue", "entrego", "entregado", "enviada", "envie", "mande"],
  aceptada: ["acepto", "aceptado", "autorizada", "autorizo"],
  programada: ["programo", "programado", "agendada", "agendo", "fecha"],
  perdida: ["perdio", "perdido", "no_acepto", "rechazo", "rechazada", "se_fue"],
  cumplido: ["cumplio", "cumplida", "hecho", "listo", "terminado"],
  vencido: ["vencio", "vencida", "atrasado", "atrasada"],
  bloqueado: ["bloqueada", "detenido", "atorado"],
  reprogramado: ["reprogramo", "reprogramada", "movido", "cambio_fecha"],
  si: ["sí", "s", "yes", "claro", "entregado", "entregue"],
  no: ["n", "nel", "pendiente"],
};

/** La opción del catálogo que corresponde a lo dicho, o null si no hay una clara. */
export function opcionParecida(opciones: string[], texto: string): string | null {
  const v = claveNormal(texto);
  const exacta = opciones.find((o) => o === v);
  if (exacta) return exacta;
  const porAlias = opciones.filter((o) => (ALIAS_OPCION[o] ?? []).some((a) => claveNormal(a) === v));
  if (porAlias.length === 1) return porAlias[0];
  // Raíz común («agendadas», «realizadas»): una sola opción que empiece igual.
  if (v.length >= 4 && !v.startsWith("no_")) {
    const raiz = v.slice(0, Math.min(6, v.length));
    const porRaiz = opciones.filter((o) => !o.startsWith("no_") && o.startsWith(raiz));
    if (porRaiz.length === 1) return porRaiz[0];
  }
  return null;
}

/**
 * Valida y normaliza los campos de un registro. Lanza RegistroInvalido si el
 * tipo no existe, si trae datos de paciente o si un valor no es
 * válido (opción, fecha). Los requeridos que falten van en `faltan`: no es un
 * error, es lo que el asistente tiene que preguntar.
 */
export function validarRegistro(tipo: unknown, campos: unknown): Validacion {
  const def = defRegistro(tipo);
  if (!def) throw new RegistroInvalido(`Tipo de registro inválido. Usa uno de: ${TIPOS_REGISTRO.join(", ")}.`);
  if (campos != null && (typeof campos !== "object" || Array.isArray(campos))) throw new RegistroInvalido("campos debe ser un objeto.");
  const entrada = acomodarCampos(def, (campos ?? {}) as Record<string, unknown>);
  const datos: Record<string, string | boolean> = {};
  for (const c of def.campos) {
    const v = entrada[c.clave];
    if (v == null || v === "") continue;
    if (c.formato === "booleano") {
      const b = typeof v === "boolean" ? v : /^(si|sí|true|1)$/i.test(String(v).trim()) ? true : /^(no|false|0)$/i.test(String(v).trim()) ? false : null;
      if (b === null) throw new RegistroInvalido(`${c.etiqueta}: usa sí o no.`);
      datos[c.clave] = b;
      continue;
    }
    if (typeof v !== "string" && typeof v !== "number") throw new RegistroInvalido(`${c.etiqueta}: debe ser texto.`);
    let texto = String(v).trim().slice(0, MAX_TEXTO);
    if (!texto) continue;
    if (c.formato === "fecha" && !FECHA.test(texto)) throw new RegistroInvalido(`${c.etiqueta}: usa la fecha como AAAA-MM-DD.`);
    if (c.opciones) {
      const opcion = opcionParecida(c.opciones, texto);
      if (!opcion) throw new RegistroInvalido(`${c.etiqueta}: debe ser una de ${c.opciones.join(", ")}.`);
      texto = opcion;
    }
    datos[c.clave] = texto;
  }
  const faltan = def.campos.filter((c) => c.requerido && (datos[c.clave] == null || datos[c.clave] === "")).map((c) => ({ clave: c.clave, etiqueta: c.etiqueta }));
  return { datos, faltan };
}

/**
 * Clave idempotente: el mismo registro (mismos campos normalizados, cantidad y
 * caso) el mismo día no se duplica. Otra cantidad u otro resultado sí es otro
 * registro (p. ej. "5 mensajes" y luego "3 más").
 */
export function opKeyRegistro(userId: number, dia: string, tipo: string, datos: Record<string, unknown>, cantidad: number, caso: string | null) {
  const normalizado = Object.keys(datos)
    .sort()
    .map((k) => `${k}=${normal(String(datos[k]))}`)
    .join("|");
  const huella = crypto.createHash("sha1").update(`${normalizado}#${cantidad}#${caso ?? ""}`).digest("hex").slice(0, 16);
  return `registro:${userId}:${dia}:${tipo}:${huella}`;
}

/** Texto legible para la bitácora: "Estudio coordinado (×2): estudio=BH; proveedor=Lab…". */
export function textoRegistro(tipo: string, datos: Record<string, unknown>, cantidad: number) {
  const def = defRegistro(tipo);
  const partes = (def?.campos ?? [])
    .filter((c) => datos[c.clave] != null && c.clave !== "confidencial")
    .map((c) => `${c.etiqueta.toLowerCase()}: ${datos[c.clave] === true ? "sí" : datos[c.clave] === false ? "no" : datos[c.clave]}`);
  return `${def?.etiqueta ?? tipo}${cantidad > 1 ? ` (×${cantidad})` : ""}: ${partes.join("; ")}`.slice(0, 1000);
}

// ── Registros confidenciales (revisión de Adrián, C2) ────────────────────────
// Un registro vive como fila de `actividad`, y la bitácora del caso
// (GET /actividades) la ve todo el que ve el caso. Por eso el contenido de un
// registro confidencial nunca se escribe en `texto`: se queda solo en `datos`,
// que únicamente devuelve GET /registros con su filtro de lo confidencial.

export const TEXTO_CONFIDENCIAL = "Registro confidencial";

export const esRegistroConfidencial = (datos: unknown) => (datos as Record<string, unknown> | null | undefined)?.confidencial === true;

/** Lo que se guarda en `actividad.texto`: el resumen legible o, si es confidencial, solo la etiqueta fija. */
export function textoParaBitacora(tipo: string, datos: Record<string, unknown>, cantidad: number) {
  return esRegistroConfidencial(datos) ? TEXTO_CONFIDENCIAL : textoRegistro(tipo, datos, cantidad);
}

/** ¿Este lector puede ver el contenido de esta fila? Misma regla que GET /registros. */
export function veContenidoRegistro(fila: { autor?: { id?: number | null } | null; datos?: unknown }, lector: { id: number; veConfidencial: boolean }) {
  return !esRegistroConfidencial(fila.datos) || fila.autor?.id === lector.id || lector.veConfidencial;
}

/**
 * Fila de la bitácora tal como la puede ver el lector. Las filas confidenciales
 * escritas antes de C2 aún traen el contenido en `texto`: aquí se tapan para
 * quien no debe verlo (y su opKey, que deja ver el tipo de registro).
 */
export function filaBitacoraVisible<T extends { texto?: string | null; opKey?: string | null; autor?: any; datos?: unknown }>(fila: T, lector: { id: number; veConfidencial: boolean }): T {
  if (veContenidoRegistro(fila, lector)) return fila;
  return { ...fila, texto: TEXTO_CONFIDENCIAL, opKey: null };
}

/** Palabras del "Qué registrar al terminar" de una rutina → tipos esperados. */
const PALABRAS: Array<[RegExp, TipoRegistro]> = [
  [/consulta/, "consulta"],
  [/contacto|mensaje|llamada/, "mensajes"],
  [/brochure|prospect/, "prospecto"],
  [/solicitud(es)? de medico/, "solicitud_medico"],
  [/estudio/, "estudio"],
  [/cotizaci|cirug/, "cotizacion"],
  [/farmacia/, "farmacia"],
  [/entregable/, "entregable"],
  [/compromiso/, "compromiso"],
  [/decisi/, "decision"],
  [/negociaci/, "negociacion"],
  [/incidencia/, "incidencia"],
  [/administrativ|\bgestion(es)?\b/, "administrativa"],
];

export function registrosDesdeTexto(texto: string | null | undefined): TipoRegistro[] {
  const t = normal(texto ?? "");
  if (!t) return [];
  return PALABRAS.filter(([re]) => re.test(t)).map(([, tipo]) => tipo).filter((x, i, a) => a.indexOf(x) === i);
}

export const tiposValidos = (lista: unknown): TipoRegistro[] =>
  Array.isArray(lista) ? (lista.map(String).filter((t) => (TIPOS_REGISTRO as readonly string[]).includes(t)) as TipoRegistro[]).filter((x, i, a) => a.indexOf(x) === i) : [];

/** Registro tal como lo devuelve la API. */
export function dtoRegistro(fila: any, nombre: (u: any) => string) {
  return {
    documentId: fila.documentId,
    dia: fila.dia,
    tipo: fila.tipoRegistro,
    etiqueta: etiquetaRegistro(fila.tipoRegistro),
    persona: fila.autor ? nombre(fila.autor) : null,
    personaId: fila.autor?.documentId ?? null,
    campos: fila.datos ?? {},
    cantidad: fila.cantidad ?? 1,
    folio: fila.caso?.caseNumber ?? null,
    // Lo confidencial no tiene contenido en `texto` (C2): se arma desde `datos`.
    // GET /registros solo entrega estas filas a quien puede verlas.
    texto: esRegistroConfidencial(fila.datos) && fila.tipoRegistro ? textoRegistro(fila.tipoRegistro, fila.datos, fila.cantidad ?? 1) : (fila.texto ?? null),
    creado: fila.fecha ?? fila.createdAt ?? null,
  };
}

/** ¿Ve los registros de todo el equipo? Control (área o nivel) y dirección. */
export const veTodoElEquipo = (p: { areas: string[]; nivel: string | null }) =>
  p.areas.includes("control") || ["control", "direccion", "direccion_medica"].includes(p.nivel ?? "");
