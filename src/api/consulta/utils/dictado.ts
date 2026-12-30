/**
 * Dictado de la consulta (dic-2026): el doctor escribe o dicta de corrido y el
 * modelo acomoda SOLO lo dicho en los campos de la nota. No agrega
 * diagnósticos, medicamentos, dosis ni datos que el doctor no dijo; lo que
 * falte queda vacío y se lista en `faltan`. El doctor revisa antes de guardar.
 * Va sin nombre ni teléfono del paciente: solo el texto clínico.
 */

import { pedirJsonOSimular, type Simulacion } from "../../operacion/utils/modelo";
import { hoyLocal } from "../../case/utils/fechas";
import { ESQUEMA_CIRUGIA, SISTEMA_CIRUGIA, limpiarDictadoCirugia, sinIdentidad } from "../../paquete-cirugia/utils/solicitud";
import { limpiarReceta, limpiarSignos, texto } from "./consulta";

export const SISTEMA_DICTADO = `Eres el asistente de captura de un médico en México. Recibes lo que el médico dictó o escribió de corrido sobre una consulta y lo acomodas en los campos de la nota médica.
Reglas:
- Usa solo lo que el médico dijo. No inventes, no completes, no sugieras diagnósticos, medicamentos, dosis ni estudios. Si algo no se dijo, deja el campo vacío ("") y anótalo en "faltan" solo si es parte normal de una nota (motivo, exploración, diagnóstico, plan).
- Conserva los términos del médico; corrige solo ortografía y abreviaturas obvias (c/8h = cada 8 horas).
- Receta: una línea por medicamento que el médico indicó, con nombre, presentación, dosis, vía, frecuencia, duración y cantidad de cajas si la dijo (si no, 1).
- Signos vitales solo si los dijo: ta (120/80), fc, fr, temp, spo2, peso (kg), talla (cm o m como lo dijo), glucosa.
- Español, sin datos de identificación del paciente.`;

const LINEA = {
  type: "object",
  additionalProperties: false,
  properties: {
    nombre: { type: "string" },
    presentacion: { type: "string" },
    dosis: { type: "string" },
    via: { type: "string" },
    frecuencia: { type: "string" },
    duracion: { type: "string" },
    cantidad: { type: "integer" },
    indicaciones: { type: "string" },
  },
  required: ["nombre", "presentacion", "dosis", "via", "frecuencia", "duracion", "cantidad", "indicaciones"],
};

export const ESQUEMA_DICTADO = {
  type: "object",
  additionalProperties: false,
  properties: {
    motivo: { type: "string" },
    antecedentes: { type: "string" },
    alergias: { type: "string" },
    exploracion: { type: "string" },
    diagnostico: { type: "string" },
    plan: { type: "string" },
    indicaciones: { type: "string" },
    signos: {
      type: "object",
      additionalProperties: false,
      properties: { ta: { type: "string" }, fc: { type: "string" }, fr: { type: "string" }, temp: { type: "string" }, spo2: { type: "string" }, peso: { type: "string" }, talla: { type: "string" }, glucosa: { type: "string" } },
      required: ["ta", "fc", "fr", "temp", "spo2", "peso", "talla", "glucosa"],
    },
    receta: { type: "array", items: LINEA },
    faltan: { type: "array", items: { type: "string" } },
  },
  required: ["motivo", "antecedentes", "alergias", "exploracion", "diagnostico", "plan", "indicaciones", "signos", "receta", "faltan"],
};

/** Lo que devuelve el modelo, limpio: campos vacíos fuera. */
export function limpiarDictado(d: any) {
  const campos: Record<string, string> = {};
  for (const k of ["motivo", "antecedentes", "alergias", "exploracion", "diagnostico", "plan", "indicaciones"]) {
    const t = texto(d?.[k], 6000);
    if (t) campos[k] = t;
  }
  return {
    campos,
    signos: limpiarSignos(d?.signos),
    receta: limpiarReceta(d?.receta),
    faltan: (Array.isArray(d?.faltan) ? d.faltan : []).map((x: unknown) => texto(x, 80)).filter(Boolean).slice(0, 8) as string[],
  };
}

const SIMULADO = () => ({
  motivo: "Dolor de garganta de 3 días",
  antecedentes: "",
  alergias: "Penicilina",
  exploracion: "Faringe hiperémica",
  diagnostico: "Faringitis",
  plan: "Tratamiento sintomático y revalorar en 5 días",
  indicaciones: "Líquidos abundantes",
  signos: { ta: "120/80", fc: "", fr: "", temp: "37.8", spo2: "", peso: "", talla: "", glucosa: "" },
  receta: [{ nombre: "Paracetamol", presentacion: "tabletas 500 mg", dosis: "1 tableta", via: "oral", frecuencia: "cada 8 horas", duracion: "3 días", cantidad: 1, indicaciones: "" }],
  faltan: [],
});

export async function estructurarDictado(textoDictado: string, simular?: Simulacion | null) {
  const { datos, uso } = await pedirJsonOSimular(simular, SIMULADO, SISTEMA_DICTADO, textoDictado, ESQUEMA_DICTADO, [], { interactivo: true });
  return { ...limpiarDictado(datos), uso };
}

/** Simulado de la cirugía: la frase del Dr. Parra y un implante inventado que la limpieza debe tirar. */
const SIMULADO_CIRUGIA = () => {
  const v = (valor: string, frase = "") => ({ valor, frase });
  return {
    cirugia: v(""), nivel: v("L5-S1", "L5-S1"), lado: v(""), hospital: v(""), fecha: v(""),
    horasQuirofano: v("5", "cinco horas de quirófano"), diasHospital: v("3", "tres días posoperatorio de hospital"), notas: v(""),
    equipo: [v("Microscopio", "microscopio")], implantes: [v("Tornillos", "tornillos")], equipoQuirurgico: [], estudios: [],
  };
};

/** «Cuéntame la cirugía» (30-dic-2026): mismo servicio, otra hoja. Sin nombre ni teléfono hacia el modelo. */
export async function estructurarCirugia(textoDictado: string, ocultar: unknown, simular?: Simulacion | null) {
  const limpio = sinIdentidad(textoDictado, ocultar);
  const { datos, uso } = await pedirJsonOSimular(simular, SIMULADO_CIRUGIA, SISTEMA_CIRUGIA, `Hoy es ${hoyLocal()}.\n\nDictado:\n${limpio}`, ESQUEMA_CIRUGIA, [], { interactivo: true });
  return { hoja: limpiarDictadoCirugia(datos, limpio), uso };
}
