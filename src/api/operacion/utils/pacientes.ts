/**
 * Nombre del paciente para el equipo: completo, sin abreviar (identificación
 * correcta del paciente, buena práctica clínica). La usan «Mi trabajo», la
 * bandeja (GET /tareas?detalle=caso), el panel Hoy y los avisos dentro de la
 * app, para reconocer el pendiente sin folio. Las notificaciones de pantalla
 * bloqueada y lo que sale por correo o WhatsApp no lo llevan.
 */
export function nombrePaciente(n: unknown) {
  const limpio = String(n ?? "").trim().replace(/\s+/g, " ");
  return limpio || null;
}
