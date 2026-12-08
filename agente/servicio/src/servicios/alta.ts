/**
 * Alta de pacientes desde el chat ("quiero dar de alta a Juan Prueba,
 * 6561112233, viene por WhatsApp para hernia").
 *
 * NO crea nada: primero busca duplicados por teléfono y por nombre. Si hay
 * coincidencias, las devuelve (folio, nombre de pila, últimos 4 dígitos) para
 * que el asistente pregunte. Si no las hay, o el usuario confirma que es un
 * paciente nuevo, emite una propuesta "crear_caso" firmada que solo se aplica
 * con el botón Aprobar (mismo camino que el alta de la importación de WhatsApp).
 *
 * Privacidad: el nombre completo y el teléfono viajan solo en la propuesta
 * firmada (a la interfaz). Al modelo vuelve lo mínimo para confirmar: nombre de
 * pila y últimos 4 dígitos.
 */

import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { buscarCasos } from "./casos.ts";
import { resolverServicioMedico } from "./catalogo.ts";
import { diaJuarez } from "./claves.ts";
import { nombreDePila, terminacionTelefono } from "./privacidad.ts";
import { emitirAccion } from "./propuestas.ts";

export const CANALES = ["whatsapp", "web", "phone", "in_person"] as const;
const ETIQUETA_CANAL: Record<(typeof CANALES)[number], string> = {
  whatsapp: "WhatsApp",
  web: "Página web",
  phone: "Llamada",
  in_person: "En persona",
};

export const esquemaAlta = z
  .object({
    nombre: z.string().trim().min(3).max(120).describe("Nombre completo del paciente"),
    telefono: z.string().trim().min(7).max(30).optional().describe("Con lada. Si falta, se usa el del mensaje entrante de WhatsApp que se está atendiendo"),
    canal: z.enum(CANALES).describe("whatsapp, web, phone (llamada) o in_person"),
    servicio: z.string().trim().min(2).max(120).describe("Procedimiento o especialidad que busca, p. ej. \"hernia\""),
    siguientePaso: z.string().trim().min(3).max(300).optional(),
    confirmarNuevo: z
      .boolean()
      .optional()
      .describe("true solo si el usuario ya vio los casos parecidos y confirmó que es un paciente nuevo"),
  })
  .strict();

const SIGUIENTE_PASO_POR_DEFECTO = "Contactar al paciente para agendar valoración";

/** Línea de WhatsApp de consultas (10 dígitos), para `source` de los casos que entran por ella. */
export const lineaConsultas = () => (process.env.AGENTE_LINEA_WHATSAPP ?? "6568612147").replace(/\D/g, "").slice(-10);

type Coincidencia = { folio: string | null; nombrePila: string; nombre?: string; etapa: string; telefonoTermina: string | null; coincidePor: string[] };

async function posiblesDuplicados(ctx: Contexto, nombre: string, telefono: string): Promise<Coincidencia[]> {
  const porFolio = new Map<string, Coincidencia>();
  const anotar = (r: any, motivo: string) => {
    for (const c of r.resultados ?? []) {
      const clave = c.documentId;
      const previa = porFolio.get(clave);
      if (previa) previa.coincidePor.push(motivo);
      else porFolio.set(clave, { folio: c.folio, nombrePila: c.nombrePila, ...(c.nombre ? { nombre: c.nombre } : {}), etapa: c.etapa, telefonoTermina: c.telefonoTermina, coincidePor: [motivo] });
    }
  };
  anotar(await buscarCasos(ctx, { telefono }), "teléfono");
  anotar(await buscarCasos(ctx, { nombre }), "nombre");
  return [...porFolio.values()];
}

export async function proponerAltaCaso(ctx: Contexto, entrada: z.input<typeof esquemaAlta>) {
  const e = esquemaAlta.parse(entrada);
  // En el triage de WhatsApp el teléfono no pasa por el modelo: viene del mensaje entrante.
  const telefono = e.telefono ?? ctx.entrante?.telefono ?? "";
  if (!telefono) throw new ErrorDeNegocio("VALIDATION", "Falta el teléfono del paciente (con lada).");
  const digitos = telefono.replace(/\D/g, "");
  if (digitos.length < 10) throw new ErrorDeNegocio("VALIDATION", "El teléfono debe tener al menos 10 dígitos (con lada).");

  const duplicados = await posiblesDuplicados(ctx, e.nombre, digitos);
  if (duplicados.length && !e.confirmarNuevo) {
    return {
      estado: "posibles_duplicados",
      coincidencias: duplicados,
      instruccion:
        "No se propuso el alta. Muestra estas coincidencias al usuario y pregúntale si el paciente es alguno de ellos. Solo si confirma que es un paciente nuevo, vuelve a llamar con confirmarNuevo=true.",
    };
  }

  const servicioMedico = await resolverServicioMedico(ctx, e.servicio);
  const siguientePaso = e.siguientePaso ?? SIGUIENTE_PASO_POR_DEFECTO;
  const servicioTexto = servicioMedico?.nombre ?? e.servicio;
  const hoy = diaJuarez(ctx.ahora());

  const propuesta = emitirAccion(ctx, {
    k: "crear_caso",
    titulo: "Dar de alta paciente",
    casoDocumentId: null,
    folio: null,
    nota: `Alta desde el asistente: ${nombreDePila(e.nombre)}, interés en ${servicioTexto}, por ${ETIQUETA_CANAL[e.canal]}.`,
    cambios: [
      { campo: "Nombre", actual: null, propuesto: e.nombre },
      { campo: "Teléfono", actual: null, propuesto: telefono },
      { campo: "Canal", actual: null, propuesto: ETIQUETA_CANAL[e.canal] },
      { campo: "Servicio", actual: null, propuesto: servicioMedico ? servicioMedico.nombre : `${e.servicio} (sin ligar al catálogo)` },
      { campo: "Siguiente paso", actual: null, propuesto: siguientePaso },
      ...(duplicados.length
        ? [{ campo: "Aviso", actual: null, propuesto: `Hay ${duplicados.length} caso(s) parecido(s); confirmaste que es un paciente nuevo.` }]
        : []),
    ],
    datos: {
      fullName: e.nombre,
      phone: telefono,
      channel: e.canal,
      // Línea por la que entró (LINEA_WHATSAPP.md): solo si es un mensaje entrante de WhatsApp.
      ...(ctx.entrante && e.canal === "whatsapp" ? { source: `whatsapp:${lineaConsultas()}` } : {}),
      estado: "new",
      nextAction: siguientePaso,
      nextActionDue: hoy,
      internalNotes: `Alta desde el asistente. Interés: ${e.servicio}.`,
      ...(servicioMedico ? { medical_service: { connect: [servicioMedico.documentId] } } : {}),
      // No va a Strapi como campo del caso: solo marca el origen en la bitácora.
      origenAlta: "asistente",
    },
  });

  return {
    estado: "pendiente_de_aprobacion",
    propuestaId: propuesta.propuestaId,
    paciente: { nombrePila: nombreDePila(e.nombre), telefonoTermina: terminacionTelefono(telefono) },
    canal: e.canal,
    servicio: servicioTexto,
    ligadoAlCatalogo: Boolean(servicioMedico),
    siguientePaso,
    instruccion: "No se creó nada. Pide al usuario que revise la tarjeta y apruebe el alta con el botón Aprobar.",
  };
}
