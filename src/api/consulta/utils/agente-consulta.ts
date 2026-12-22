/**
 * Agente de la consulta (dic-2026): el doctor le escribe o dicta todo revuelto
 * («Juan 45 años, garganta 3 días, 38 de fiebre… paracetamol c/8 3 días,
 * incapacidad 3 días, revisión en una semana») y el agente lo ordena en la
 * consulta abierta: paciente, signos, nota, receta, documentos, seguimiento y
 * referencia. Responde en una o dos frases qué hizo y qué falta.
 *
 * Reglas que no se mueven:
 * - Solo acomoda lo que el doctor dijo. No inventa ni sugiere diagnósticos,
 *   medicamentos, dosis ni estudios.
 * - Si el doctor pregunta qué recetar, el agente responde que eso lo decide él.
 * - Los avisos son solo choques entre lo que está escrito (alergia anotada
 *   contra un medicamento dictado, un dato que no cuadra). No recomienda nada.
 * - Nada sale al paciente: el seguimiento y la referencia vuelven como
 *   propuesta y el doctor los confirma en la pantalla.
 */

import { pedirJsonOSimular, type Adjunto, type Simulacion } from "../../operacion/utils/modelo";
import { limpiarReceta, limpiarSignos, texto, TIPOS_DOCUMENTO, type LineaReceta } from "./consulta";

export const SISTEMA_AGENTE = `Eres el asistente de consultorio de un médico en México, dentro de su expediente. El médico te escribe o dicta de corrido y desordenado: datos del paciente, síntomas, signos, exploración, diagnóstico, medicamentos y lo que necesita (certificados, incapacidad, constancia, estudios, seguimiento, referir). Tú lo ordenas en la consulta abierta.
Reglas:
- Usa solo lo que el médico dijo. No inventes, no completes ni sugieras diagnósticos, medicamentos, dosis ni estudios. Si te pregunta qué recetar o qué tiene el paciente, responde que eso lo decide él y no llenes nada clínico por tu cuenta.
- Recibes la consulta como está ahora. En "campos" devuelve el texto completo y ya actualizado SOLO de los campos que cambian (une lo nuevo con lo que ya había, sin repetir); deja "" en los que no cambian.
- Conserva los términos del médico; corrige solo ortografía y abreviaturas obvias (c/8h = cada 8 horas, VO = oral, dx = diagnóstico).
- Receta: en "recetaAgregar" una línea por medicamento NUEVO que el médico indicó (nombre genérico o comercial como lo dijo, presentación, dosis, vía, frecuencia, duración, cajas; si no dijo cajas, 1). En "recetaQuitar" los nombres que pidió quitar o cambiar. Nunca repitas lo que ya está en la receta.
- Documentos: solo si los pidió. tipo ∈ certificado, constancia, incapacidad, justificante, estudios. dias para incapacidad/justificante, desde (AAAA-MM-DD) si dijo otra fecha de inicio, proposito para certificado (trabajo, escuela, deporte…), institucion para justificante, estudios (lista separada por comas) para solicitud de estudios, horaEntrada/horaSalida (HH:MM) para constancia si las dijo.
- Seguimiento: si pidió revisión, control o que le escriban, "dias" desde hoy (una semana = 7) y en "motivo" qué revisar. Si no, dias = 0.
- Referencia: si pidió referir o mandar con otro especialista, especialidad y motivo. Si no, "".
- Avisos (máximo 3): solo choques entre lo escrito, como un medicamento dictado de la misma familia que una alergia anotada (penicilina y amoxicilina), o una dosis por peso sin peso. Sin recomendar tratamiento. Si no hay, lista vacía.
- Preguntas (máximo 2): lo que falta para cerrar la nota o el documento que pidió (por ejemplo diagnóstico para la incapacidad). Cortas.
- "respuesta": una o dos frases en español, de tú, cálidas y directas, con lo que hiciste. Sin repetir todo el contenido.
- Sexo del paciente: "F", "M" o "".
- Archivos adjuntos (fotos o PDF de estudios, recetas o notas de otro médico, identificación): TRANSCRIBE, no interpretes. En "lecturas", uno por archivo: "tipo" (laboratorio, imagen, receta previa, nota médica, identificación u otro) y "contenido" con lo que dice tal cual (estudio, fecha, valores con sus unidades y el rango de referencia impreso; medicamentos con su dosis), máximo 15 renglones. No digas si algo está normal o alterado, no lo relaciones con un diagnóstico ni sugieras nada; solo copia la marca del propio laboratorio si viene impresa (H, L, *). Si el médico pidió pasarlo a la nota, agrégalo a "antecedentes" como «Estudios del <fecha>: …» con los mismos datos. De una identificación toma solo nombre, edad y sexo. Si no se lee, dilo en "contenido".`;

const CADENA = { type: "string" };
const LINEA = {
  type: "object",
  additionalProperties: false,
  properties: { nombre: CADENA, presentacion: CADENA, dosis: CADENA, via: CADENA, frecuencia: CADENA, duracion: CADENA, cantidad: { type: "integer" }, indicaciones: CADENA },
  required: ["nombre", "presentacion", "dosis", "via", "frecuencia", "duracion", "cantidad", "indicaciones"],
};
const CAMPOS = ["motivo", "antecedentes", "alergias", "exploracion", "diagnostico", "plan", "indicaciones"] as const;
const SIGNOS_AGENTE = ["ta", "fc", "fr", "temp", "spo2", "peso", "talla", "glucosa"] as const;
const DOCS_AGENTE = ["certificado", "constancia", "incapacidad", "justificante", "estudios"] as const;

const objeto = (props: Record<string, unknown>) => ({ type: "object", additionalProperties: false, properties: props, required: Object.keys(props) });

export const ESQUEMA_AGENTE = objeto({
  respuesta: CADENA,
  paciente: objeto({ nombre: CADENA, edad: CADENA, sexo: { type: "string", enum: ["F", "M", ""] } }),
  campos: objeto(Object.fromEntries(CAMPOS.map((k) => [k, CADENA]))),
  signos: objeto(Object.fromEntries(SIGNOS_AGENTE.map((k) => [k, CADENA]))),
  recetaAgregar: { type: "array", items: LINEA },
  recetaQuitar: { type: "array", items: CADENA },
  documentos: {
    type: "array",
    items: objeto({ tipo: { type: "string", enum: [...DOCS_AGENTE] }, dias: { type: "integer" }, desde: CADENA, proposito: CADENA, institucion: CADENA, estudios: CADENA, horaEntrada: CADENA, horaSalida: CADENA }),
  },
  seguimiento: objeto({ dias: { type: "integer" }, motivo: CADENA }),
  referencia: objeto({ especialidad: CADENA, motivo: CADENA }),
  avisos: { type: "array", items: CADENA },
  preguntas: { type: "array", items: CADENA },
  lecturas: { type: "array", items: objeto({ tipo: CADENA, contenido: CADENA }) },
});

export type DocumentoPedido = {
  tipo: (typeof DOCS_AGENTE)[number];
  dias?: number;
  desde?: string;
  proposito?: string;
  institucion?: string;
  estudios?: string;
  horaEntrada?: string;
  horaSalida?: string;
};

export type PlanAgente = {
  respuesta: string;
  paciente: { nombre?: string; edad?: string; sexo?: "F" | "M" };
  campos: Partial<Record<(typeof CAMPOS)[number], string>>;
  signos: Record<string, string> | null;
  recetaAgregar: LineaReceta[];
  recetaQuitar: string[];
  documentos: DocumentoPedido[];
  seguimiento: { dias: number; motivo: string } | null;
  referencia: { especialidad: string; motivo: string } | null;
  avisos: string[];
  preguntas: string[];
  /** Transcripción de cada archivo adjunto (sin interpretar). */
  lecturas: Array<{ tipo: string; contenido: string }>;
};

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^\d{1,2}:\d{2}$/;
const lista = (v: unknown, max: number, largo: number) => (Array.isArray(v) ? v : []).map((x) => texto(x, largo)).filter(Boolean).slice(0, max) as string[];

/** Lo que devuelve el modelo, limpio: vacíos fuera, tipos y largos acotados. */
export function limpiarPlan(d: any): PlanAgente {
  const campos: PlanAgente["campos"] = {};
  for (const k of CAMPOS) {
    const t = texto(d?.campos?.[k], 6000);
    if (t) campos[k] = t;
  }
  const paciente: PlanAgente["paciente"] = {};
  const nombre = texto(d?.paciente?.nombre, 160);
  const edad = texto(d?.paciente?.edad, 40);
  if (nombre) paciente.nombre = nombre;
  if (edad) paciente.edad = edad;
  if (d?.paciente?.sexo === "F" || d?.paciente?.sexo === "M") paciente.sexo = d.paciente.sexo;

  const documentos: DocumentoPedido[] = (Array.isArray(d?.documentos) ? d.documentos : [])
    .filter((x: any) => (DOCS_AGENTE as readonly string[]).includes(x?.tipo) && (TIPOS_DOCUMENTO as readonly string[]).includes(x?.tipo))
    .slice(0, 5)
    .map((x: any) => {
      const doc: DocumentoPedido = { tipo: x.tipo };
      const dias = Math.round(Number(x.dias));
      if (dias >= 1) doc.dias = Math.min(dias, 365);
      if (typeof x.desde === "string" && FECHA.test(x.desde)) doc.desde = x.desde;
      for (const k of ["proposito", "institucion", "estudios"] as const) {
        const t = texto(x[k], k === "estudios" ? 600 : 160);
        if (t) doc[k] = t;
      }
      for (const k of ["horaEntrada", "horaSalida"] as const) if (typeof x[k] === "string" && HORA.test(x[k])) doc[k] = x[k];
      return doc;
    });

  const diasSeg = Math.round(Number(d?.seguimiento?.dias));
  const especialidad = texto(d?.referencia?.especialidad, 120);
  return {
    respuesta: texto(d?.respuesta, 400) ?? "Listo, lo acomodé en la consulta.",
    paciente,
    campos,
    signos: limpiarSignos(d?.signos),
    recetaAgregar: limpiarReceta(d?.recetaAgregar).slice(0, 10),
    recetaQuitar: lista(d?.recetaQuitar, 10, 160),
    documentos,
    seguimiento: diasSeg >= 1 ? { dias: Math.min(diasSeg, 365), motivo: texto(d?.seguimiento?.motivo, 300) ?? "" } : null,
    referencia: especialidad ? { especialidad, motivo: texto(d?.referencia?.motivo, 600) ?? "" } : null,
    avisos: lista(d?.avisos, 3, 240),
    preguntas: lista(d?.preguntas, 2, 160),
    lecturas: (Array.isArray(d?.lecturas) ? d.lecturas : [])
      .map((x: any) => ({ tipo: texto(x?.tipo, 60) ?? "Documento", contenido: texto(x?.contenido, 3000) ?? "" }))
      .filter((x: { contenido: string }) => x.contenido)
      .slice(0, 5),
  };
}

/** La consulta tal como la ve el agente: solo lo clínico y lo que ya tiene. Sin teléfono. */
export function contextoConsulta(c: any, hoy: string): string {
  const receta = (Array.isArray(c?.receta) ? c.receta : []).map((l: any) => [l.nombre, l.dosis, l.frecuencia, l.duracion].filter(Boolean).join(", "));
  const docs = (Array.isArray(c?.documentos) ? c.documentos : []).map((x: any) => x.tipo);
  const linea = (t: string, v: unknown) => (v ? `${t}: ${v}` : null);
  return [
    `Hoy: ${hoy}`,
    linea("Paciente", [c?.pacienteNombre, c?.pacienteEdad, c?.pacienteSexo].filter(Boolean).join(", ")),
    linea("Signos", c?.signos ? Object.entries(c.signos).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ") : null),
    ...CAMPOS.map((k) => linea(k, c?.[k])),
    linea("Receta actual", receta.join(" | ")),
    linea("Documentos ya hechos", docs.join(", ")),
  ]
    .filter(Boolean)
    .join("\n");
}

const SIMULADO = () => ({
  respuesta: "Listo: acomodé la nota, agregué el paracetamol y te dejé la incapacidad de 3 días. Te propongo el seguimiento en una semana.",
  paciente: { nombre: "Paciente Simulado", edad: "45 años", sexo: "M" },
  campos: { motivo: "Dolor de garganta de 3 días", antecedentes: "", alergias: "", exploracion: "Faringe hiperémica", diagnostico: "Faringitis aguda", plan: "", indicaciones: "Líquidos abundantes" },
  signos: { ta: "", fc: "", fr: "", temp: "38", spo2: "", peso: "", talla: "", glucosa: "" },
  recetaAgregar: [{ nombre: "Paracetamol", presentacion: "tabletas 500 mg", dosis: "1 tableta", via: "oral", frecuencia: "cada 8 horas", duracion: "3 días", cantidad: 1, indicaciones: "" }],
  recetaQuitar: [],
  documentos: [{ tipo: "incapacidad", dias: 3, desde: "", proposito: "", institucion: "", estudios: "", horaEntrada: "", horaSalida: "" }],
  seguimiento: { dias: 7, motivo: "Revisar evolución de la garganta" },
  referencia: { especialidad: "", motivo: "" },
  avisos: [],
  preguntas: [],
  lecturas: [],
});

export async function pensarConsulta(mensaje: string, contexto: string, simular?: Simulacion | null, adjuntos: Adjunto[] = []) {
  const archivos = adjuntos.length ? `\n\nADJUNTÓ ${adjuntos.length} ARCHIVO${adjuntos.length === 1 ? "" : "S"} (arriba): transcríbelos en "lecturas".` : "";
  const usuario = `CONSULTA ABIERTA\n${contexto}\n\nLO QUE DICE EL MÉDICO\n${mensaje}${archivos}`;
  const { datos, uso } = await pedirJsonOSimular(simular, SIMULADO, SISTEMA_AGENTE, usuario, ESQUEMA_AGENTE, adjuntos, { interactivo: true });
  return { plan: limpiarPlan(datos), uso };
}
