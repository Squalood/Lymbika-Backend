/**
 * Registro corto del médico (30-dic-2026, Dr. Parra: «el general debe ser súper fácil y activarlo
 * fácil»): nombre, WhatsApp, cédula, su especialidad y la foto de su cédula. Lógica pura.
 *
 * Los datos quedan en `user.membreteMedico` (privado): así su cédula ya sale en la receta y no la
 * escribe dos veces. La foto de la cédula NO se guarda: va adjunta al correo, como en alta-medico
 * (la biblioteca de medios se sirve con URL pública). Nada de esto da rol ni acceso a pacientes.
 */
import { AltaInvalida, MAX_BYTES_ARCHIVO, type ArchivoAlta } from "../../alta-medico/utils/alta-medico";

export const GENERAL = "Medicina general";

export type DatosSolicitud = { nombre: string; cedula: string; whatsapp: string; especialidad: string };

const limpio = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function validarSolicitud(body: Record<string, unknown>): DatosSolicitud {
  const nombre = limpio(body.nombre, 120);
  const cedula = limpio(body.cedula, 20).replace(/\D/g, "");
  const whatsapp = limpio(body.whatsapp, 24).replace(/\D/g, "").replace(/^52(?=\d{10}$)/, "");
  if (nombre.length < 5 || !nombre.includes(" ")) throw new AltaInvalida("Escribe tu nombre completo.");
  if (whatsapp.length !== 10) throw new AltaInvalida("El WhatsApp debe tener 10 dígitos.");
  if (cedula.length < 6 || cedula.length > 10) throw new AltaInvalida("La cédula profesional debe tener de 6 a 10 dígitos.");
  if (body.consentimiento !== true && body.consentimiento !== "true") throw new AltaInvalida("Necesitamos tu autorización para verificar tu cédula.");
  return { nombre, cedula, whatsapp, especialidad: limpio(body.especialidad, 80) || GENERAL };
}

export function validarFotoCedula(a: ArchivoAlta | null) {
  if (!a) throw new AltaInvalida("Sube la foto de tu cédula.");
  if (!a.mime.startsWith("image/") && a.mime !== "application/pdf") throw new AltaInvalida("La cédula debe ser una foto o un PDF.");
  if (a.bytes > MAX_BYTES_ARCHIVO) throw new AltaInvalida("La foto debe pesar máximo 8 MB.");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function correoSolicitud(d: DatosSolicitud, email: string, configuracionUrl: string) {
  const filas: Array<[string, string]> = [["Nombre", d.nombre], ["Especialidad", d.especialidad], ["Cédula profesional", d.cedula], ["WhatsApp", d.whatsapp], ["Correo", email]];
  const pasos = "Compara la foto adjunta con el registro de cédulas. Si coincide, actívalo en Configuración › Doctores. La foto queda solo en este correo.";
  return {
    asunto: `Activar médico · ${d.nombre}`,
    texto: [...filas.map(([k, v]) => `${k}: ${v}`), "", pasos, configuracionUrl].join("\n"),
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111;max-width:560px"><h2 style="margin:0 0 12px">${esc(d.nombre)}</h2><table>${filas
      .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#555">${k}</td><td>${esc(v)}</td></tr>`)
      .join("")}</table><p>${pasos}</p><a href="${esc(configuracionUrl)}">Abrir Configuración</a></div>`,
  };
}

// Límite por cuenta (en memoria, como los demás): cada envío manda un correo.
const VENTANA_MS = 60 * 60 * 1000;
const envios = new Map<number, number[]>();
export function excedeLimiteSolicitud(userId: number, ahora = Date.now()) {
  const recientes = (envios.get(userId) ?? []).filter((t) => ahora - t < VENTANA_MS);
  const excede = recientes.length >= 5;
  if (!excede) recientes.push(ahora);
  envios.set(userId, recientes);
  return excede;
}
