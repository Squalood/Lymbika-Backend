/**
 * Valida al encargado que autoriza vender abajo del costo: usuario y contraseña de una cuenta
 * activa cuyo rol tenga la casilla Pos-admin → autorizarBajoCosto. No abre sesión.
 */

const USER = 'plugin::users-permissions.user';
export const ACCION = 'api::pos-admin.pos-admin.autorizarBajoCosto';

// Freno a adivinar contraseñas: esta ruta no pasa por el límite de /auth/local. En memoria
// alcanza (un solo servidor) y se cuenta por la sesión que pide, no por la cuenta que prueban.
const MAX_FALLOS = 5;
const VENTANA_MS = 10 * 60 * 1000;
const fallos = new Map<string, number[]>();

type Resultado =
  | { ok: true; autorizacion: { usuario: string; usuarioId: number; motivo: string; fecha: string } }
  | { ok: false; motivo: string };

export async function validarAutorizacion(strapi: any, datos: any, sesion: number | undefined): Promise<Resultado> {
  const identifier = typeof datos?.identifier === 'string' ? datos.identifier.trim() : '';
  const password = typeof datos?.password === 'string' ? datos.password : '';
  const motivo = typeof datos?.motivo === 'string' ? datos.motivo.trim().slice(0, 500) : '';
  if (!identifier || !password) return { ok: false, motivo: 'Faltan el usuario y la contraseña del encargado' };
  if (motivo.length < 5) return { ok: false, motivo: 'Escribe el motivo de la autorización' };

  const clave = String(sesion ?? 'sin-sesion');
  const ahora = Date.now();
  const recientes = (fallos.get(clave) ?? []).filter((t) => ahora - t < VENTANA_MS);
  if (recientes.length >= MAX_FALLOS) {
    return { ok: false, motivo: 'Demasiados intentos fallidos. Espera 10 minutos para volver a autorizar' };
  }

  const user = await strapi.db.query(USER).findOne({
    where: {
      provider: 'local',
      // Hay usuarios guardados con un espacio al final.
      $or: [{ email: identifier.toLowerCase() }, { username: { $in: [identifier, `${identifier} `] } }],
    },
    populate: { role: { populate: { permissions: { select: ['action'] } } } },
  });
  const valida =
    !!user?.password &&
    (await strapi.plugin('users-permissions').service('user').validatePassword(password, user.password));
  if (!valida || user.blocked || user.confirmed === false) {
    fallos.set(clave, [...recientes, ahora]);
    return { ok: false, motivo: 'Usuario o contraseña del encargado incorrectos' };
  }
  if (!(user.role?.permissions ?? []).some((p: { action: string }) => p.action === ACCION)) {
    return { ok: false, motivo: `${user.username.trim()} no tiene permiso para autorizar ventas abajo del costo` };
  }
  fallos.delete(clave);
  return {
    ok: true,
    autorizacion: { usuario: user.username.trim(), usuarioId: user.id, motivo, fecha: new Date(ahora).toISOString() },
  };
}
