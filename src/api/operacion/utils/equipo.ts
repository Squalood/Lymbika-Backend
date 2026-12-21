/**
 * Equipo, jornadas y capacidad (encargo LOS, punto 1 y regla 12).
 *
 * Cada integrante declara en su perfil `horasJornada` y, si su tiempo es un
 * bloque fijo, `bloqueInicio`/`bloqueFin` (HH:MM, hora de Ciudad Juárez). Sin
 * bloque se asume que la jornada empieza a las 09:00. `nivelEquipo:
 * "direccion"` no recibe trabajo operativo: solo decisiones y excepciones.
 *
 * Capacidad del día = minutos de jornada; carga = minutos estimados de sus
 * tareas abiertas vencidas o de hoy (o sin fecha). El agente no asigna por
 * encima de la capacidad: deja la tarea sin responsable, con
 * `responsableSugerido`, y la sobrecarga se reporta a control.
 */

import { CAMPOS_USUARIO, nombreDeUsuario } from "../../case/utils/alcance";
import { ZONA_OPERACION, hoyLocal } from "../../case/utils/fechas";
import { AREA_POR_TIPO, type Area, ESTADOS_ABIERTOS, type TipoTrabajo } from "./tipos";

export type Miembro = {
  id: number;
  documentId: string;
  nombre: string;
  email: string | null;
  horasJornada: number;
  inicio: string; // HH:MM
  fin: string; // HH:MM
  bloque: boolean; // true si su tiempo es un bloque fijo corto
  areas: Area[];
  nivel: string;
  veConfidencial: boolean;
  /** WhatsApp del integrante (10 dígitos), para avisos que manda una persona. */
  whatsapp: string | null;
};

export const INICIO_POR_DEFECTO = "09:00";

/** Campos del usuario que arman un Miembro. */
export const CAMPOS_MIEMBRO = [...CAMPOS_USUARIO, "email", "horasJornada", "bloqueInicio", "bloqueFin", "areasTrabajo", "nivelEquipo", "veConfidencial", "whatsapp"];

export const aMinutos = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const deMinutos = (min: number) =>
  `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

const formatoHora = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONA_OPERACION,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const formatoDiaSemana = new Intl.DateTimeFormat("en-US", { timeZone: ZONA_OPERACION, weekday: "short" });

/** "HH:MM" en Ciudad Juárez. */
export const horaLocal = (ahora: Date) => formatoHora.format(ahora);
/** 0 = domingo … 6 = sábado, en Ciudad Juárez. */
export const diaSemanaLocal = (ahora: Date) =>
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(formatoDiaSemana.format(ahora));

/**
 * Contacto con pacientes (agenda, citas, seguimiento) es del equipo operativo:
 * dirección y dirección médica no lo reciben aunque su perfil lo tenga. Así ni
 * el reparto, ni el brief, ni las herramientas le mandan citas o consultas de
 * especialidad a la Dra. o al Dr. Parra (eso es de Marco y agenda). Lo
 * capturado en Configuración no se toca; solo no cuenta para repartir.
 */
const AREAS_OPERATIVAS_DE_PACIENTE = ["agenda", "seguimiento"];
const esDireccion = (nivel: unknown) => nivel === "direccion" || nivel === "direccion_medica";

export function aMiembro(u: any): Miembro | null {
  const horas = u?.horasJornada == null ? null : Number(u.horasJornada);
  if (horas == null || Number.isNaN(horas)) return null;
  const bloque = Boolean(u.bloqueInicio && u.bloqueFin);
  const inicio = bloque ? u.bloqueInicio : INICIO_POR_DEFECTO;
  const fin = bloque ? u.bloqueFin : deMinutos(aMinutos(INICIO_POR_DEFECTO) + Math.round(horas * 60));
  return {
    id: u.id,
    documentId: u.documentId,
    nombre: nombreDeUsuario(u),
    email: u.email ?? null,
    horasJornada: horas,
    inicio,
    fin,
    bloque,
    areas: (Array.isArray(u.areasTrabajo) ? u.areasTrabajo : []).filter((a: string) => !(esDireccion(u.nivelEquipo) && AREAS_OPERATIVAS_DE_PACIENTE.includes(a))),
    nivel: u.nivelEquipo ?? "operativo",
    veConfidencial: Boolean(u.veConfidencial),
    whatsapp: u.whatsapp ?? null,
  };
}

/**
 * Roles del equipo: los que pueden leer casos (api::case.case.find). Es la
 * misma regla que `miembrosDelEquipo` (case/utils/alcance.ts), el dashboard y
 * el asistente (`verificarEquipo`).
 */
export async function rolesDelEquipo(strapi: any): Promise<number[]> {
  const permisos = await strapi.db.query("plugin::users-permissions.permission").findMany({
    where: { action: "api::case.case.find" },
    populate: { role: { select: ["id"] } },
  });
  return [...new Set<number>(permisos.map((p: any) => p.role?.id).filter(Boolean))];
}

/**
 * Equipo de las rutinas y del reparto (C9): jornada capturada, no bloqueado y
 * con un rol del equipo. A quien deja el equipo y se le quita el rol sin
 * bloquearlo ya no le llegan correos de rutina ni tareas.
 */
export async function cargarEquipo(strapi: any): Promise<Miembro[]> {
  const roles = await rolesDelEquipo(strapi);
  if (!roles.length) return [];
  const usuarios = await strapi.db.query("plugin::users-permissions.user").findMany({
    where: { horasJornada: { $notNull: true }, blocked: { $ne: true }, role: { id: { $in: roles } } },
    select: CAMPOS_MIEMBRO,
  });
  return usuarios.map(aMiembro).filter(Boolean) as Miembro[];
}

/**
 * Equipo de los correos de dirección (8:00 y domingo): el de siempre más
 * dirección y dirección médica aunque no tengan jornada capturada (21-dic-2026:
 * «no llegó ningún email»; sin jornada, `cargarEquipo` los dejaba fuera y el
 * correo de dirección nunca salía). Sin jornada cuentan con 0 horas: solo
 * reciben lo que es de su nivel, no las rutinas de horario.
 */
export async function cargarEquipoConDireccion(strapi: any): Promise<Miembro[]> {
  const equipo = await cargarEquipo(strapi);
  const roles = await rolesDelEquipo(strapi);
  if (!roles.length) return equipo;
  const sinJornada = await strapi.db.query("plugin::users-permissions.user").findMany({
    where: { horasJornada: { $null: true }, nivelEquipo: { $in: ["direccion", "direccion_medica"] }, blocked: { $ne: true }, role: { id: { $in: roles } } },
    select: CAMPOS_MIEMBRO,
  });
  const ya = new Set(equipo.map((m) => m.id));
  const extra = sinJornada.filter((u: any) => !ya.has(u.id)).map((u: any) => aMiembro({ ...u, horasJornada: 0 })).filter(Boolean) as Miembro[];
  return [...equipo, ...extra];
}

export async function miembroPorId(strapi: any, userId: number): Promise<Miembro | null> {
  const u = await strapi.db.query("plugin::users-permissions.user").findOne({
    where: { id: userId },
    select: CAMPOS_MIEMBRO,
  });
  return aMiembro(u);
}

/**
 * Doctor de la red y nada más: ligado a su ficha, sin nivel de dirección o
 * supervisión ni coordinación médica. No es del equipo aunque comparta su rol.
 */
export async function esSoloDoctor(strapi: any, userId: number): Promise<boolean> {
  const u = await strapi.db.query("plugin::users-permissions.user").findOne({
    where: { id: userId },
    select: ["id", "nivelEquipo", "areasTrabajo"],
    populate: { doctor: { select: ["id"] } },
  });
  if (!u?.doctor || ["direccion", "direccion_medica", "control"].includes(u.nivelEquipo)) return false;
  return !(Array.isArray(u.areasTrabajo) && u.areasTrabajo.includes("coordinacion_medica"));
}

/** ¿Está dentro de su horario a esta hora (inclusive en los bordes)? */
export function dentroDeHorario(m: Miembro, ahora: Date) {
  const t = aMinutos(horaLocal(ahora));
  return t >= aMinutos(m.inicio) && t <= aMinutos(m.fin);
}

/**
 * Primero quien esté en su horario, en el orden dado (responsable, respaldo);
 * si nadie lo está, el primero. Quien no tiene jornada capturada cuenta como
 * disponible: mejor avisarle que dejar el pendiente sin nadie.
 */
export function elegirDisponible(usuarios: any[], ahora: Date): { id: number; documentId: string; nombre: string; whatsapp: string | null; disponible: boolean } | null {
  const candidatos = usuarios.filter(Boolean).map((u) => {
    const m = aMiembro(u);
    return { id: u.id, documentId: u.documentId, nombre: m?.nombre ?? nombreDeUsuario(u), whatsapp: u.whatsapp ?? null, disponible: m ? dentroDeHorario(m, ahora) : true };
  });
  return candidatos.find((c) => c.disponible) ?? candidatos[0] ?? null;
}

// ── Supervisión (perfil de Rosa, dic-2026) ──────────────────────────────────

/**
 * Supervisión = nivel `control`. Revisa vencidos, evidencia y bloqueos y
 * asigna pendientes; también lleva lo sanitario/regulatorio. No recibe tareas
 * operativas de nadie (ni del reparto, ni de un traspaso, ni de Marco): solo
 * trabajo de control (bloqueos escalados, casos sin responsable) y
 * regulatorio. Su perfil se captura en Configuración: nivel `control`, áreas
 * `control` + `regulatorio`. Las personas no están en el código.
 */
export const TIPOS_DE_SUPERVISION: readonly TipoTrabajo[] = ["control", "regulatorio"];
export const esSupervision = (m: { nivel: string } | null | undefined) => m?.nivel === "control";
/** ¿Esta persona puede recibir una tarea de este tipo? Solo supervisión tiene límite. */
export const puedeRecibir = (m: { nivel: string } | null | undefined, tipo: string) =>
  !esSupervision(m) || (TIPOS_DE_SUPERVISION as readonly string[]).includes(tipo);

/** Dirección no hace trabajo operativo (punto 1). */
export const esOperativo = (m: Miembro) => m.nivel !== "direccion" && m.horasJornada > 0;

export const capacidadMinutos = (m: Miembro) => Math.round(m.horasJornada * 60);

export type TareaCarga = { responsableId: number | null; minutos: number; vencimiento: string | null; estado: string };

/** Minutos comprometidos hoy: tareas abiertas vencidas, de hoy o sin fecha. */
export function cargaMinutos(m: Miembro, tareas: TareaCarga[], hoy: string) {
  return tareas
    .filter(
      (t) =>
        t.responsableId === m.id &&
        (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado) &&
        (!t.vencimiento || t.vencimiento <= hoy),
    )
    .reduce((s, t) => s + (t.minutos || 30), 0);
}

export async function cargarTareasAbiertas(strapi: any): Promise<TareaCarga[]> {
  const filas = await strapi.db.query("api::tarea.tarea").findMany({
    where: { estado: { $in: [...ESTADOS_ABIERTOS] } },
    select: ["minutosEstimados", "vencimiento", "estado"],
    populate: { responsable: { select: ["id"] } },
  });
  return filas.map((f: any) => ({
    responsableId: f.responsable?.id ?? null,
    minutos: f.minutosEstimados ?? 30,
    vencimiento: f.vencimiento ?? null,
    estado: f.estado,
  }));
}

export type Eleccion =
  | { responsable: Miembro; sugerido?: undefined; sobrecarga: false }
  | { responsable: null; sugerido: Miembro | null; sobrecarga: boolean };

/**
 * Responsable para un tipo de trabajo. Preferido (p. ej. el responsable del
 * caso) si es del área o si el tipo es de seguimiento de su caso; si no, quien
 * del área tenga más capacidad libre. Si nadie tiene capacidad, no asigna.
 */
/**
 * Quien delega y da seguimiento a los casos (área «coordinacion_medica», p. ej. el
 * especialista que coordina). Si nadie la tiene configurada, dirección médica.
 */
export function coordinacionMedica(equipo: Miembro[]): Miembro[] {
  const c = equipo.filter((m) => m.areas.includes("coordinacion_medica"));
  return c.length ? c : equipo.filter((m) => m.nivel === "direccion_medica" || m.areas.includes("direccion_medica"));
}

export function elegirResponsable(
  equipo: Miembro[],
  tareas: TareaCarga[],
  tipo: TipoTrabajo,
  minutos: number,
  opciones: { preferidoId?: number | null; hoy?: string } = {},
): Eleccion {
  const hoy = opciones.hoy ?? hoyLocal();
  let area = AREA_POR_TIPO[tipo];
  // Área nueva (dic-2026): mientras nadie la tenga, farmacia la sigue llevando agenda.
  if (area === "farmacia" && !equipo.some((m) => m.areas.includes("farmacia"))) area = "agenda";
  const delArea = equipo.filter(
    (m) => m.areas.includes(area) && (area === "direccion" || area === "direccion_medica" || area === "coordinacion_medica" || esOperativo(m)) && puedeRecibir(m, tipo),
  );
  // Sin nadie en coordinación médica configurado, lo clínico cae en dirección médica (respaldo).
  if (area === "coordinacion_medica" && !delArea.length) delArea.push(...coordinacionMedica(equipo));
  const preferido = opciones.preferidoId ? equipo.find((m) => m.id === opciones.preferidoId) : undefined;
  const candidatos =
    preferido && puedeRecibir(preferido, tipo) && (preferido.areas.includes(area) || (tipo === "seguimiento" && esOperativo(preferido)))
      ? [preferido]
      : delArea;
  if (candidatos.length === 0) return { responsable: null, sugerido: null, sobrecarga: false };

  // Decisiones de dirección no consumen jornada operativa: siempre se asignan.
  if (area === "direccion" || area === "direccion_medica" || area === "coordinacion_medica") return { responsable: candidatos[0], sobrecarga: false };

  const libres = candidatos
    .map((m) => ({ m, libre: capacidadMinutos(m) - cargaMinutos(m, tareas, hoy) }))
    .sort((a, b) => b.libre - a.libre);
  const mejor = libres[0];
  if (mejor.libre >= minutos) return { responsable: mejor.m, sobrecarga: false };
  return { responsable: null, sugerido: mejor.m, sobrecarga: true };
}

/**
 * Momento del día (minutos) en que una rutina le toca a una persona. Si la
 * hora fija cae fuera de su horario, se mueve dentro: el brief al inicio de
 * su bloque y las preguntas/reporte al final (regla 12: solo en su horario).
 * Devuelve null si esa rutina no aplica a esa persona.
 */
export function momentoDe(
  m: Miembro,
  rutina: "brief" | "excepciones" | "pregunta_mediodia" | "pregunta_tarde" | "reporte_dia",
): number | null {
  const ini = aMinutos(m.inicio);
  const fin = aMinutos(m.fin);
  const dentro = (t: number) => t >= ini && t <= fin;
  const fijo = {
    brief: aMinutos("09:00"),
    excepciones: aMinutos("13:30"),
    pregunta_mediodia: aMinutos("13:30"),
    pregunta_tarde: aMinutos("17:00"),
    reporte_dia: aMinutos("17:00"),
  }[rutina];
  if (dentro(fijo)) return fijo;
  switch (rutina) {
    case "brief":
      return ini;
    case "excepciones":
      return null; // fuera de horario: lo cubre su brief o su bloque
    case "pregunta_mediodia":
      return null;
    case "pregunta_tarde":
      return Math.max(ini, fin - 30);
    case "reporte_dia":
      return Math.max(ini, fin - 15);
  }
}

/**
 * Usuarios ligados a un perfil de doctor. Los doctores no son empleados
 * (dic-2026, Dr. Parra): no salen como personal del equipo, en las listas del
 * día ni en «cuentas sin perfil», aunque tengan rol del equipo.
 */
export async function idsDeDoctores(strapi: any): Promise<Set<number>> {
  const filas = await strapi.db.query("plugin::users-permissions.user").findMany({ where: { doctor: { id: { $notNull: true } } }, select: ["id"], limit: 2000 }).catch(() => []);
  return new Set(filas.map((u: any) => u.id));
}
