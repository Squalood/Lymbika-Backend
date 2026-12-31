/**
 * ¿Puede entrar este médico? (26-dic-2026, Dr. Parra: «activo a un doctor y al entrar ve el
 * panel de paciente»). Una sola regla para tres lugares: lo que responde «Activar doctor», la
 * lista «Doctores con cuenta» y la pantalla a la que llega el médico al iniciar sesión.
 *
 * Entra a su espacio solo si se cumple todo, comprobado en el servidor:
 * - la cuenta está confirmada y no bloqueada;
 * - está ligada a una ficha de doctor. Publicada o no: el perfil público es opcional (30-dic-2026,
 *   Dr. Parra: el general atiende en cuanto se verifica su cédula); `publicada` solo se informa;
 * - su rol es del equipo (tiene `case.find`, lo que pide el dashboard para dejarlo pasar)
 *   y conserva `users-permissions › user › me` (sin él la página no sabe quién es).
 *
 * Cada faltante va con lo que hay que hacer, en palabras de quien lo resuelve. Nunca da ni
 * quita permisos: si al rol le falta algo, dice dónde marcarlo en el admin.
 */

const USER = "plugin::users-permissions.user";
const PERMISO_CASOS = "api::case.case.find";
const PERMISO_YO = "plugin::users-permissions.user.me";

export type Faltante = { clave: "confirmar" | "bloqueada" | "ficha" | "rol" | "rol_sin_me"; texto: string };

export type Diagnostico = {
  /** La cuenta está ligada a una ficha de doctor (aunque le falte algo para entrar). */
  ligada: boolean;
  doctor: { documentId: string; nombre: string } | null;
  /** Tiene perfil público. No hace falta para atender. */
  publicada: boolean;
  rol: string | null;
  faltan: Faltante[];
};

/** Lo puro: recibe lo leído y dice qué falta (prueba unitaria `acceso-medico.test.ts`). */
export function evaluarAcceso(u: {
  confirmed?: boolean | null;
  blocked?: boolean | null;
  rol: { nombre: string; tieneCasos: boolean; tieneMe: boolean } | null;
  ficha: { nombre: string; publicada: boolean } | null;
}): Faltante[] {
  const faltan: Faltante[] = [];
  if (u.blocked) faltan.push({ clave: "bloqueada", texto: "La cuenta está desactivada. Actívala en Configuración › Equipo." });
  if (!u.confirmed) faltan.push({ clave: "confirmar", texto: "No ha confirmado su correo. Pídele que abra el correo de confirmación de Lymbika, o pulsa «Activar» y confirma tú que el correo es del doctor." });
  if (!u.ficha) faltan.push({ clave: "ficha", texto: "La cuenta no está ligada a su ficha de doctor. Actívala aquí con su correo y su ficha." });
  if (!u.rol?.tieneCasos) {
    faltan.push({ clave: "rol", texto: `${u.rol ? `Su rol (${u.rol.nombre}) no da acceso a casos` : "No tiene rol"}. Pulsa «Terminar de activar» para darle el rol de los doctores.` });
  } else if (!u.rol.tieneMe) {
    faltan.push({ clave: "rol_sin_me", texto: `Al rol ${u.rol.nombre} le falta el permiso para saber quién es. En el admin: Settings › Users & Permissions › Roles › ${u.rol.nombre} › Users-permissions › User › marca «me» y guarda.` });
  }
  return faltan;
}

/** Lee la cuenta, su rol con sus permisos y su ficha, y la evalúa. null si la cuenta no existe. */
export async function diagnosticarCuenta(strapi: any, userId: number): Promise<Diagnostico | null> {
  const u = await strapi.db.query(USER).findOne({
    where: { id: userId },
    select: ["id", "confirmed", "blocked"],
    populate: { role: { select: ["id", "name"] }, doctor: { select: ["documentId", "doctorName"] } },
  });
  if (!u) return null;
  let rol: { nombre: string; tieneCasos: boolean; tieneMe: boolean } | null = null;
  if (u.role?.id) {
    const permisos = await strapi.db.query("plugin::users-permissions.permission").findMany({
      where: { role: u.role.id, action: { $in: [PERMISO_CASOS, PERMISO_YO] } },
      select: ["action"],
    });
    const acciones = new Set(permisos.map((p: any) => p.action));
    rol = { nombre: u.role.name, tieneCasos: acciones.has(PERMISO_CASOS), tieneMe: acciones.has(PERMISO_YO) };
  }
  let ficha: { nombre: string; publicada: boolean } | null = null;
  if (u.doctor?.documentId) {
    // La relación puede apuntar al borrador: lo que cuenta es que exista la versión publicada.
    const publicada = await strapi.db.query("api::doctor.doctor").findOne({
      where: { documentId: u.doctor.documentId, publishedAt: { $notNull: true } },
      select: ["id"],
    });
    ficha = { nombre: String(u.doctor.doctorName ?? "").trim(), publicada: Boolean(publicada) };
  }
  return {
    ligada: Boolean(u.doctor),
    doctor: u.doctor ? { documentId: u.doctor.documentId, nombre: String(u.doctor.doctorName ?? "").trim() } : null,
    publicada: Boolean(ficha?.publicada),
    rol: rol?.nombre ?? null,
    faltan: evaluarAcceso({ confirmed: u.confirmed, blocked: u.blocked, rol, ficha }),
  };
}

/** Prefijo de `claveSolicitud`, para listarlas. */
export const PREFIJO_SOLICITUD = "solicitud-medico:";

/** Clave de la solicitud de un médico que se registró desde la liga para médicos (una por cuenta). */
export const claveSolicitud = (userDocumentId: string) => `${PREFIJO_SOLICITUD}${userDocumentId}`;

/**
 * Usuario de la sesión, para rutas con `auth: false` (mismo criterio que pos-admin/mis-permisos):
 * así un médico que todavía tiene el rol de cliente puede saber en qué va su cuenta sin que
 * haya que dar permisos nuevos al rol Authenticated en el admin.
 */
export async function usuarioDeSesion(strapi: any, ctx: any): Promise<{ id: number; documentId: string; email: string } | null> {
  const header = ctx.request.header.authorization;
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return null;
  let id: number;
  try {
    const payload = await strapi.plugin("users-permissions").service("jwt").verify(header.slice("Bearer ".length));
    id = Number(payload?.id);
  } catch {
    return null;
  }
  if (!Number.isInteger(id) || id <= 0) return null;
  const u = await strapi.db.query(USER).findOne({ where: { id }, select: ["id", "documentId", "email", "blocked"] });
  // Bloqueada = sin sesión, como en la autenticación del plugin.
  if (!u || u.blocked) return null;
  return { id: u.id, documentId: u.documentId, email: u.email };
}
