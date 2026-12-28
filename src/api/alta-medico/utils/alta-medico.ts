/**
 * Alta de médicos desde una liga pública (25-dic-2026, Dr. Parra: «que el doctor llene sus datos,
 * suba sus documentos y que nos lleguen por correo»).
 *
 * Lógica pura (validación, slug, correo) para probarla sin Strapi. El controller sube la foto,
 * deja la ficha del médico como BORRADOR (nunca publicada: la revisa y publica coordinación) y
 * manda el correo con la foto y los documentos adjuntos.
 *
 * Los documentos (cédula, título, constancia del consejo…) NO se guardan en Strapi: van solo
 * adjuntos al correo. La biblioteca de medios se sirve por CloudFront con URL pública y esos
 * documentos no deben quedar en una URL.
 */

export const MAX_BYTES_ARCHIVO = 8 * 1024 * 1024;
export const MAX_BYTES_TOTAL = 24 * 1024 * 1024;
export const MAX_DOCUMENTOS = 6;

export type DatosAlta = {
  nombre: string;
  especialidad: string;
  cedula: string;
  cedulaEspecialidad: string | null;
  whatsapp: string;
  correo: string;
  ciudad: string;
  consultorio: string | null;
  dias: string | null;
  horaInicio: string | null;
  horaFin: string | null;
  precioConsulta: number | null;
  idiomas: string | null;
  sobreMi: string | null;
};

export type ArchivoAlta = { nombre: string; mime: string; bytes: number };

export class AltaInvalida extends Error {}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const opcional = (v: unknown, max: number) => texto(v, max) || null;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Valida y limpia lo que mandó el formulario. Lanza AltaInvalida con un mensaje para el médico. */
export function validarAlta(body: Record<string, unknown>): DatosAlta {
  const nombre = texto(body.nombre, 120);
  const especialidad = texto(body.especialidad, 80);
  const cedula = texto(body.cedula, 20).replace(/\D/g, "");
  const whatsapp = texto(body.whatsapp, 20).replace(/\D/g, "").replace(/^52(?=\d{10}$)/, "");
  const correo = texto(body.correo, 120).toLowerCase();
  const ciudad = texto(body.ciudad, 80);
  if (nombre.length < 5) throw new AltaInvalida("Escribe tu nombre completo.");
  if (!especialidad) throw new AltaInvalida("Escribe tu especialidad.");
  if (cedula.length < 6 || cedula.length > 10) throw new AltaInvalida("La cédula profesional debe tener de 6 a 10 dígitos.");
  if (whatsapp.length !== 10) throw new AltaInvalida("El WhatsApp debe tener 10 dígitos.");
  if (!CORREO.test(correo)) throw new AltaInvalida("Revisa tu correo.");
  if (!ciudad) throw new AltaInvalida("Escribe la ciudad donde atiendes.");
  if (body.consentimiento !== "true" && body.consentimiento !== true) {
    throw new AltaInvalida("Necesitamos tu autorización para usar estos datos en tu perfil.");
  }
  const horaInicio = opcional(body.horaInicio, 5);
  const horaFin = opcional(body.horaFin, 5);
  if ((horaInicio && !HORA.test(horaInicio)) || (horaFin && !HORA.test(horaFin))) throw new AltaInvalida("Usa la hora como 09:00.");
  let precioConsulta: number | null = null;
  const precio = texto(body.precioConsulta, 10).replace(/[$,\s]/g, "");
  if (precio) {
    precioConsulta = Number(precio);
    if (!Number.isFinite(precioConsulta) || precioConsulta < 0 || precioConsulta > 20000) throw new AltaInvalida("Revisa el precio de la consulta.");
  }
  const cedulaEsp = texto(body.cedulaEspecialidad, 20).replace(/\D/g, "");
  return {
    nombre,
    especialidad,
    cedula,
    cedulaEspecialidad: cedulaEsp || null,
    whatsapp,
    correo,
    ciudad,
    consultorio: opcional(body.consultorio, 160),
    dias: opcional(body.dias, 120),
    horaInicio,
    horaFin,
    precioConsulta,
    idiomas: opcional(body.idiomas, 80),
    sobreMi: opcional(body.sobreMi, 1200),
  };
}

/** Revisa la foto (obligatoria, imagen) y los documentos (1 a 6, imagen o PDF). */
export function validarArchivos(foto: ArchivoAlta | null, documentos: ArchivoAlta[]) {
  if (!foto) throw new AltaInvalida("Sube una foto tuya.");
  if (!foto.mime.startsWith("image/")) throw new AltaInvalida("La foto debe ser una imagen (JPG o PNG).");
  if (documentos.length === 0) throw new AltaInvalida("Sube al menos tu cédula profesional.");
  if (documentos.length > MAX_DOCUMENTOS) throw new AltaInvalida(`Máximo ${MAX_DOCUMENTOS} documentos.`);
  for (const a of [foto, ...documentos]) {
    if (a !== foto && !a.mime.startsWith("image/") && a.mime !== "application/pdf") throw new AltaInvalida("Los documentos deben ser PDF o imagen.");
    if (a.bytes > MAX_BYTES_ARCHIVO) throw new AltaInvalida("Cada archivo debe pesar máximo 8 MB.");
  }
  if ([foto, ...documentos].reduce((n, a) => n + a.bytes, 0) > MAX_BYTES_TOTAL) throw new AltaInvalida("Entre todos los archivos, máximo 24 MB.");
}

export const normalNombre = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(dr|dra|doctor|doctora|lic)\b\.?/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Slug como los de las fichas que ya existen («dr-hiram-guerrero», «dra-dalilah-lara»). */
export function slugDe(nombre: string) {
  const base = normalNombre(nombre).replace(/ /g, "-").slice(0, 70);
  const prefijo = /^\s*dra\b/i.test(nombre) ? "dra" : "dr";
  return `${prefijo}-${base}`;
}

/** "HH:MM" → valor de un campo time de Strapi. */
export const horaStrapi = (h: string | null) => (h ? `${h}:00.000` : null);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Correo para coordinación: datos, qué pasó con la ficha y el enlace al admin. */
export function correoAlta(d: DatosAlta, ficha: { documentId: string; nueva: boolean; nombre: string }, adminUrl: string, documentos: number) {
  const url = `${adminUrl.replace(/\/$/, "")}/admin/content-manager/collection-types/api::doctor.doctor/${ficha.documentId}`;
  const filas: Array<[string, string | null]> = [
    ["Nombre", d.nombre],
    ["Especialidad", d.especialidad],
    ["Cédula profesional", d.cedula],
    ["Cédula de especialidad", d.cedulaEspecialidad],
    ["WhatsApp", d.whatsapp],
    ["Correo", d.correo],
    ["Ciudad", d.ciudad],
    ["Consultorio", d.consultorio],
    ["Días", d.dias],
    ["Horario", d.horaInicio && d.horaFin ? `${d.horaInicio} a ${d.horaFin}` : d.horaInicio || d.horaFin],
    ["Consulta", d.precioConsulta != null ? `$${d.precioConsulta.toLocaleString("es-MX")}` : null],
    ["Idiomas", d.idiomas],
    ["Sobre mí", d.sobreMi],
  ];
  const estado = ficha.nueva
    ? "Se creó su ficha como borrador (sin publicar) con su foto y estos datos. Revisa los documentos adjuntos, completa servicios y tarifas, y publícala."
    : `Ya existía la ficha «${ficha.nombre}»: no se tocó. Su foto nueva está en la biblioteca de medios; actualiza la ficha a mano si corresponde.`;
  const asunto = `Alta de médico · ${d.nombre} · ${d.especialidad}`;
  const html = `
<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:560px">
  <h2 style="margin:0 0 4px">${esc(d.nombre)}</h2>
  <p style="margin:0 0 16px;color:#555">${esc(d.especialidad)} · ${esc(d.ciudad)}</p>
  <p style="margin:0 0 16px;background:#eef3ff;padding:12px;border-radius:8px">${esc(estado)}</p>
  <table style="border-collapse:collapse;width:100%">${filas
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:6px 8px;color:#555;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:6px 8px">${esc(String(v))}</td></tr>`)
    .join("")}</table>
  <p style="margin:16px 0">Adjuntos: su foto y ${documentos} documento${documentos === 1 ? "" : "s"}. Los documentos no se guardaron en el sistema; quedan solo en este correo.</p>
  <a href="${url}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Abrir su ficha en el admin</a>
</div>`;
  const texto = [asunto, "", estado, "", ...filas.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), "", `Ficha: ${url}`].join("\n");
  return { asunto, html, texto };
}

// ── Límite por IP (en memoria, como el intake) ────────────────────────────────
const VENTANA_MS = 60 * 60 * 1000;
const MAX_POR_HORA = 4;
const porIp = new Map<string, number[]>();

export function excedeLimiteAlta(ip: string, ahora = Date.now()) {
  const recientes = (porIp.get(ip) ?? []).filter((t) => ahora - t < VENTANA_MS);
  if (recientes.length >= MAX_POR_HORA) {
    porIp.set(ip, recientes);
    return true;
  }
  recientes.push(ahora);
  porIp.set(ip, recientes);
  return false;
}
