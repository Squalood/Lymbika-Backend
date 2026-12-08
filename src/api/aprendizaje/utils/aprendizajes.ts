/**
 * Reglas puras de los aprendizajes (memoria con aprobación del asistente).
 *
 * - Un aprendizaje nace «propuesta» y no cambia nada hasta que dirección lo
 *   aprueba en Configuración; «retirada» lo apaga sin borrarlo.
 * - Al agente le llegan solo los aprobados que le tocan a quien escribe:
 *   todo el equipo, su persona o una de sus áreas. Máximo 40, los más
 *   recientes primero.
 * - Nunca guarda datos de pacientes: ni nombres, ni teléfonos, ni correos,
 *   ni folios, ni datos clínicos. Se valida antes de guardar (al proponer y
 *   al editar); si algo parece dato de paciente, se rechaza con el motivo.
 */

export const ALCANCES = ["equipo", "persona", "area"] as const;
export const ORIGENES = ["correccion", "rechazo", "sugerencia", "pregunta_sin_respuesta", "wbr"] as const;
/** Los que se pueden proponer por POST /aprendizajes; `wbr` solo nace al aprobar una propuesta del viernes (operacion/utils/semana.ts). */
export const ORIGENES_PROPONIBLES = ["correccion", "rechazo", "sugerencia", "pregunta_sin_respuesta"] as const;
export const TEMAS = ["casos", "tareas", "whatsapp", "citas", "cotizaciones", "estudios", "reportes", "equipo", "otro"] as const;
export const ESTADOS = ["propuesta", "aprobada", "retirada"] as const;
export const MAX_ACTIVOS = 40;
export const MAX_TEXTO = 500;

export type Alcance = (typeof ALCANCES)[number];
export type Origen = (typeof ORIGENES)[number];
export type Tema = (typeof TEMAS)[number];
export type EstadoAprendizaje = (typeof ESTADOS)[number];

export const ETIQUETA_ORIGEN: Record<Origen, string> = {
  correccion: "Corrección",
  rechazo: "Propuesta rechazada o editada",
  sugerencia: "Sugerencia",
  pregunta_sin_respuesta: "Pregunta sin respuesta",
  wbr: "Propuesta del viernes (WBR)",
};

export const ETIQUETA_TEMA: Record<Tema, string> = {
  casos: "Casos",
  tareas: "Tareas",
  whatsapp: "WhatsApp",
  citas: "Citas",
  cotizaciones: "Cotizaciones",
  estudios: "Estudios",
  reportes: "Reportes",
  equipo: "Equipo",
  otro: "Otro",
};

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palabras = (s: string) => sinAcentos(s).replace(/[^a-z0-9ñ\s]/g, " ").split(/\s+/).filter(Boolean);

/**
 * Términos clínicos que no caben en una regla de trabajo: síntomas,
 * diagnósticos y medicamentos. Es una red, no un diccionario médico: lo que
 * importa es no guardar el dato de un paciente; una regla operativa
 * («confirma la cita un día antes») no los necesita.
 */
const CLINICOS = [
  "diagnostico", "diagnosticado", "sintoma", "sintomas", "dolor", "fiebre", "sangrado", "sangra", "vomito", "nausea",
  "mareo", "desmayo", "infeccion", "inflamacion", "tumor", "cancer", "diabetes", "diabetico", "hipertension",
  "embarazo", "embarazada", "alergia", "alergico", "dosis", "antibiotico",
  "resultado del estudio", "resultados del estudio", "biopsia", "glucosa", "presion arterial", "padece", "padecimiento",
];

/** Motivo por el que un texto parece tener datos de un paciente, o null si está limpio. */
export function datoDePaciente(texto: string, nombresPacientes: readonly string[] = []): string | null {
  if (/\bLYM-[A-Z0-9-]+/i.test(texto)) return "Tiene un folio de caso.";
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(texto)) return "Tiene un correo electrónico.";
  if (/\+?\d[\d\s().-]{6,}\d/.test(texto)) return "Tiene un número de teléfono (o un número largo).";
  const plano = ` ${palabras(texto).join(" ")} `;
  const clinico = CLINICOS.find((c) => plano.includes(` ${c} `));
  if (clinico) return `Tiene un dato clínico («${clinico}»).`;
  for (const nombre of nombresPacientes) {
    const p = palabras(nombre).filter((x) => x.length > 2);
    if (p.length < 2) continue;
    // Nombre y primer apellido juntos, o el nombre completo: eso identifica a un paciente.
    if (plano.includes(` ${p[0]} ${p[1]} `) || plano.includes(` ${p.join(" ")} `)) return "Tiene el nombre de un paciente.";
  }
  return null;
}

export type AprendizajeActivo = {
  documentId: string;
  texto: string;
  alcance: Alcance;
  area: string | null;
  personaId: number | null;
  aprobadoEn: string | null;
};

/** Los aprobados que le tocan a esta persona: equipo, su persona o una de sus áreas. Máximo 40, recientes primero. */
export function activosPara(lista: readonly AprendizajeActivo[], yo: { id: number; areas: readonly string[] }): AprendizajeActivo[] {
  return lista
    .filter((a) => a.alcance === "equipo" || (a.alcance === "persona" && a.personaId === yo.id) || (a.alcance === "area" && a.area != null && yo.areas.includes(a.area)))
    .sort((a, b) => String(b.aprobadoEn ?? "").localeCompare(String(a.aprobadoEn ?? "")))
    .slice(0, MAX_ACTIVOS);
}
