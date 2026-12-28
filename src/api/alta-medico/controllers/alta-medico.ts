/**
 * POST /alta-medico (multipart): datos del médico + `foto` + `documentos` (1–6).
 * Ver utils/alta-medico.ts para qué se guarda y qué solo va por correo.
 */
import fs from "node:fs/promises";
import { AltaInvalida, correoAlta, excedeLimiteAlta, horaStrapi, normalNombre, slugDe, validarAlta, validarArchivos } from "../utils/alta-medico";

const DOCTOR = "api::doctor.doctor";

const lista = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean) as any[];
const info = (a: any) => ({ nombre: String(a.originalFilename ?? a.name ?? "archivo"), mime: String(a.mimetype ?? a.type ?? ""), bytes: Number(a.size) || 0 });

export default ({ strapi }) => ({
  async enviar(ctx) {
    const body = (ctx.request.body ?? {}) as Record<string, unknown>;
    // Honeypot: un bot llena todo; se le contesta como si hubiera salido bien.
    if (typeof body.website === "string" && body.website.trim()) {
      ctx.body = { ok: true };
      return;
    }
    const files = ctx.request.files ?? {};
    const foto = lista(files.foto)[0] ?? null;
    const documentos = lista(files.documentos);
    let datos;
    try {
      datos = validarAlta(body);
      validarArchivos(foto ? info(foto) : null, documentos.map(info));
    } catch (e) {
      if (e instanceof AltaInvalida) return ctx.badRequest(e.message);
      throw e;
    }
    // Después de validar: un médico que corrige un campo no gasta sus intentos.
    if (excedeLimiteAlta(ctx.request.ip)) return ctx.tooManyRequests("Demasiados envíos. Intenta en una hora o escríbenos por WhatsApp.");

    // ¿Ya tiene ficha? (por nombre sin «Dr.», acentos ni mayúsculas). Si sí, no se toca.
    const fichas = await strapi.db.query(DOCTOR).findMany({ select: ["documentId", "doctorName", "slug"], limit: 2000 });
    const buscado = normalNombre(datos.nombre);
    const existente = fichas.find((f: any) => normalNombre(String(f.doctorName ?? "")) === buscado) ?? null;

    let fotoId: number | null = null;
    try {
      const subida = await strapi.plugin("upload").service("upload").upload({ data: { fileInfo: { alternativeText: datos.nombre } }, files: foto });
      fotoId = (Array.isArray(subida) ? subida[0] : subida)?.id ?? null;
    } catch (error) {
      strapi.log.error("[alta-medico] no se pudo subir la foto", error);
    }

    let ficha = existente ? { documentId: existente.documentId, nueva: false, nombre: existente.doctorName } : null;
    if (!ficha) {
      const servicios = await strapi.db.query("api::service.service").findMany({ select: ["id", "documentId", "serviceName"], limit: 500 });
      const esp = normalNombre(datos.especialidad);
      const servicio = servicios.find((s: any) => normalNombre(String(s.serviceName ?? "")) === esp);
      let slug = slugDe(datos.nombre);
      if (fichas.some((f: any) => f.slug === slug)) slug = `${slug}-${datos.cedula.slice(-4)}`;
      const creada = await strapi.documents(DOCTOR).create({
        status: "draft",
        data: {
          doctorName: datos.nombre,
          slug,
          about: datos.sobreMi,
          languagesSpoken: datos.idiomas,
          location: [datos.consultorio, datos.ciudad].filter(Boolean).join(" · "),
          priceCon: datos.precioConsulta,
          credentials: `${datos.especialidad}. Cédula profesional ${datos.cedula}${datos.cedulaEspecialidad ? `. Cédula de especialidad ${datos.cedulaEspecialidad}` : ""}`.slice(0, 250),
          dayAvailable: datos.dias,
          startAvailability: horaStrapi(datos.horaInicio),
          closedAvailability: horaStrapi(datos.horaFin),
          contactButton: `52${datos.whatsapp}`,
          ...(fotoId ? { image: [fotoId] } : {}),
          ...(servicio ? { services: { connect: [{ documentId: servicio.documentId }] } } : {}),
        } as any,
      });
      ficha = { documentId: creada.documentId, nueva: true, nombre: datos.nombre };
    }

    // Correo con la foto y los documentos adjuntos (los documentos no se guardan en ningún otro lado).
    const para = (process.env.ALTA_MEDICO_EMAILS || process.env.CASE_NOTIFY_EMAILS || "").split(",").map((c) => c.trim()).filter(Boolean);
    let correo = false;
    if (process.env.SMTP_HOST && para.length) {
      try {
        const adjuntos = await Promise.all(
          [foto, ...documentos].map(async (a: any, i: number) => ({
            filename: i === 0 ? `foto-${info(a).nombre}` : info(a).nombre,
            content: await fs.readFile(a.filepath ?? a.path),
            contentType: info(a).mime,
          }))
        );
        const c = correoAlta(datos, ficha, strapi.config.get("server.url") ?? "", documentos.length);
        await strapi.plugin("email").service("email").send({ to: para, replyTo: datos.correo, subject: c.asunto, text: c.texto, html: c.html, attachments: adjuntos });
        correo = true;
      } catch (error) {
        strapi.log.error("[alta-medico] no se pudo mandar el correo", error);
      }
    }
    strapi.log.info(`[alta-medico] ${ficha.nueva ? "ficha nueva (borrador)" : "ficha existente"} ${ficha.documentId}; correo ${correo ? "enviado" : "NO enviado"}`);
    ctx.body = { ok: true, correo };
  },
});
