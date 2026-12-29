/**
 * Alcance por rol para lo que cuelga de un caso (actividad, tarea, resúmenes).
 *
 * Replica la regla de `controllers/case.ts`: si el usuario tiene un `doctor`
 * ligado es especialista y solo opera los casos de ese doctor; si no, es
 * coordinación y ve todo. No depende del nombre del rol. Vive aparte para no
 * tocar el controller de `case`, que ya está en producción; si un día se
 * unifican, este archivo es el que debe quedar.
 */

/**
 * `asistente: true` = la cuenta no es del doctor sino de quien le asiste (`user.asisteA`,
 * 23-dic-2026: la enfermera de RC Farma con el Dr. Rodríguez). Ve y opera solo los casos y
 * consultas de ese doctor, pero sigue siendo del equipo: sus tareas sin caso, su correo de las
 * 8:00 y su rutina no cambian, y no abre la práctica del doctor ni firma por él.
 */
export type DoctorAsignado = { documentId: string; doctorName: string; asistente?: boolean };
export type MiembroEquipo = { documentId: string; nombre: string };

export const CAMPOS_USUARIO = ["id", "documentId", "firstName", "lastName", "username"];

export function nombreDeUsuario(u: any): string {
  // Sin espacios dobles: hay nombres capturados con espacios de más ("Omar  Aldama").
  const completo = [u?.firstName, u?.lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  return completo || u?.username || "";
}

export function miembro(u: any): MiembroEquipo | null {
  return u?.documentId ? { documentId: u.documentId, nombre: nombreDeUsuario(u) } : null;
}

/**
 * `ignorarVista`: para lo que no viene de la pantalla (la tarea programada del agente o saber si
 * una cuenta es de médico): devuelve la ficha aunque dirección esté en su vista de dirección.
 */
export async function doctorDelUsuario(strapi: any, userId: unknown, opciones: { ignorarVista?: boolean } = {}): Promise<DoctorAsignado | null> {
  if (!userId) return null;
  const usuario = await strapi.db.query("plugin::users-permissions.user").findOne({
    where: { id: userId },
    populate: { doctor: { select: ["documentId", "doctorName"] }, asisteA: { select: ["documentId", "doctorName"] } },
  });
  return alcanceDe(usuario, opciones);
}

/**
 * Niveles que dirigen y ven toda la operación. Con ficha de doctor ligada (28-dic-2026, Dr. Parra:
 * «soy director y también atiendo») ven todo como dirección; solo en su vista de médico
 * (`user.vistaMedico`, la cambia `PUT /operacion/mi-vista`) quedan en sus pacientes. Supervisión y
 * coordinación médica con ficha no cambian: siguen en los casos de su doctor, como antes.
 */
export const NIVELES_QUE_DIRIGEN = ["direccion", "direccion_medica"];
export const dirigeConFicha = (u: any) => Boolean(u?.doctor && NIVELES_QUE_DIRIGEN.includes(u?.nivelEquipo));

/** Doctor propio primero; si no tiene, el doctor al que asiste (marcado como asistente). */
export function alcanceDe(usuario: any, opciones: { ignorarVista?: boolean } = {}): DoctorAsignado | null {
  // Dirección con ficha en su vista de dirección: sin límite de doctor (lo mismo que dirección sin ficha).
  if (dirigeConFicha(usuario) && !usuario.vistaMedico && !opciones.ignorarVista) return null;
  if (usuario?.doctor) return usuario.doctor;
  const a = usuario?.asisteA;
  return a?.documentId ? { documentId: a.documentId, doctorName: a.doctorName, asistente: true } : null;
}

/** Es la cuenta de un doctor (no de quien le asiste). */
export const esDoctor = (d: DoctorAsignado | null) => Boolean(d && !d.asistente);

/**
 * Alcance de tareas y registros: el doctor ve solo lo de sus casos; quien le asiste, lo de
 * esos casos más lo que no es de ningún caso (su trabajo del equipo, p. ej. la farmacia).
 */
export function filtroTareaDeAlcance(d: DoctorAsignado) {
  return d.asistente ? { $or: [{ caso: filtroCasoDeDoctor(d) }, { caso: { id: { $null: true } } }] } : { caso: filtroCasoDeDoctor(d) };
}

/**
 * Filtro sobre `case` para el Query Engine. Por documentId y no por id: doctor
 * tiene borrador y publicado y la relación puede apuntar a cualquiera de las dos.
 * El doctor ve los casos donde es el especialista (`selected_doctor`) y los que él
 * refirió (`doctorReferente`, 25-dic-2026): así, cuando coordinación pone al cirujano
 * en `selected_doctor`, quien envió al paciente no lo pierde de vista.
 */
export function filtroCasoDeDoctor(doctor: DoctorAsignado | null) {
  if (!doctor) return {};
  const d = { documentId: { $eq: doctor.documentId } };
  return { $or: [{ selected_doctor: d }, { doctorReferente: d }] };
}

/** Caso visible para el usuario, o null (inexistente y ajeno se ven igual). */
export async function casoVisible(strapi: any, documentId: unknown, doctor: DoctorAsignado | null) {
  if (typeof documentId !== "string" || documentId.length === 0 || documentId.length > 64) return null;
  return strapi.db.query("api::case.case").findOne({
    where: { $and: [{ documentId: { $eq: documentId } }, filtroCasoDeDoctor(doctor)] },
    select: ["id", "documentId", "caseNumber", "estado", "updatedAt"],
  });
}

/** Usuarios activos cuyo rol puede ver casos: los mismos que ofrece /cases/equipo/miembros. */
export async function miembrosDelEquipo(strapi: any): Promise<MiembroEquipo[]> {
  const permisos = await strapi.db.query("plugin::users-permissions.permission").findMany({
    where: { action: "api::case.case.find" },
    populate: { role: { select: ["id"] } },
  });
  const roles = permisos.map((p: any) => p.role?.id).filter(Boolean);
  if (roles.length === 0) return [];
  const usuarios = await strapi.db.query("plugin::users-permissions.user").findMany({
    where: { role: { id: { $in: roles } }, blocked: { $ne: true } },
    select: CAMPOS_USUARIO,
  });
  return usuarios.map(miembro).filter(Boolean);
}

// ── Validación compartida ────────────────────────────────────────────────────

export const FORMATO_FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const FORMATO_OPKEY = /^[A-Za-z0-9:_.\-]{8,200}$/;

export function esFechaValida(valor: unknown): valor is string {
  if (typeof valor !== "string" || !FORMATO_FECHA.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor;
}

/** Paginación acotada: el agente y el dashboard nunca piden listas sin límite. */
export function paginacion(query: any, maximo = 100) {
  const page = Math.max(1, Number.parseInt(String(query?.page ?? "1"), 10) || 1);
  const pedido = Number.parseInt(String(query?.pageSize ?? "25"), 10) || 25;
  const pageSize = Math.min(Math.max(1, pedido), maximo);
  return { page, pageSize, offset: (page - 1) * pageSize };
}
