/**
 * ¿Le llegó hoy el correo de las 8:00 a cada quien? (21-dic-2026, Dr. Parra:
 * «no llegó ningún email»). Cálculo puro: con el equipo que debe recibirlo,
 * las entregas `manana` de hoy y cómo está el servidor, dice por persona si
 * salió y, si no, por qué, en palabras que se pueden arreglar. Configuración ›
 * Rutinas lo muestra con el botón para reintentar.
 */
import type { Miembro } from "./equipo";

export type EntregaHoy = { destinatarioId: number | null; correo: string | null; creada: string };
export type Servidor = { cron: boolean; smtp: boolean; correoApagado: boolean };
export type EstadoPersona = { nombre: string; estado: string; texto: string; hora: string | null };

const TEXTO: Record<string, string> = {
  enviado: "Le llegó",
  sin_smtp: "No salió: el servidor no tiene correo configurado (SMTP_HOST en Render)",
  sin_correo: "No salió: su cuenta no tiene correo",
  fallido: "Falló el envío (revisar Resend)",
  apagado: "No salió: los correos de rutinas están apagados",
  duplicada: "No salió: ya había una igual",
};

export function estadoCorreoHoy(
  equipo: Miembro[],
  entregas: EntregaHoy[],
  servidor: Servidor,
  hora: (iso: string) => string,
): { personas: EstadoPersona[]; enviados: number; diagnostico: string | null } {
  const personas = equipo.map((m): EstadoPersona => {
    const suyas = entregas.filter((e) => e.destinatarioId === m.id);
    const e = suyas.find((x) => x.correo === "enviado") ?? suyas[suyas.length - 1];
    if (!e) {
      const texto = !servidor.cron ? "No corrió: las rutinas automáticas están apagadas (OPERACION_CRON)" : "Todavía no se genera";
      return { nombre: m.nombre, estado: servidor.cron ? "pendiente" : "sin_cron", texto, hora: null };
    }
    const estado = e.correo ?? "sin_smtp";
    return { nombre: m.nombre, estado, texto: TEXTO[estado] ?? `No salió (${estado})`, hora: hora(e.creada) };
  });
  const enviados = personas.filter((p) => p.estado === "enviado").length;
  return { personas, enviados, diagnostico: diagnostico(personas, servidor) };
}

/** La causa principal, una línea; null si a todos les llegó. */
function diagnostico(personas: EstadoPersona[], s: Servidor): string | null {
  if (!personas.length) return "Nadie del equipo tiene jornada capturada ni nivel de dirección: no hay a quién mandarlo.";
  if (personas.every((p) => p.estado === "enviado")) return null;
  if (!s.cron) return "Las rutinas automáticas están apagadas: falta OPERACION_CRON=true en Render. Mientras, usa «Mandar el de hoy».";
  if (s.correoApagado) return "Los correos de rutinas están apagados: enciende el interruptor de arriba (y revisa OPERACION_CORREO en Render).";
  if (!s.smtp) return "El servidor no tiene correo configurado (SMTP_HOST de Resend en Render): todo queda en el panel y no sale nada.";
  const sinCorreo = personas.filter((p) => p.estado === "sin_correo").length;
  const fallidos = personas.filter((p) => p.estado === "fallido").length;
  if (fallidos) return `A ${fallidos} les falló el envío: revisar la cuenta de Resend y luego «Reintentar».`;
  if (sinCorreo) return `${sinCorreo} no tienen correo en su cuenta: agrégalo en Configuración › Equipo.`;
  return null;
}
