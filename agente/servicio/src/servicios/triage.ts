/**
 * Triage de WhatsApp (pestaña WhatsApp del asistente).
 *
 * Decisión del Product Owner (30-nov-2026): ninguna línea se conecta directo a
 * un bot. Una persona pega el mensaje que llegó; el asistente lo clasifica,
 * busca horarios reales y deja la respuesta lista para que esa persona la
 * envíe. El asistente nunca le escribe al contacto ni lo presiona: no hay
 * recordatorios automáticos.
 *
 * Capas:
 * 1. `revisarMensaje` (determinista, sin modelo): síntomas o urgencia, queja,
 *    precio o convenio y temas clínicos detienen el triage. El servidor escala
 *    solo, antes de llamar al modelo (servidor.ts), con un resumen sin texto
 *    clínico.
 * 2. Horarios: solo los que devuelve `buscarHorarios` (Google Calendar,
 *    verificados contra lo ocupado) o los que la persona leyó en Doctoralia o
 *    le dio el médico por WhatsApp. `proponerRespuestaWhatsapp` arma el texto
 *    con esos horarios; el modelo no los escribe.
 * 3. La cita se crea solo con el botón Aprobar (propuesta firmada, k "cita").
 */

import crypto from "node:crypto";
import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { googleConfigurado } from "./google.ts";
import { ocupados } from "./calendario.ts";
import { huecosLibres, leerHorario, sumarDiasFecha, fechaLocal, instanteLocal, textoHorario } from "./horarios.ts";
import { buscarCasos, esquemaReferencia, obtenerCaso } from "./casos.ts";
import { claveOperacion, diaJuarez } from "./claves.ts";
import { nombreDePila, terminacionTelefono } from "./privacidad.ts";
import { emitirAccion } from "./propuestas.ts";
import { sinAcentos } from "./texto.ts";

// ── Tarjetas para la interfaz (las arma el servidor, no el modelo) ─────────

export type Tarjeta =
  | {
      tipo: "respuesta_whatsapp";
      id: string;
      para: string | null;
      telefono: string | null;
      enlace: string | null;
      texto: string;
      doctor: string;
      origenHorarios: "google" | "doctoralia" | "whatsapp";
      casoDocumentId: string | null;
      folio: string | null;
    }
  | { tipo: "mensaje_medico"; id: string; doctor: string; enlace: string | null; texto: string }
  | {
      tipo: "escalado";
      id: string;
      destino: string | null;
      disponible: boolean | null;
      enlace: string | null;
      resumen: string;
      motivo: string;
      folio: string | null;
      casoDocumentId: string | null;
      automatico: boolean;
    }
  /** Tarea que alguien le dejó a otra persona: botón para avisarle por WhatsApp. */
  | { tipo: "aviso_tarea"; id: string; para: string; enlace: string | null; texto: string; folio: string | null; casoDocumentId: string | null };

function emitir(ctx: Contexto, t: Tarjeta) {
  (ctx.tarjetas ??= []).push(t);
  return t;
}

const idTarjeta = (prefijo: string) => `${prefijo}-${crypto.randomBytes(5).toString("hex")}`;

/** Teléfono → número para wa.me (52 + 10 dígitos en México; +1 se respeta). Null si no se puede. */
export function numeroWhatsapp(telefono: unknown): string | null {
  const d = typeof telefono === "string" ? telefono.replace(/\D/g, "") : "";
  if (d.length === 10) return `52${d}`;
  if (d.length === 12 && d.startsWith("52")) return d;
  if (d.length === 13 && d.startsWith("521")) return `52${d.slice(3)}`;
  if (d.length === 11 && d.startsWith("1")) return d;
  return null;
}

export const enlaceWhatsapp = (telefono: unknown, texto: string) => {
  const n = numeroWhatsapp(telefono);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : null;
};

// ── 1. Revisión determinista del mensaje ───────────────────────────────────

export type Alarma = "sintomas" | "queja" | "precio" | "clinico";

const ALARMAS: Record<Alarma, { motivo: string; patrones: RegExp[] }> = {
  sintomas: {
    motivo: "describe síntomas o una posible urgencia",
    patrones: [
      /\bdolor|\bduele|\bdolid|\bsangr|\bhemorrag|\bfiebre|\bcalentura|\bvomit|\bnause|\bmare[oa]|\bdesmay|\bhinchad|\binflamad|\binfecci|\bpus\b|\bherida|\bpunto[s]? (?:abierto|suelto)|\bfalta de aire|\bno puedo respirar|\bahog|\bconvulsi|\binconscien|\bpecho\b|\bpalpitaci|\bpresion (?:alta|baja)|\burgen|\bemergencia|\b911\b|\bgrave\b|\bme siento mal|\bsintoma/,
    ],
  },
  clinico: {
    motivo: "hace una pregunta clínica (resultados, medicamentos o diagnóstico)",
    patrones: [/\bresultado|\bdiagnostic|\bque tengo\b|\bes normal\b|\bdosis\b|\bque (?:me )?tomo\b|\bpuedo tomar|\bmedicament(?:o|os) (?:para|me)|\bme recet|\bcontraindic|\bembaraz|\bme salio\b|\bme operaron|\bdespues de (?:la )?(?:cirugia|operacion)/],
  },
  queja: {
    motivo: "presenta una queja o está molesto",
    patrones: [/\bqueja|\bmolest[oa]\b|\bpesim|\bmal servicio|\breclam|\bnadie (?:me )?(?:contesta|responde)|\bestafa|\bfraude|\bdemanda|\babogad|\bprofeco|\breembols|\bdevolu|\binaceptable|\bindignad|\bme (?:cobraron|cobran) de mas/],
  },
  precio: {
    motivo: "pide un precio, descuento o convenio que debe autorizar una persona",
    patrones: [/\bdescuento|\bconvenio|\baseguradora|\bseguro (?:medico|de gastos)|\bgastos medicos|\bmas barat|\brebaja|\bmeses sin intereses|\ba (?:meses|plazos)|\bplan de pagos|\bcredito\b|\bfactura/],
  },
};

const FARMACIA = /\bfarmacia|\bpastilla|\btableta|\bcapsula|\bjarabe|\bampolleta|\bampula|\bgotas\b|\bpomada|\bungüento|\bunguento|\bcrema\b|\binyeccion|\b\d+\s?mg\b|\bmedicina[s]?\b|\bsurt(?:en|ir)\b|\btienen (?:el|la|los|las)\b/;
const CONSULTA = /\bconsulta|\bcita\b|\bagendar|\bagenda\b|\bvaloraci|\bdoctor|\bdoctora|\bdr\.?\b|\bdra\.?\b|\bmedico|\bespecialista|\bhorario|\bdisponib|\bcirujan|\bpediatr|\bginecolog|\btraumatolog|\bortoped|\bcardiolog|\bdermatolog|\burolog|\bgastro|\bneurolog|\boftalmolog|\botorrino|\binternista|\bmedicina general/;

export type Revision = { alarmas: Array<{ tipo: Alarma; motivo: string }>; farmacia: boolean; consulta: boolean };

export function revisarMensaje(texto: string): Revision {
  const t = sinAcentos(texto);
  const alarmas = (Object.entries(ALARMAS) as Array<[Alarma, (typeof ALARMAS)[Alarma]]>)
    .filter(([, a]) => a.patrones.some((p) => p.test(t)))
    .map(([tipo, a]) => ({ tipo, motivo: a.motivo }));
  return { alarmas, farmacia: FARMACIA.test(t), consulta: CONSULTA.test(t) };
}

export const esquemaEntrante = z
  .object({
    mensaje: z.string().trim().min(1).max(4000),
    telefono: z.string().trim().max(30).optional(),
    nombre: z.string().trim().max(80).optional(),
  })
  .strict();
export type Entrante = z.infer<typeof esquemaEntrante> & {
  revision: Revision;
  /** Casos con el teléfono del contacto (los busca el servidor): lo único que se puede leer o ligar en este mensaje (C5). */
  casos?: Array<{ documentId: string; folio: string | null }>;
};

// ── C5: mientras se atiende un mensaje del contacto ─────────────────────────
// El texto del contacto es externo: si trae instrucciones ("pon en el horario
// los casos del apellido X"), el modelo no debe poder escribir ni mandar al
// contacto nada que no salga de Strapi. El servidor limita las herramientas
// (HERRAMIENTAS_TRIAGE en mcp/herramientas.ts) y aquí se validan los campos
// que llegan al mensaje para el contacto.

/** En un mensaje entrante solo se lee o liga el caso de ese teléfono. */
export async function exigirCasoDelEntrante(ctx: Contexto, referencia: string | undefined) {
  if (!ctx.entrante || !referencia) return;
  if (!ctx.entrante.casos) {
    // Normalmente los deja el servidor (mensajeDeTriage); si no, se buscan por teléfono aquí.
    const tel = ctx.entrante.telefono ?? "";
    const r = tel.replace(/\D/g, "").length >= 4 ? await buscarCasos(ctx, { telefono: tel }) : { resultados: [] as any[] };
    ctx.entrante.casos = r.resultados.map((c: any) => ({ documentId: c.documentId, folio: c.folio ?? null }));
  }
  const ref = referencia.trim().toLowerCase();
  const ok = (ctx.entrante.casos ?? []).some((c) => c.documentId.toLowerCase() === ref || (c.folio ?? "").toLowerCase() === ref);
  if (!ok) throw new ErrorDeNegocio("FORBIDDEN", "Mientras atiendo un mensaje de WhatsApp solo puedo usar el caso de ese contacto.");
}

const MESES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic";
const DIA_SEMANA = "lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|lun|mar|mi[eé]|jue|vie|s[aá]b|dom|hoy|ma[nñ]ana|pasado ma[nñ]ana";
const HORA = "\\d{1,2}(?::\\d{2})?\\s*(?:a\\.?\\s?m\\.?|p\\.?\\s?m\\.?|hrs?\\.?|h)?";
/**
 * Un horario que dio la persona (Doctoralia o el médico): día y/o fecha y una
 * hora, nada más. Sin nombres, folios, teléfonos ni texto libre.
 */
export const HORARIO_MANUAL = new RegExp(
  `^(?:(?:${DIA_SEMANA})\\.?)?(?:,?\\s*(?:\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?|\\d{1,2}\\s+de\\s+(?:${MESES})|\\d{1,2}\\s+(?:${MESES})\\.?))?,?\\s*(?:a\\s+las?\\s+)?${HORA}(?:\\s*(?:-|a)\\s*${HORA})?$`,
  "i",
);

export function validarHorarioManual(texto: string): string {
  const t = texto.trim().replace(/\s+/g, " ");
  const tieneDia = new RegExp(`^(?:${DIA_SEMANA})\\b|\\d{1,2}[/-]\\d{1,2}|\\d{1,2}\\s+(?:de\\s+)?(?:${MESES})`, "i").test(t);
  if (!tieneDia || !HORARIO_MANUAL.test(t)) {
    throw new ErrorDeNegocio("VALIDATION", `«${t.slice(0, 40)}» no es un horario. Usa día o fecha y hora (p. ej. "martes 9 de diciembre, 10:30"), tal como lo dio la persona.`);
  }
  return t;
}

/** Nombre para el saludo: una o dos palabras, solo letras. */
const NOMBRE_SALUDO = /^[\p{L}' -]{2,40}$/u;
const comparable = (t: string) => sinAcentos(t).toLowerCase().replace(/^(dra?|doctora?)\.?\s+/, "").trim();

/** Resumen para la persona que retoma: quién es, qué pidió y qué se resolvió. Sin texto clínico. */
export function resumenAutomatico(e: { nombre?: string; telefono?: string; folio: string | null; motivos: string[] }) {
  const quien = [nombreDePila(e.nombre ?? "") || "Contacto sin nombre", terminacionTelefono(e.telefono) ? `(…${terminacionTelefono(e.telefono)})` : null, e.folio]
    .filter(Boolean)
    .join(" ");
  return `${quien} escribió por WhatsApp: ${e.motivos.join("; ")}. El asistente no le respondió; necesita a una persona.`;
}

// ── 2. Horarios ─────────────────────────────────────────────────────────────

// Cada esquema tiene su forma base (la que se registra en el MCP, que pide un
// objeto plano) y la validación completa con las reglas cruzadas.
export const formaBuscarHorarios = z
  .object({
    especialidad: z.string().trim().min(2).max(80).optional(),
    doctor: z.string().trim().min(2).max(80).optional(),
    dias: z.number().int().min(1).max(21).optional(),
  })
  .strict();
export const esquemaBuscarHorarios = formaBuscarHorarios.refine((e) => e.especialidad || e.doctor, "Indica la especialidad o el médico.");

type HorarioVerificado = { doctor: string; doctorNombre: string; especialidad: string; inicio: string; fin: string; texto: string };

/** `duracion` y `caso` vienen vacíos según de dónde es la cita: ver `citas-apartadas.ts` en Strapi. */
type Apartada = { inicio: string; duracion?: number | null; folio: string | null; caso: string | null; desdeLaPagina: boolean; confirmada: boolean };

/**
 * Citas ya apartadas del médico (21-dic-2026): las de la página de la farmacia (en el
 * caso) y las del perfil del doctor (colección `cita`); no están en Google ni en Doctoralia. null = no se pudo leer
 * (Strapi sin la ruta o caído): quien llama avisa en vez de dar por libre la hora.
 */
async function citasApartadas(ctx: Contexto, doctor: string | null, desde: Date, hasta: Date): Promise<Apartada[] | null> {
  if (!doctor) return [];
  try {
    const r = await ctx.strapi.get("/operacion/citas/apartadas", { doctor, desde: desde.toISOString(), hasta: hasta.toISOString() });
    return Array.isArray(r?.data) ? r.data : [];
  } catch {
    return null;
  }
}

/** ¿[inicio, fin) se encima con alguna apartada? Sin duración propia, dura lo mismo que la consulta del médico. */
export function choqueConApartadas(inicio: Date, fin: Date, apartadas: Apartada[], duracionMin: number, sinCaso?: string): Apartada | null {
  return (
    apartadas.find((a) => {
      if (sinCaso && a.caso === sinCaso) return false;
      const t = new Date(a.inicio).getTime();
      return t < fin.getTime() && t + (a.duracion ?? duracionMin) * 60_000 > inicio.getTime();
    }) ?? null
  );
}

const textoApartada = (a: Apartada) =>
  `${textoHorario(new Date(a.inicio))}${a.folio ? ` (${a.folio}` : " ("}${a.desdeLaPagina ? ", desde la página" : ""}${a.confirmada ? ", confirmada" : ""})`;

const AVISO_SIN_APARTADAS = "No pude revisar las citas apartadas en Lymbika: confirma que la hora siga libre antes de ofrecerla.";

/** Doctoralia o WhatsApp: las horas ya apartadas en Lymbika, para no ofrecerlas aunque allá se vean libres. */
async function apartadasParaOfrecer(ctx: Contexto, doctor: string | null, ahora: Date, dias: number) {
  const hasta = instanteLocal(sumarDiasFecha(fechaLocal(ahora), dias), "00:00");
  const apartadas = await citasApartadas(ctx, doctor, ahora, hasta);
  if (apartadas === null) return { avisoApartadas: AVISO_SIN_APARTADAS };
  if (!apartadas.length) return {};
  return {
    citasApartadas: apartadas.slice(0, 20).map(textoApartada),
    avisoApartadas: "Estas horas ya están apartadas en Lymbika (página de la farmacia, perfil del doctor o el equipo): no las ofrezcas aunque se vean libres en su agenda.",
  };
}

export async function buscarHorarios(ctx: Contexto, entrada: z.input<typeof esquemaBuscarHorarios>) {
  const e = esquemaBuscarHorarios.parse(entrada);
  const r = await ctx.strapi.get("/agendas", { ...(e.especialidad ? { especialidad: e.especialidad } : {}), ...(e.doctor ? { q: e.doctor } : {}) });
  const agendas: any[] = (r?.data ?? []).slice(0, 3);
  if (!agendas.length) {
    return {
      medicos: [],
      aviso: "No hay agenda capturada para esa especialidad o médico. No ofrezcas horarios: dile a la persona que confirme la agenda con el médico o que la capturen en el admin (Asistente: contacto de agenda).",
      fuente: r?.meta?.fuente ?? "Agendas de médicos (Strapi).",
    };
  }
  const ahora = ctx.ahora();
  const dias = e.dias ?? 7;
  const medicos = [];
  for (const a of agendas) {
    const base = { doctor: a.doctor?.documentId ?? null, nombre: a.doctor?.nombre ?? "Médico", especialidades: a.especialidades ?? [], tipo: a.tipo };
    const especialidad = e.especialidad ?? base.especialidades[0] ?? "consulta";
    if (a.tipo === "google") {
      if (!googleConfigurado()) {
        medicos.push({ ...base, verificados: false, aviso: "Google Calendar no está conectado todavía: no puedo verificar horarios. Pide a la persona que revise la agenda del médico." });
        continue;
      }
      if (!a.calendarioId) {
        medicos.push({ ...base, verificados: false, aviso: "Su agenda es de Google pero falta el calendario en el admin (Asistente: contacto de agenda)." });
        continue;
      }
      const horario = leerHorario(a.horario);
      let avisoApartadas: string | null = null;
      if (!Object.keys(horario).length) {
        medicos.push({ ...base, verificados: false, aviso: "Falta su horario de consulta en el admin (Asistente: contacto de agenda): no calculo huecos sin él." });
        continue;
      }
      const hasta = instanteLocal(sumarDiasFecha(fechaLocal(ahora), dias), "00:00");
      let libres;
      try {
        const ocupado = await ocupados(a.calendarioId, ahora, hasta);
        // Las citas de la página no están en Google: se suman a lo ocupado.
        const apartadas = await citasApartadas(ctx, base.doctor, ahora, hasta);
        if (apartadas === null) avisoApartadas = AVISO_SIN_APARTADAS;
        const dur = (a.duracionMin ?? 30) * 60_000;
        for (const ap of apartadas ?? []) ocupado.push({ inicio: new Date(ap.inicio), fin: new Date(new Date(ap.inicio).getTime() + (ap.duracion ? ap.duracion * 60_000 : dur)) });
        libres = huecosLibres({ horario, duracionMin: a.duracionMin ?? 30, ocupados: ocupado, desde: ahora, dias, cantidad: 3 });
      } catch (err) {
        if (!(err instanceof ErrorDeNegocio)) throw err;
        medicos.push({ ...base, verificados: false, aviso: err.message });
        continue;
      }
      const horarios = libres.map((h) => {
        const id = `H-${crypto.randomBytes(4).toString("hex")}`;
        const v: HorarioVerificado = { doctor: base.doctor, doctorNombre: base.nombre, especialidad, inicio: h.inicio.toISOString(), fin: h.fin.toISOString(), texto: textoHorario(h.inicio) };
        (ctx.horarios ??= new Map()).set(id, v);
        return { id, texto: v.texto, inicio: v.inicio };
      });
      medicos.push({
        ...base,
        verificados: true,
        horarios,
        ...(horarios.length ? {} : { aviso: `Sin huecos libres en los próximos ${dias} días.` }),
        ...(avisoApartadas ? { avisoApartadas } : {}),
      });
    } else if (a.tipo === "doctoralia") {
      medicos.push({
        ...base,
        ...(await apartadasParaOfrecer(ctx, base.doctor, ahora, dias)),
        verificados: false,
        enlace: a.enlaceDoctoralia ?? null,
        instruccion: "Su agenda está en Doctoralia (sin acceso directo). Pide a la persona que abra el enlace y te pegue 2 o 3 horarios libres; luego usa proponer_respuesta_whatsapp con horariosManuales.",
      });
    } else {
      medicos.push({
        ...base,
        ...(await apartadasParaOfrecer(ctx, base.doctor, ahora, dias)),
        verificados: false,
        instruccion: "Este médico acuerda su agenda por WhatsApp. Usa pedir_agenda_medico para preparar el mensaje al médico; cuando la persona te pase los horarios que dio, usa proponer_respuesta_whatsapp con horariosManuales.",
      });
    }
  }
  return { medicos, fuente: "Agendas de médicos (Strapi), Google Calendar (libre/ocupado) y citas apartadas en Lymbika (página de la farmacia, perfil del doctor y equipo)." };
}

// ── Respuesta para el contacto ──────────────────────────────────────────────

export const formaRespuesta = z
  .object({
    telefono: z.string().trim().max(30).optional(),
    nombre: z.string().trim().max(80).optional(),
    caso: esquemaReferencia.optional(),
    doctor: z.string().trim().min(2).max(80),
    especialidad: z.string().trim().min(2).max(80),
    horarios: z.array(z.string().regex(/^H-[a-f0-9]{8}$/)).min(1).max(3).optional(),
    horariosManuales: z.array(z.string().trim().min(3).max(60)).min(1).max(3).optional(),
    origen: z.enum(["doctoralia", "whatsapp"]).optional(),
  })
  .strict();
export const esquemaRespuesta = formaRespuesta
  .refine((e) => Boolean(e.horarios) !== Boolean(e.horariosManuales), "Usa horarios (ids de buscar_horarios) o horariosManuales (los que dio la persona), no ambos.")
  .refine((e) => !e.horariosManuales || e.origen, "Con horariosManuales indica el origen: doctoralia o whatsapp.");

export function textoRespuesta(o: { nombre?: string; especialidad: string; doctor: string; horarios: string[] }) {
  const hola = nombreDePila(o.nombre ?? "") ? `¡Hola ${nombreDePila(o.nombre ?? "")}!` : "¡Hola!";
  return [
    `${hola} 😊 Gracias por escribir a Lymbika.`,
    `Para tu consulta de ${o.especialidad.toLowerCase()} con ${o.doctor} tengo estos horarios disponibles:`,
    ...o.horarios.map((h) => `• ${h}`),
    "¿Cuál te acomoda? Si ninguno te queda, dime qué día te funciona mejor y lo buscamos.",
  ].join("\n");
}

export async function proponerRespuestaWhatsapp(ctx: Contexto, entrada: z.input<typeof esquemaRespuesta>) {
  if (ctx.entrante?.revision.alarmas.length) {
    throw new ErrorDeNegocio("FORBIDDEN", "Este mensaje necesita a una persona (ya se escaló). No se prepara respuesta automática.");
  }
  const e = esquemaRespuesta.parse(entrada);
  await exigirCasoDelEntrante(ctx, e.caso);
  let horarios: string[];
  let doctor: string;
  let especialidad: string;
  let origen: "google" | "doctoralia" | "whatsapp";
  if (e.horarios) {
    const verificados = e.horarios.map((id) => ctx.horarios?.get(id));
    if (verificados.some((v) => !v)) {
      throw new ErrorDeNegocio("VALIDATION", "Solo puedo ofrecer horarios que acabo de verificar con buscar_horarios en esta misma conversación. Vuelve a buscarlos.");
    }
    const medicos = new Set(verificados.map((v) => v!.doctorNombre));
    if (medicos.size !== 1) throw new ErrorDeNegocio("VALIDATION", "Ofrece horarios de un solo médico por respuesta.");
    doctor = verificados[0]!.doctorNombre;
    especialidad = verificados[0]!.especialidad;
    horarios = verificados.map((v) => v!.texto);
    origen = "google";
  } else {
    // C5: médico y especialidad salen de su agenda en Strapi; los horarios, con formato de horario.
    horarios = e.horariosManuales!.map(validarHorarioManual);
    origen = e.origen!;
    const r = await ctx.strapi.get("/agendas", { q: e.doctor });
    const buscado = comparable(e.doctor);
    const agendas: any[] = r?.data ?? [];
    const a =
      agendas.find((x) => x.tipo === origen && comparable(x.doctor?.nombre ?? "") === buscado) ??
      agendas.find((x) => x.tipo === origen && comparable(x.doctor?.nombre ?? "").includes(buscado));
    if (!a?.doctor?.nombre) throw new ErrorDeNegocio("VALIDATION", "No encontré la agenda de ese médico en el sistema. Revisa el nombre con buscar_horarios.");
    doctor = a.doctor.nombre;
    const lista: string[] = Array.isArray(a.especialidades) ? a.especialidades : [];
    especialidad = lista.find((x) => comparable(x) === comparable(e.especialidad)) ?? lista[0] ?? "consulta";
  }
  const caso = e.caso ? await obtenerCaso(ctx, e.caso) : null;
  // C5: teléfono y nombre del contacto, del servidor (mensaje pegado o caso), no del modelo.
  const telefono = ctx.entrante?.telefono ?? caso?.phone ?? e.telefono;
  const nombre = caso?.fullName ?? ctx.entrante?.nombre ?? (e.nombre && NOMBRE_SALUDO.test(e.nombre) ? e.nombre : undefined);
  const texto = textoRespuesta({ nombre, especialidad, doctor, horarios });
  const t = emitir(ctx, {
    tipo: "respuesta_whatsapp",
    id: idTarjeta("R"),
    para: nombreDePila(nombre ?? "") || null,
    telefono: terminacionTelefono(telefono) ? `…${terminacionTelefono(telefono)}` : null,
    enlace: enlaceWhatsapp(telefono, texto),
    texto,
    doctor,
    origenHorarios: origen,
    casoDocumentId: caso?.documentId ?? null,
    folio: caso?.caseNumber ?? null,
  });
  return {
    tarjeta: t.id,
    texto,
    nota: "La interfaz muestra este mensaje con botones para copiarlo o abrirlo en WhatsApp; al usarlos, el contacto queda 'esperando respuesta'. No lo repitas completo en tu respuesta.",
  };
}

// ── Mensaje al médico (agenda por WhatsApp) ─────────────────────────────────

export const esquemaPedirAgenda = z
  .object({ doctor: z.string().trim().min(2).max(80), especialidad: z.string().trim().min(2).max(80).optional() })
  .strict();

export async function pedirAgendaMedico(ctx: Contexto, entrada: z.input<typeof esquemaPedirAgenda>) {
  const e = esquemaPedirAgenda.parse(entrada);
  const r = await ctx.strapi.get("/agendas", { q: e.doctor });
  const a = (r?.data ?? []).find((x: any) => x.tipo === "whatsapp") ?? (r?.data ?? [])[0];
  if (!a) throw new ErrorDeNegocio("NOT_FOUND", "No encontré la agenda de ese médico.");
  const texto = `Hola ${a.doctor?.nombre ?? ""}, le escribe ${ctx.usuario.nombre} de Lymbika. Tenemos un paciente que busca consulta${
    e.especialidad ? ` de ${e.especialidad.toLowerCase()}` : ""
  }. ¿Qué horarios tiene disponibles en los próximos días? Gracias.`.replace(/\s+/g, " ");
  const t = emitir(ctx, { tipo: "mensaje_medico", id: idTarjeta("M"), doctor: a.doctor?.nombre ?? "Médico", enlace: enlaceWhatsapp(a.whatsapp, texto), texto });
  return { tarjeta: t.id, conWhatsapp: Boolean(t.enlace), ...(t.enlace ? {} : { aviso: "El médico no tiene WhatsApp capturado en su agenda: la persona tendrá que copiar el mensaje." }) };
}

// ── 3. Cita (con aprobación) ────────────────────────────────────────────────

export const formaCita = z
  .object({
    caso: esquemaReferencia,
    horario: z.string().regex(/^H-[a-f0-9]{8}$/).optional(),
    doctor: z.string().trim().min(2).max(80).optional(),
    inicio: z.string().datetime({ offset: true }).optional(),
  })
  .strict();
export const esquemaCita = formaCita.refine((e) => e.horario || (e.doctor && e.inicio), "Usa horario (id de buscar_horarios) o doctor + inicio (fecha y hora ISO con zona).");


export async function proponerCita(ctx: Contexto, entrada: z.input<typeof esquemaCita>) {
  const e = esquemaCita.parse(entrada);
  const caso = await obtenerCaso(ctx, e.caso);
  let agenda: any;
  let inicio: Date;
  if (e.horario) {
    const v = ctx.horarios?.get(e.horario);
    if (!v) throw new ErrorDeNegocio("VALIDATION", "Ese horario no lo verifiqué en esta conversación: vuelve a buscar horarios.");
    agenda = ((await ctx.strapi.get("/agendas", { doctor: v.doctor }))?.data ?? [])[0];
    inicio = new Date(v.inicio);
  } else {
    const r = await ctx.strapi.get("/agendas", { q: e.doctor! });
    agenda = (r?.data ?? [])[0];
    inicio = new Date(e.inicio!);
  }
  if (!agenda?.doctor) throw new ErrorDeNegocio("NOT_FOUND", "No encontré la agenda de ese médico.");
  if (inicio.getTime() < ctx.ahora().getTime()) throw new ErrorDeNegocio("VALIDATION", "Ese horario ya pasó.");
  const fin = new Date(inicio.getTime() + (agenda.duracionMin ?? 30) * 60_000);
  // Las citas apartadas desde la página no están en Google ni en Doctoralia: se revisan aquí.
  const apartadas = await citasApartadas(ctx, agenda.doctor.documentId, new Date(inicio.getTime() - 4 * 3600_000), new Date(fin.getTime() + 4 * 3600_000));
  const choca = apartadas ? choqueConApartadas(inicio, fin, apartadas, agenda.duracionMin ?? 30, caso.documentId) : null;
  if (choca) {
    throw new ErrorDeNegocio("CONFLICT", `Esa hora ya está apartada: ${textoApartada(choca)}. Busca otra.`);
  }
  if (agenda.tipo === "google") {
    if (!agenda.calendarioId) throw new ErrorDeNegocio("VALIDATION", "Falta el calendario del médico en el admin.");
    const choque = await ocupados(agenda.calendarioId, inicio, fin);
    if (choque.length) throw new ErrorDeNegocio("CONFLICT", "Ese horario ya se ocupó en el calendario del médico. Busca otro.");
  }
  const texto = textoHorario(inicio);
  const donde = agenda.tipo === "google" ? "se crea en su Google Calendar" : agenda.tipo === "doctoralia" ? "ya agendada por ustedes en Doctoralia" : "acordada con el médico por WhatsApp";
  const ui = emitirAccion(ctx, {
    k: "cita",
    titulo: "Agendar consulta",
    casoDocumentId: caso.documentId,
    folio: caso.caseNumber ?? null,
    nota: `Consulta ${texto} con ${agenda.doctor.nombre} (${donde}).`,
    cambios: [
      { campo: "citaConsulta", actual: null, propuesto: inicio.toISOString() },
      { campo: "doctor", actual: null, propuesto: agenda.doctor.nombre },
      { campo: "estadoContacto", actual: null, propuesto: "agendado" },
    ],
    datos: {
      doctor: agenda.doctor.documentId,
      doctorNombre: agenda.doctor.nombre,
      tipoAgenda: agenda.tipo,
      calendarioId: agenda.tipo === "google" ? agenda.calendarioId : null,
      inicio: inicio.toISOString(),
      fin: fin.toISOString(),
      nombrePila: nombreDePila(caso.nombrePila ?? caso.fullName ?? ""),
      telefono4: terminacionTelefono(caso.phone) ?? null,
    },
  });
  return {
    status: "pending_approval",
    propuestaId: ui.propuestaId,
    horario: texto,
    doctor: agenda.doctor.nombre,
    agenda: agenda.tipo,
    ...(apartadas === null ? { aviso: AVISO_SIN_APARTADAS } : {}),
  };
}

// ── Estado del contacto ─────────────────────────────────────────────────────

/** Folio de una cita apartada en el perfil del doctor o en la página de una farmacia: no tiene caso. */
const FOLIO_CITA = /^CITA-\d{4}-\d{6}$/i;

export const esquemaMarcarContacto = z
  .object({
    caso: z
      .string()
      .trim()
      .max(64)
      .refine((v) => FOLIO_CITA.test(v) || esquemaReferencia.safeParse(v).success, "Usa el folio (LYM-… o CITA-…) o el documentId del caso."),
    estado: z.enum(["esperando_respuesta", "declino", "cita_confirmada"]),
  })
  .strict();

/** «Confirmo mi cita CITA-…» o «no podré ir»: cambia la cita. Quién puede y desde qué estado lo decide Strapi. */
async function marcarCita(ctx: Contexto, folio: string, estado: "esperando_respuesta" | "declino" | "cita_confirmada") {
  if (estado === "esperando_respuesta") throw new ErrorDeNegocio("VALIDATION", "Una cita solo se confirma o se cancela.");
  const cita = ((await ctx.strapi.get("/citas/panel", { folio }))?.data ?? [])[0];
  if (!cita) throw new ErrorDeNegocio("NOT_FOUND", "No encontré esa cita. Revisa el folio.");
  const final = estado === "declino" ? "cancelada" : "confirmada";
  if (cita.estado !== final) {
    await ctx.strapi.post(`/citas/panel/${cita.documentId}/estado`, {
      data: estado === "declino" ? { accion: "cancelar", motivo: "El paciente avisó por WhatsApp que no irá." } : { accion: "confirmar" },
    });
  }
  return { folio, cita: final, cuando: cita.cuando, doctor: cita.doctor?.nombre ?? null };
}

export async function marcarContacto(ctx: Contexto, entrada: z.input<typeof esquemaMarcarContacto>) {
  const e = esquemaMarcarContacto.parse(entrada);
  if (FOLIO_CITA.test(e.caso)) return marcarCita(ctx, e.caso.toUpperCase(), e.estado);
  const caso = await obtenerCaso(ctx, e.caso);
  // Cita apartada en la página de la farmacia: el paciente mandó «Confirmo mi cita» por WhatsApp.
  // No toca estadoContacto (sigue "agendado"); solo marca que el paciente la confirmó.
  if (e.estado === "cita_confirmada") {
    if (!caso.citaConsulta) throw new ErrorDeNegocio("VALIDATION", "Ese caso no tiene cita apartada.");
    await ctx.strapi.put(`/cases/${caso.documentId}`, { data: { citaConfirmada: true } });
    return { folio: caso.caseNumber ?? null, citaConfirmada: true };
  }
  await ctx.strapi.put(`/cases/${caso.documentId}`, { data: { estadoContacto: e.estado } });
  return { folio: caso.caseNumber ?? null, estadoContacto: e.estado };
}

// ── Escalar a una persona ───────────────────────────────────────────────────

export const esquemaEscalarContacto = z
  .object({
    caso: esquemaReferencia.optional(),
    motivo: z.string().trim().min(3).max(200),
    resumen: z.string().trim().min(10).max(600),
  })
  .strict();

/** Escala un contacto: tarea + aviso en el dashboard y tarjeta con el resumen para mandarlo por WhatsApp. */
export async function escalarContacto(ctx: Contexto, entrada: z.input<typeof esquemaEscalarContacto>, automatico = false) {
  let e = esquemaEscalarContacto.parse(entrada);
  if (!automatico) await exigirCasoDelEntrante(ctx, e.caso);
  const caso = e.caso ? await obtenerCaso(ctx, e.caso) : null;
  if (ctx.entrante && !automatico) {
    // C5: con un mensaje del contacto, el motivo y el resumen los arma el servidor (sin texto del modelo).
    const motivo = "Contacto de WhatsApp que el asistente no resolvió con certeza";
    e = { ...e, motivo, resumen: resumenAutomatico({ nombre: ctx.entrante.nombre, telefono: ctx.entrante.telefono, folio: caso?.caseNumber ?? null, motivos: [motivo] }) };
  }
  const opKey = claveOperacion("escalar", [ctx.usuario.id, "contacto", caso?.documentId ?? ctx.entrante?.telefono ?? null, e.motivo, diaJuarez(ctx.ahora())]);
  const r = await ctx.strapi.post("/operacion/escalar", { data: { tipo: "contacto", caso: caso?.documentId, motivo: e.motivo, opKey } });
  const destino = r?.data?.destino ?? null;
  const t = emitir(ctx, {
    tipo: "escalado",
    id: idTarjeta("E"),
    destino: destino?.nombre ?? null,
    disponible: destino?.disponible ?? null,
    enlace: destino?.whatsapp ? enlaceWhatsapp(destino.whatsapp, `Hola ${nombreDePila(destino.nombre)}, te paso un contacto de WhatsApp: ${e.resumen}`) : null,
    resumen: e.resumen,
    motivo: e.motivo,
    folio: r?.data?.folio ?? caso?.caseNumber ?? null,
    casoDocumentId: caso?.documentId ?? null,
    automatico,
  });
  return { tarea: r?.data?.tarea ?? null, destino: destino?.nombre ?? null, tarjeta: t.id };
}

/**
 * Mensaje entrante con alarma: se escala sin pasar por el modelo. Busca el
 * caso por teléfono (si hay uno solo, lo liga) y arma el resumen determinista.
 */
export async function escalarEntranteConAlarma(ctx: Contexto, entrante: Entrante) {
  let caso: { documentId: string; folio: string | null } | null = null;
  if (entrante.telefono && entrante.telefono.replace(/\D/g, "").length >= 4) {
    const r = await buscarCasos(ctx, { telefono: entrante.telefono });
    if (r.total === 1) caso = { documentId: r.resultados[0].documentId, folio: r.resultados[0].folio ?? null };
  }
  const motivos = entrante.revision.alarmas.map((a) => a.motivo);
  const resumen = resumenAutomatico({ nombre: entrante.nombre, telefono: entrante.telefono, folio: caso?.folio ?? null, motivos });
  const r = await escalarContacto(ctx, { ...(caso ? { caso: caso.documentId } : {}), motivo: motivos[0].slice(0, 200), resumen }, true);
  const quien = r.destino ? `a ${r.destino}` : "al equipo (no hay responsable de triage configurado)";
  const urgente = entrante.revision.alarmas.some((a) => a.tipo === "sintomas");
  return [
    urgente
      ? "🚨 Este mensaje habla de síntomas o de una posible urgencia: no lo contesto yo."
      : "⚠️ Este mensaje necesita a una persona: no lo contesto yo.",
    `Lo escalé ${quien} con un resumen (tarea en el dashboard). Abajo está el botón para avisarle por WhatsApp.`,
    urgente ? "Si es una emergencia, que el contacto llame al 911 o acuda a urgencias." : null,
  ]
    .filter(Boolean)
    .join("\n");
}
