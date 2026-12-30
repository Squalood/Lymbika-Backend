/**
 * agenda-medico controller.
 *
 * GET /agendas?especialidad=&doctor=&q=  →  agendas activas con su médico y
 * especialidades. `especialidad` y `q` se comparan sin acentos contra las
 * especialidades del médico (doctor.services) y su nombre; `doctor` es el
 * documentId exacto. Entra quien tiene `case.find` (lo exige la ruta).
 *
 * `horario` es JSON por día de la semana, en hora de Ciudad Juárez:
 *   { "lun": [["09:00","14:00"], ["16:00","19:00"]], "mar": [["09:00","14:00"]] }
 * Días: dom lun mar mie jue vie sab. Sin horario, el asistente no calcula
 * huecos aunque el calendario tenga espacio.
 */

import { factories } from "@strapi/strapi";

const UID = "api::agenda-medico.agenda-medico";

const normalizar = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const palabras = (q: string) =>
  normalizar(q)
    .split(/[^a-z0-9ñ]+/)
    .filter((p) => p.length > 2 && !["de", "del", "con", "para", "medico", "medica", "doctor", "doctora", "dr", "dra"].includes(p));

export default factories.createCoreController(UID, ({ strapi }) => ({
  async find(ctx) {
    if (!ctx.state.user) return ctx.unauthorized();
    const especialidad = typeof ctx.query.especialidad === "string" ? ctx.query.especialidad.slice(0, 120) : "";
    const q = typeof ctx.query.q === "string" ? ctx.query.q.slice(0, 120) : "";
    const doctor = typeof ctx.query.doctor === "string" ? ctx.query.doctor.slice(0, 64) : "";

    const filas = await strapi.db.query(UID).findMany({
      where: { activo: { $ne: false }, ...(doctor ? { doctor: { documentId: doctor } } : {}) },
      populate: { doctor: { select: ["documentId", "doctorName", "slug"], populate: { services: { select: ["serviceName"] } } } },
      limit: 500,
    });

    const buscadas = palabras(`${especialidad} ${q}`);
    const resultado = filas
      .map((a: any) => {
        const especialidades = (a.doctor?.services ?? []).map((s: any) => s.serviceName).filter(Boolean);
        const texto = normalizar(`${a.doctor?.doctorName ?? ""} ${especialidades.join(" ")}`);
        const puntos = buscadas.filter((p) => texto.includes(p)).length;
        return { a, especialidades, puntos };
      })
      .filter((x) => buscadas.length === 0 || x.puntos > 0)
      .sort((x, y) => y.puntos - x.puntos || String(x.a.doctor?.doctorName ?? "").localeCompare(String(y.a.doctor?.doctorName ?? "")));

    ctx.body = {
      data: resultado.map(({ a, especialidades }) => ({
        documentId: a.documentId,
        doctor: a.doctor ? { documentId: a.doctor.documentId, nombre: a.doctor.doctorName, slug: a.doctor.slug ?? null } : null,
        especialidades,
        tipo: a.tipo,
        calendarioId: a.tipo === "google" ? a.calendarioId ?? null : null,
        enlaceDoctoralia: a.enlaceDoctoralia ?? null,
        whatsapp: a.whatsapp ?? null,
        duracionMin: a.duracionMin ?? 30,
        horario: a.horario ?? null,
        notas: a.notas ?? null,
      })),
      meta: { total: resultado.length, fuente: "Agendas de médicos (Strapi › Asistente: contacto de agenda)." },
    };
  },
}));
