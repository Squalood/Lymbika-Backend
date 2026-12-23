/**
 * Conocimiento organizacional. Fuente: el contexto de empresa vigente
 * (contexto-empresa, lo edita dirección en Configuración); si aún no hay, el
 * documento V3 del servicio del asistente queda de respaldo.
 * Revisión de Adrián, C6: quién puede leerlo y registro de cada lectura.
 *
 * - POST /operacion/conocimiento/lectura   el servicio del asistente lo llama con
 *   el JWT de quien pregunta, ANTES de entregar el documento al modelo. Decide
 *   aquí (no en el servicio ni en el modelo) si esa persona puede verlo y deja
 *   en la bitácora quién y cuándo, también si se le negó. Si no se puede
 *   registrar, la petición falla y el servicio no entrega el documento.
 * - GET  /operacion/conocimiento/lecturas  dirección consulta ese registro.
 *
 * Pueden leerlo: integrantes del equipo con nivel asignado en Configuración
 * (NIVELES_CONOCIMIENTO), no bloqueados y que no sean especialistas (usuario
 * ligado a un doctor). Tener `case.find` no basta: hoy lo tienen también los
 * cajeros del POS (revisión B1).
 *
 * El registro es una fila `actividad` de tipo `sistema`, sin caso, con opKey
 * `conocimiento:…`: inmutable, y fuera de la bitácora de cualquier caso.
 */

import crypto from "node:crypto";
import { CAMPOS_USUARIO, doctorDelUsuario, esDoctor, nombreDeUsuario } from "../../case/utils/alcance";
import { contextoVigente, seccionesPara, textoContexto } from "../../contexto-empresa/utils/contexto";

const ACT = "api::actividad.actividad";
const USER = "plugin::users-permissions.user";
const PREFIJO = "conocimiento:";

/** Niveles del equipo que pueden leer el documento (todos los de Configuración; los especialistas no tienen nivel o se excluyen aparte). */
export const NIVELES_CONOCIMIENTO = ["operativo", "control", "tecnico", "direccion_medica", "direccion"] as const;
const NIVELES_QUE_AUDITAN = ["direccion", "direccion_medica"];

type Perfil = { nivelEquipo?: string | null; blocked?: boolean | null } | null;

/** Regla pura (para probarla sin Strapi): motivo del rechazo o null si puede. */
export function motivoSinAcceso(perfil: Perfil, esEspecialista: boolean): string | null {
  if (!perfil || perfil.blocked) return "sin_perfil";
  if (esEspecialista) return "especialista";
  if (!(NIVELES_CONOCIMIENTO as readonly string[]).includes(perfil.nivelEquipo ?? "")) return "sin_nivel";
  return null;
}

export default ({ strapi }) => ({
  async lectura(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const [perfil, doctor] = await Promise.all([
      strapi.db.query(USER).findOne({ where: { id: user.id }, select: ["nivelEquipo", "blocked", "veConfidencial"] }),
      doctorDelUsuario(strapi, user.id),
    ]);
    const motivo = motivoSinAcceso(perfil, esDoctor(doctor));
    const fecha = new Date();

    // Primero se registra; si esto falla, lanza y no se responde "permitido".
    await strapi.service(ACT).registrar({
      casoDocumentId: null,
      autorId: user.id,
      tipo: "sistema",
      texto: motivo ? "Conocimiento organizacional: consulta denegada" : "Conocimiento organizacional: consulta",
      cambios: { recurso: "conocimiento_organizacional", resultado: motivo ? "denegada" : "permitida", ...(motivo ? { motivo } : {}), nivel: perfil?.nivelEquipo ?? null },
      opKey: `${PREFIJO}${user.id}:${fecha.getTime()}:${crypto.randomUUID().slice(0, 8)}`,
      fecha,
    });

    if (motivo) {
      return ctx.forbidden(
        motivo === "especialista"
          ? "La guía organizacional es para el equipo interno; los especialistas no tienen acceso."
          : "La guía organizacional es solo para integrantes del equipo con nivel asignado en Configuración.",
      );
    }
    // Contexto de empresa vigente, sin las secciones confidenciales si esta persona no ve lo confidencial.
    const contexto = await contextoVigente(strapi).catch(() => null);
    const visibles = contexto ? seccionesPara(contexto.secciones, perfil?.veConfidencial === true) : [];
    ctx.body = {
      data: {
        permitido: true,
        registradoEn: fecha.toISOString(),
        contexto: contexto && visibles.length ? { version: contexto.version, actualizado: contexto.actualizado, texto: textoContexto(visibles) } : null,
      },
    };
  },

  async lecturas(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const u = await strapi.db.query(USER).findOne({ where: { id: user.id }, select: ["nivelEquipo", "blocked"] });
    if (!u || u.blocked || !NIVELES_QUE_AUDITAN.includes(u.nivelEquipo)) {
      return ctx.forbidden("Solo dirección consulta quién leyó la guía organizacional.");
    }
    const limit = Math.min(500, Math.max(1, Number(ctx.query?.limit) || 100));
    const filas = await strapi.db.query(ACT).findMany({
      where: { tipo: "sistema", caso: { id: { $null: true } }, opKey: { $startsWith: PREFIJO } },
      orderBy: [{ fecha: "desc" }, { id: "desc" }],
      limit,
      select: ["fecha", "cambios"],
      populate: { autor: { select: CAMPOS_USUARIO } },
    });
    ctx.body = {
      data: filas.map((f: any) => ({
        quien: f.autor ? nombreDeUsuario(f.autor) : null,
        quienId: f.autor?.documentId ?? null,
        cuando: f.fecha,
        resultado: f.cambios?.resultado ?? null,
        motivo: f.cambios?.motivo ?? null,
      })),
    };
  },
});
