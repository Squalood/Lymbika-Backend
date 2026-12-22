/**
 * Primer pago de la cirugía desde la página (Dr. Parra, 22-dic-2026: «que se pudiera culminar
 * inclusive el primer pago sin humanos intermedios»). Monto fijo de $899 MXN que incluye la
 * consulta de valoración y se descuenta del precio de la cirugía. Si el paciente no se opera, se
 * le devuelve menos la consulta (el equipo reembolsa desde Stripe y marca `pagoEstado: reembolsado`).
 * Con tarjeta o, si se activa en el Dashboard de Stripe, transferencia (SPEI).
 */
export const MONTO_PRIMER_PAGO = 899;

export const TEXTO_POLITICA =
  "Incluye tu consulta de valoración y se descuenta del precio de tu cirugía. Si no te operas, te devolvemos el pago menos la consulta.";

/** Lo que el paciente ve de su pago en «Mi caso». */
export function pagoPublico(caso: { pagoEstado?: string | null; pagoMonto?: unknown; pagoFecha?: string | null }) {
  if (!caso.pagoEstado) return null;
  return {
    estado: caso.pagoEstado,
    monto: caso.pagoMonto != null ? Number(caso.pagoMonto) : null,
    fecha: caso.pagoFecha ?? null,
  };
}
