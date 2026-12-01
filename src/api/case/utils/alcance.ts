/**
 * Alcance por rol para lo que cuelga de un caso (actividad, tarea, resúmenes).
 *
 * Replica la regla de `controllers/case.ts`: si el usuario tiene un `doctor`
 * ligado es especialista y solo opera los casos de ese doctor; si no, es
 * coordinación y ve todo. No depende del nombre del rol. Vive aparte para no
 * tocar el controller de `case`, que ya está en producción; si un día se
 * unifican, este archivo es el que debe quedar.
 */

export type DoctorAsignado = { documentId: string; doctorName: string };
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

export async function doctorDelUsuario(strapi: any, userId: unknown): Promise<DoctorAsignado | null> {
  if (!userId) return null;
  const usuario = await strapi.db.query("plugin::users-permissions.user").findOne({
    where: { id: userId },
    populate: { doctor: { select: ["documentId", "doctorName"] } },
  });
  return usuario?.doctor ?? null;
}

/**
 * Filtro sobre `case` para el Query Engine. Por documentId y no por id: doctor
 * tiene borrador y publicado y la relación puede apuntar a cualquiera de las dos.
 */
export function filtroCasoDeDoctor(doctor: DoctorAsignado | null) {
  return doctor ? { selected_doctor: { documentId: { $eq: doctor.documentId } } } : {};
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
