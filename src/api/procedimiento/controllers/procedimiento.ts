/**
 * procedimiento controller — guía operativa.
 *
 * GET /procedimientos?q=&area=  →  los procedimientos activos que mejor
 * coinciden con la pregunta, con quién lo hace, a quién acudir (y su horario)
 * y la fuente de la información. Lo confidencial solo sale hacia quien lo ve
 * (`veConfidencial` del perfil). Entra quien tiene `case.find` (la ruta lo
 * exige), igual que el resto del asistente: no hace falta tener la jornada
 * capturada (antes sí, y en producción casi nadie la tenía → 403). Identidad
 * siempre del JWT.
 *
 * La búsqueda es determinística: cuenta cuántas palabras de la pregunta
 * aparecen (sin acentos) en título, cuándo aplica, pasos y fuente. La tabla es
 * pequeña (decenas de filas), así que se filtra en memoria.
 */

import { factories } from "@strapi/strapi";
import { CAMPOS_USUARIO } from "../../case/utils/alcance";
import { aMiembro, dentroDeHorario } from "../../operacion/utils/equipo";
import { AREAS } from "../../operacion/utils/tipos";

const UID = "api::procedimiento.procedimiento";
const MAX_RESULTADOS = 5;
const CAMPOS_PERFIL = [...CAMPOS_USUARIO, "horasJornada", "bloqueInicio", "bloqueFin", "areasTrabajo", "nivelEquipo"];
const VACIAS = new Set(["de", "la", "el", "los", "las", "un", "una", "que", "con", "para", "por", "en", "y", "o", "a", "al", "del", "como", "se", "mi", "me", "lo", "es", "hay", "donde", "quien"]);

const normalizar = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function palabras(q: string) {
  return normalizar(q)
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length > 2 && !VACIAS.has(p));
}

function persona(u: any, ahora: Date) {
  const m = aMiembro(u);
  if (!m) return u ? { nombre: u.username ?? null, areas: [], horario: null, disponibleAhora: null } : null;
  return { nombre: m.nombre, areas: m.areas, horario: `${m.inicio}–${m.fin}`, disponibleAhora: dentroDeHorario(m, ahora) };
}

export default factories.createCoreController(UID, ({ strapi }) => ({
  async find(ctx) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    // veConfidencial se lee del usuario aunque no tenga jornada capturada.
    const perfil = await strapi.db.query("plugin::users-permissions.user").findOne({ where: { id: user.id }, select: ["veConfidencial"] });
    const veConfidencial = Boolean(perfil?.veConfidencial);

    const q = typeof ctx.query.q === "string" ? ctx.query.q.slice(0, 300) : "";
    const area = typeof ctx.query.area === "string" ? ctx.query.area : null;
    if (area && !(AREAS as readonly string[]).includes(area)) return ctx.badRequest("area inválida.");

    const filas = await strapi.db.query(UID).findMany({
      where: {
        activo: { $ne: false },
        ...(area ? { area } : {}),
        ...(veConfidencial ? {} : { confidencial: { $ne: true } }),
      },
      populate: { responsable: { select: CAMPOS_PERFIL }, respaldo: { select: CAMPOS_PERFIL } },
      limit: 500,
    });

    const buscadas = palabras(q);
    const puntuadas = filas
      .map((p: any) => {
        const texto = normalizar([p.titulo, p.cuando, p.pasos, p.fuente].join(" "));
        const titulo = normalizar(p.titulo);
        const puntos = buscadas.reduce((n, w) => n + (texto.includes(w) ? 1 : 0) + (titulo.includes(w) ? 1 : 0), 0);
        return { p, puntos };
      })
      .filter((x) => buscadas.length === 0 || x.puntos > 0)
      .sort((a, b) => b.puntos - a.puntos || String(a.p.titulo).localeCompare(String(b.p.titulo)))
      .slice(0, MAX_RESULTADOS);

    const ahora = new Date();
    ctx.body = {
      data: puntuadas.map(({ p }) => ({
        documentId: p.documentId,
        titulo: p.titulo,
        area: p.area,
        cuando: p.cuando ?? null,
        pasos: p.pasos ?? null,
        fuente: p.fuente ?? null,
        enlace: p.enlace ?? null,
        responsable: persona(p.responsable, ahora),
        respaldo: persona(p.respaldo, ahora),
        escalamiento: p.escalamiento ?? null,
        confidencial: Boolean(p.confidencial),
        actualizado: p.updatedAt ?? null,
      })),
      meta: { total: puntuadas.length, fuente: "Guía operativa (Strapi › Procedimiento)." },
    };
  },
}));
