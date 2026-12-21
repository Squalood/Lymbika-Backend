/**
 * Captura por texto libre: propuesta → aprobación del usuario → aplicación.
 *
 * Reglas (alcance fase 1, §3):
 * - Solo campos de la lista blanca; cualquier otro (quoteAmount, narrative,
 *   datos de contacto o clínicos…) se rechaza y la propuesta no se crea.
 * - Proponer no escribe nada en Strapi.
 * - La propuesta queda firmada (HMAC) con usuario, caso, versión del caso
 *   (updatedAt), cambios exactos y caducidad de 24 h. El modelo solo ve un
 *   identificador corto; no puede alterar la propuesta.
 * - Aplicar exige aprobación explícita del usuario, que llega por la interfaz
 *   (botón → `aprobar` en la petición, o POST /propuestas/aplicar), nunca por
 *   decisión del modelo. Se revalida firma, usuario, caducidad y versión: si el
 *   caso cambió desde la propuesta, no se aplica.
 * - Al aplicar se registra una actividad `captura` con la nota original y los
 *   cambios, con opKey = id de la propuesta (aplicar dos veces no duplica).
 */

import crypto from "node:crypto";
import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";
import { crearEvento, existeEvento, ocupados } from "./calendario.ts";
import { textoHorario } from "./horarios.ts";
import { esquemaReferencia, obtenerCaso } from "./casos.ts";
import { resolverMiembro } from "./tareas.ts";

// ── Campos ───────────────────────────────────────────────────────────────────

export const CAMPOS_PERMITIDOS = [
  "estado",
  "nextAction",
  "nextActionOwner",
  "nextActionDue",
  "blocker",
  "surgeryDate",
  "surgeryDateConfirmed",
  "channel",
  "nextReviewDate",
] as const;
export type CampoPermitido = (typeof CAMPOS_PERMITIDOS)[number];

/** Nunca se proponen. La lista blanca ya los excluye; esta lista da un mensaje claro. */
export const CAMPOS_PROHIBIDOS = [
  "quoteAmount",
  "quoteValidUntil",
  "quotePresented",
  "surgeryIndicated",
  "reviewedByDoctor",
  "narrative",
  "documents",
  "documentsStatus",
  "fullName",
  "phone",
  "city",
  "consent",
  "consentAt",
  "internalNotes",
  "emergencyFlag",
  "intent",
  "priority",
  "selected_doctor",
  "medical_service",
  "hospital",
  "coordinator",
  "user",
  "accessToken",
  "patientLink",
  "caseNumber",
  "isTest",
  "closeReason",
];

export const ETAPAS = [
  "new",
  "in_coordination",
  "in_assessment",
  "in_decision",
  "scheduled",
  "in_surgery",
  "in_follow_up",
  "closed_won",
  "closed_lost",
] as const;
export const CANALES = ["whatsapp", "web", "phone", "in_person"] as const;

const FECHA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Usa YYYY-MM-DD.");
const FECHA_HORA = z
  .string()
  .refine((v) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/.test(v) && !Number.isNaN(Date.parse(v)), "Usa YYYY-MM-DD o fecha y hora ISO con zona.");

/** Forma (zod raw shape) de los cambios: solo la lista blanca, todos opcionales. */
export const formaCambios = {
  estado: z.enum(ETAPAS).optional().describe("Etapa del caso"),
  nextAction: z.string().trim().min(1).max(500).nullable().optional().describe("Próxima acción"),
  nextActionOwner: z.string().trim().min(1).max(80).nullable().optional().describe('Responsable: nombre de alguien del equipo o "yo"'),
  nextActionDue: FECHA.nullable().optional().describe("Fecha de la próxima acción (YYYY-MM-DD)"),
  blocker: z.string().trim().min(1).max(500).nullable().optional().describe("Bloqueo actual; null para quitarlo"),
  surgeryDate: FECHA_HORA.nullable().optional().describe("Fecha de cirugía"),
  surgeryDateConfirmed: z.boolean().optional().describe("¿La fecha de cirugía está confirmada?"),
  channel: z.enum(CANALES).nullable().optional().describe("Canal de entrada"),
  nextReviewDate: FECHA.nullable().optional().describe("Próxima revisión (YYYY-MM-DD)"),
};
export const esquemaCambios = z.object(formaCambios).strict();

export const esquemaPropuesta = z
  .object({
    caso: esquemaReferencia,
    nota: z.string().trim().min(1).max(2000),
    cambios: esquemaCambios,
  })
  .strict();

// ── Propuesta firmada ────────────────────────────────────────────────────────

const VIGENCIA_MS = 24 * 3600_000;

export type Cambio = { campo: CampoPermitido | string; actual: unknown; propuesto: unknown };

export type TipoPropuesta = "caso" | "estudio" | "tarea" | "crear_caso" | "cita";

type CargaPropuesta = {
  v: 1 | 2; // 2 = acción distinta de actualizar el caso (k)
  k?: Exclude<TipoPropuesta, "caso">;
  id: string;
  u: number; // usuario que la generó y el único que puede aplicarla
  c: string; // documentId del caso
  f: string | null; // folio
  ver: string; // updatedAt del caso al proponer
  iat: number;
  exp: number;
  nota: string;
  cambios: Cambio[];
  datos: Record<string, unknown>; // cuerpo exacto del PUT /cases/:id
};

/** Lo que recibe la interfaz (tarjeta de propuesta con botón Aprobar). */
export type PropuestaParaUI = {
  propuestaId: string;
  tipo: TipoPropuesta;
  titulo: string;
  token: string;
  folio: string | null;
  casoDocumentId: string;
  cambios: Cambio[];
  nota: string;
  expira: string;
};

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");

function firmar(carga: CargaPropuesta, secreto: string) {
  const cuerpo = b64(JSON.stringify(carga));
  const firma = crypto.createHmac("sha256", secreto).update(cuerpo).digest("base64url");
  return `${cuerpo}.${firma}`;
}

export function verificarToken(token: string, secreto: string): CargaPropuesta {
  const [cuerpo, firma, sobra] = String(token).split(".");
  if (!cuerpo || !firma || sobra !== undefined) throw new ErrorDeNegocio("VALIDATION", "Propuesta inválida.");
  // Se comparan las cadenas base64url y no los bytes decodificados: el último
  // carácter lleva bits de relleno y Buffer.from los ignora, así que dos
  // cadenas distintas pueden decodificar igual. Solo se acepta la canónica.
  const esperada = Buffer.from(crypto.createHmac("sha256", secreto).update(cuerpo).digest("base64url"));
  const recibida = Buffer.from(firma);
  if (recibida.length !== esperada.length || !crypto.timingSafeEqual(recibida, esperada)) {
    throw new ErrorDeNegocio("VALIDATION", "Propuesta inválida o alterada.");
  }
  return JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8"));
}

/**
 * Propuestas emitidas, por id, en memoria del proceso. Solo sirve para que el
 * modelo se refiera a ellas con un id corto. Si el servicio se reinicia se
 * pierden (el usuario genera otra); la interfaz conserva el token firmado y
 * puede aplicarlo igual con POST /propuestas/aplicar.
 */
export class AlmacenPropuestas {
  private porId = new Map<string, { token: string; exp: number }>();
  guardar(id: string, token: string, exp: number) {
    this.porId.set(id, { token, exp });
  }
  obtener(id: string, ahora: number) {
    for (const [k, v] of this.porId) if (v.exp < ahora) this.porId.delete(k);
    return this.porId.get(id)?.token ?? null;
  }
  borrar(id: string) {
    this.porId.delete(id);
  }
}

// ── Comparación de valores ───────────────────────────────────────────────────

function valorActual(caso: any, campo: CampoPermitido) {
  if (campo === "nextActionOwner") return caso.nextActionOwner?.documentId ?? null;
  if (campo === "surgeryDateConfirmed") return Boolean(caso.surgeryDateConfirmed);
  return caso[campo] ?? null;
}

function iguales(campo: CampoPermitido, a: unknown, b: unknown) {
  if (campo === "surgeryDate" && a && b) return Date.parse(String(a)) === Date.parse(String(b));
  return (a ?? null) === (b ?? null);
}

/** Fecha sin hora → mediodía local aproximado (18:00Z = 11:00 MST / 12:00 MDT), mismo día en Juárez. */
function normalizarCirugia(v: string | null) {
  if (v === null) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T18:00:00.000Z` : new Date(v).toISOString();
}

// ── Proponer ─────────────────────────────────────────────────────────────────

export async function proponerActualizacion(ctx: Contexto, entrada: unknown) {
  const crudo = (entrada as any)?.cambios;
  if (crudo && typeof crudo === "object") {
    const prohibidos = Object.keys(crudo).filter((k) => !(CAMPOS_PERMITIDOS as readonly string[]).includes(k));
    if (prohibidos.length) {
      throw new ErrorDeNegocio(
        "VALIDATION",
        `No puedo proponer cambios a: ${prohibidos.join(", ")}. Solo: ${CAMPOS_PERMITIDOS.join(", ")}.`,
        { camposRechazados: prohibidos },
      );
    }
  }
  const parsed = esquemaPropuesta.safeParse(entrada);
  if (!parsed.success) {
    throw new ErrorDeNegocio("VALIDATION", "Propuesta inválida.", { problemas: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  }
  const e = parsed.data;
  const caso = await obtenerCaso(ctx, e.caso);

  const cambios: Cambio[] = [];
  const datos: Record<string, unknown> = {};
  for (const campo of CAMPOS_PERMITIDOS) {
    if (!(campo in e.cambios) || e.cambios[campo] === undefined) continue;
    let propuesto: unknown = e.cambios[campo];
    let mostrarActual: unknown = valorActual(caso, campo);
    let mostrarPropuesto: unknown = propuesto;
    if (campo === "nextActionOwner") {
      const miembro = propuesto === null ? null : await resolverMiembro(ctx, String(propuesto));
      propuesto = miembro?.documentId ?? null;
      mostrarActual = caso.nextActionOwner?.nombre ?? null;
      mostrarPropuesto = miembro?.nombre ?? null;
    }
    if (campo === "surgeryDate") mostrarPropuesto = propuesto = normalizarCirugia(propuesto as string | null);
    if (iguales(campo, valorActual(caso, campo), propuesto)) continue;
    cambios.push({ campo, actual: mostrarActual, propuesto: mostrarPropuesto });
    datos[campo] = propuesto;
  }
  if (cambios.length === 0) {
    throw new ErrorDeNegocio("VALIDATION", "Los valores propuestos ya son los actuales: no hay nada que cambiar.");
  }

  const iat = ctx.ahora().getTime();
  const carga: CargaPropuesta = {
    v: 1,
    id: `P-${crypto.randomBytes(6).toString("hex")}`,
    u: ctx.usuario.id,
    c: caso.documentId,
    f: caso.caseNumber ?? null,
    ver: caso.updatedAt,
    iat,
    exp: iat + VIGENCIA_MS,
    nota: e.nota,
    cambios,
    datos,
  };
  const token = firmar(carga, ctx.secretoPropuestas);
  ctx.almacen.guardar(carga.id, token, carga.exp);
  const expira = new Date(carga.exp).toISOString();
  ctx.emitidas.push({ propuestaId: carga.id, tipo: "caso", titulo: "Actualizar caso", token, folio: carga.f, casoDocumentId: carga.c, cambios, nota: carga.nota, expira });

  return {
    propuestaId: carga.id,
    folio: carga.f,
    // El bloqueo actual es texto libre del equipo: al modelo solo se le dice si hay uno.
    cambios: cambios.map((c) =>
      c.campo === "blocker" ? { ...c, actual: c.actual ? "(hay un bloqueo registrado)" : null } : c,
    ),
    expira,
    estado: "pendiente_de_aprobacion",
    instruccion: "Muestra los cambios al usuario. Solo se aplican si el usuario los aprueba en la interfaz.",
  };
}

// ── Aplicar ──────────────────────────────────────────────────────────────────

/** Ruta del agente: el modelo pide aplicar por id; solo procede si el usuario aprobó ese id en la interfaz. */
export async function aplicarPropuesta(ctx: Contexto, entrada: { propuestaId: string }) {
  const id = String(entrada?.propuestaId ?? "");
  if (!ctx.aprobadas.has(id)) {
    throw new ErrorDeNegocio(
      "APPROVAL_REQUIRED",
      "El usuario no ha aprobado esta propuesta. Pídele que la apruebe con el botón de la propuesta; no basta con que lo diga el chat.",
    );
  }
  const token = ctx.almacen.obtener(id, ctx.ahora().getTime());
  if (!token) throw new ErrorDeNegocio("NOT_FOUND", "La propuesta no existe o caducó. Genera una nueva.");
  return aplicarPropuestaFirmada(ctx, token);
}

/**
 * Aplica una propuesta firmada. Quien llama ya tiene la aprobación explícita
 * del usuario (botón de la interfaz). Revalida todo antes de escribir.
 */
export async function aplicarPropuestaFirmada(ctx: Contexto, token: string) {
  const p = verificarToken(token, ctx.secretoPropuestas);
  if ((p.v !== 1 && p.v !== 2) || p.u !== ctx.usuario.id) {
    throw new ErrorDeNegocio("FORBIDDEN", "Esta propuesta la generó otro usuario.");
  }
  if (p.exp < ctx.ahora().getTime()) {
    ctx.almacen.borrar(p.id);
    throw new ErrorDeNegocio("EXPIRED", "La propuesta caducó (más de 24 horas). Genera una nueva.");
  }

  if (p.v === 2) return aplicarAccion(ctx, p);

  const opKey = `propuesta:${p.id}`;
  const previa = await ctx.strapi.get("/actividades", { caso: p.c, opKey, pageSize: 1 });
  if (previa?.data?.length) {
    ctx.almacen.borrar(p.id);
    return { folio: p.f, aplicados: p.cambios, actividad: previa.data[0].documentId, duplicado: true };
  }

  const caso = await obtenerCaso(ctx, p.c);
  const yaAplicada = Object.entries(p.datos).every(([campo, valor]) =>
    iguales(campo as CampoPermitido, valorActual(caso, campo as CampoPermitido), valor),
  );
  if (caso.updatedAt !== p.ver && !yaAplicada) {
    throw new ErrorDeNegocio("STALE_DATA", "El caso cambió desde que se generó la propuesta. Genera una nueva con los datos actuales.");
  }

  if (!yaAplicada) {
    await ctx.strapi.put(`/cases/${p.c}`, { data: p.datos });
    const despues = await obtenerCaso(ctx, p.c);
    const verificado = Object.entries(p.datos).every(([campo, valor]) =>
      iguales(campo as CampoPermitido, valorActual(despues, campo as CampoPermitido), valor),
    );
    if (!verificado) {
      throw new ErrorDeNegocio("UNKNOWN_EFFECT", "Strapi respondió, pero el caso no quedó con los valores propuestos. Revísalo en el dashboard.");
    }
  }
  // Si ya estaba aplicada (reintento tras un fallo al registrar la actividad),
  // solo falta la bitácora: se completa con la misma opKey.
  const actividad = await ctx.strapi.post("/actividades", {
    data: {
      caso: p.c,
      tipo: "captura",
      texto: p.nota,
      cambios: Object.fromEntries(p.cambios.map((c) => [c.campo, { de: c.actual, a: c.propuesto }])),
      opKey,
    },
  });
  ctx.almacen.borrar(p.id);
  return { folio: p.f, aplicados: p.cambios, actividad: actividad.data.documentId, duplicado: false };
}

// ── Acciones con aprobación (estudios, tareas, alta de caso) ────────────────
// Mismas garantías que la actualización de caso: firmadas, del mismo usuario,
// caducan en 24 h y la opKey es el id de la propuesta (aplicar dos veces no
// duplica). Solo se aplican con el botón Aprobar.

export function emitirAccion(
  ctx: Contexto,
  a: { k: Exclude<TipoPropuesta, "caso">; titulo: string; casoDocumentId: string | null; folio: string | null; nota: string; cambios: Cambio[]; datos: Record<string, unknown> },
): PropuestaParaUI {
  const iat = ctx.ahora().getTime();
  const carga: CargaPropuesta = {
    v: 2,
    k: a.k,
    id: `P-${crypto.randomBytes(6).toString("hex")}`,
    u: ctx.usuario.id,
    c: a.casoDocumentId ?? "",
    f: a.folio,
    ver: "",
    iat,
    exp: iat + VIGENCIA_MS,
    nota: a.nota.slice(0, 2000),
    cambios: a.cambios,
    datos: a.datos,
  };
  const token = firmar(carga, ctx.secretoPropuestas);
  ctx.almacen.guardar(carga.id, token, carga.exp);
  const ui: PropuestaParaUI = {
    propuestaId: carga.id,
    tipo: a.k,
    titulo: a.titulo,
    token,
    folio: carga.f,
    casoDocumentId: carga.c,
    cambios: carga.cambios,
    nota: carga.nota,
    expira: new Date(carga.exp).toISOString(),
  };
  ctx.emitidas.push(ui);
  return ui;
}

async function aplicarAccion(ctx: Contexto, p: CargaPropuesta) {
  const opKey = `propuesta:${p.id}`;
  let resultado: Record<string, unknown>;
  if (p.k === "estudio") {
    const r = await ctx.strapi.post("/estudios", { data: { ...p.datos, caso: p.c, opKey } });
    resultado = { estudio: r?.data?.documentId ?? null, duplicado: Boolean(r?.meta?.duplicado) };
  } else if (p.k === "tarea") {
    const r = await ctx.strapi.post("/tareas", { data: { ...p.datos, caso: p.c || null, opKey } });
    resultado = { tarea: r?.data?.documentId ?? null, confidencial: Boolean(r?.data?.confidencial), duplicado: Boolean(r?.meta?.duplicado) };
  } else if (p.k === "crear_caso") {
    // El caso no tiene opKey: la bitácora de alta (misma opKey) marca que ya se creó.
    const previa = await ctx.strapi.get("/actividades", { opKey, pageSize: 1 });
    if (previa?.data?.length) {
      ctx.almacen.borrar(p.id);
      return { folio: previa.data[0].caso?.caseNumber ?? null, aplicados: p.cambios, caso: previa.data[0].caso?.documentId ?? null, duplicado: true };
    }
    // `origenAlta` (asistente o importación de chat) solo va a la bitácora.
    const { origenAlta, ...datosCaso } = p.datos as Record<string, unknown>;
    let r;
    let ligado = Boolean(datosCaso.medical_service);
    try {
      r = await ctx.strapi.post("/cases", { data: datosCaso });
    } catch (e) {
      // Strapi 5 rechaza (400, no crea nada) ligar una relación a un tipo que el
      // rol no puede leer: sin `medical-service › find`, el alta va sin ligar y
      // el servicio queda como texto (internalNotes y bitácora).
      if (!(ligado && e instanceof ErrorDeNegocio && e.code === "VALIDATION" && /medical_service/.test(e.message))) throw e;
      const { medical_service: _sinLigar, ...sinRelacion } = datosCaso;
      r = await ctx.strapi.post("/cases", { data: sinRelacion });
      ligado = false;
    }
    const caso = r?.data;
    if (!caso?.documentId) throw new ErrorDeNegocio("UNKNOWN_EFFECT", "Strapi respondió, pero no devolvió el caso creado. Revísalo en el dashboard antes de repetir.");
    const alta = origenAlta === "asistente" ? "asistente" : "importación de chat";
    await ctx.strapi.post("/actividades", { data: { caso: caso.documentId, tipo: "captura", texto: p.nota, cambios: { alta, ligadoAlCatalogo: ligado }, opKey } });
    ctx.almacen.borrar(p.id);
    return { folio: caso.caseNumber ?? null, aplicados: p.cambios, caso: caso.documentId, ligadoAlCatalogo: ligado, duplicado: false };
  } else if (p.k === "cita") {
    resultado = await aplicarCita(ctx, p.id, p.c, p.datos as DatosCita, opKey);
  } else {
    throw new ErrorDeNegocio("VALIDATION", "Propuesta inválida.");
  }
  ctx.almacen.borrar(p.id);
  return { folio: p.f, aplicados: p.cambios, ...resultado };
}

// ── Cita de consulta (triage de WhatsApp) ───────────────────────────────────

type DatosCita = {
  doctor: string;
  doctorNombre: string;
  tipoAgenda: "google" | "doctoralia" | "whatsapp";
  calendarioId: string | null;
  inicio: string;
  fin: string;
  nombrePila: string;
  telefono4: string | null;
};

/**
 * Agenda la consulta aprobada. Google: revisa otra vez que el hueco siga libre
 * y crea el evento (id derivado de la propuesta: no duplica). Doctoralia o
 * WhatsApp: la cita ya la agendó una persona allá; aquí solo se registra.
 * Después: caso con citaConsulta, médico y estadoContacto "agendado", y nota
 * en la bitácora con la misma opKey (aplicar dos veces no duplica).
 */
async function aplicarCita(ctx: Contexto, id: string, casoDocumentId: string, d: DatosCita, opKey: string) {
  const previa = await ctx.strapi.get("/actividades", { caso: casoDocumentId, opKey, pageSize: 1 });
  if (previa?.data?.length) return { duplicado: true, actividad: previa.data[0].documentId };
  const inicio = new Date(d.inicio);
  const fin = new Date(d.fin);
  // Entre proponer y aprobar alguien pudo apartar esa hora en la página de la farmacia.
  const { leerCitasApartadas, choqueConApartadas } = await import("./triage.ts");
  const apartadas = await leerCitasApartadas(ctx, d.doctor, new Date(inicio.getTime() - 4 * 3600_000), new Date(fin.getTime() + 4 * 3600_000));
  const duracionMin = Math.max(1, Math.round((fin.getTime() - inicio.getTime()) / 60_000));
  const choca = apartadas ? choqueConApartadas(inicio, fin, apartadas, duracionMin, casoDocumentId) : null;
  if (choca) throw new ErrorDeNegocio("CONFLICT", `Esa hora se apartó mientras tanto${choca.folio ? ` (${choca.folio})` : ""}. Busca otra.`);
  let evento: string | null = null;
  if (d.tipoAgenda === "google") {
    if (!d.calendarioId) throw new ErrorDeNegocio("VALIDATION", "Falta el calendario del médico.");
    const eventoId = `lym${id.replace(/^P-/, "")}`;
    // Reintento: si nuestra cita ya está en el calendario, no se vuelve a crear.
    if (await existeEvento(d.calendarioId, eventoId)) {
      // ya creada en un intento anterior
    } else if ((await ocupados(d.calendarioId, inicio, fin)).length > 0) {
      throw new ErrorDeNegocio("CONFLICT", "Ese horario ya se ocupó en el calendario del médico. Busca otro.");
    } else {
      await crearEvento(d.calendarioId, {
        id: eventoId,
        inicio,
        fin,
        titulo: `Consulta Lymbika – ${d.nombrePila || "paciente"}`,
        descripcion: `Agendada desde el asistente por ${ctx.usuario.nombre}.${d.telefono4 ? ` Teléfono …${d.telefono4}.` : ""} Folio en el dashboard de Lymbika.`,
      });
    }
    evento = eventoId;
  }
  // Igual que en el alta: Strapi 5 rechaza (400, sin escribir nada) ligar una
  // relación a un tipo que el rol no puede leer. Sin `doctor › find`, la cita se
  // guarda sin ligar al médico y el médico queda en la bitácora.
  const datosCaso = { citaConsulta: inicio.toISOString(), estadoContacto: "agendado" };
  let ligadoAlMedico = true;
  try {
    await ctx.strapi.put(`/cases/${casoDocumentId}`, { data: { ...datosCaso, selected_doctor: d.doctor } });
  } catch (e) {
    if (!(e instanceof ErrorDeNegocio && e.code === "VALIDATION" && /selected_doctor/.test(e.message))) throw e;
    await ctx.strapi.put(`/cases/${casoDocumentId}`, { data: datosCaso });
    ligadoAlMedico = false;
  }
  const actividad = await ctx.strapi.post("/actividades", {
    data: {
      caso: casoDocumentId,
      tipo: "nota",
      texto: `Consulta agendada con ${d.doctorNombre}: ${textoHorario(inicio)} (${d.tipoAgenda === "google" ? "Google Calendar" : d.tipoAgenda === "doctoralia" ? "Doctoralia" : "acordada por WhatsApp"}).`,
      cambios: { citaConsulta: inicio.toISOString(), agenda: d.tipoAgenda, evento },
      opKey,
    },
  });
  return { cita: inicio.toISOString(), doctor: d.doctorNombre, ligadoAlMedico, evento, actividad: actividad?.data?.documentId ?? null, duplicado: false };
}
