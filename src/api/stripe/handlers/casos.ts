'use strict';

import type { Resultado } from './orders';

const CASO_UID = 'api::case.case' as any;

/** Eventos del primer pago de un caso. Los async_* son de transferencia (SPEI), si se activa. */
export const EVENTOS_DE_CASO = new Set<string>([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
]);

export const esPagoDeCaso = (sesion: any) => sesion?.mode === 'payment' && sesion?.metadata?.tipo === 'caso';

/**
 * Marca el caso como pagado solo cuando el dinero está (`payment_status: paid`). Con transferencia,
 * `completed` llega antes de que pague: se espera a `async_payment_succeeded`. La sesión debe ser
 * la última que se creó para el caso, para que un pago viejo no se cuente dos veces.
 */
export async function manejarPagoCaso(evento: any): Promise<Resultado> {
  const sesion = evento.data.object;
  if (!esPagoDeCaso(sesion)) return { estado: 'ignorado', detalle: 'no es pago de caso' };

  const documentId = sesion.metadata?.caso;
  const caso: any = documentId
    ? await strapi.documents(CASO_UID).findOne({ documentId, fields: ['caseNumber', 'estado', 'pagoEstado', 'pagoSesion'] })
    : null;
  if (!caso) return { estado: 'ignorado', detalle: `caso ${documentId} no existe` };
  if (caso.pagoSesion !== sesion.id) return { estado: 'ignorado', detalle: `sesión vieja del caso ${caso.caseNumber}` };
  if (caso.pagoEstado === 'pagado') return { estado: 'ignorado', detalle: `${caso.caseNumber} ya estaba pagado` };

  const pagado =
    evento.type === 'checkout.session.async_payment_succeeded' ||
    (evento.type === 'checkout.session.completed' && sesion.payment_status === 'paid');
  if (!pagado) return { estado: 'ignorado', detalle: `${caso.caseNumber}: ${evento.type} (${sesion.payment_status})` };

  const monto = Number(sesion.amount_total ?? 0) / 100;
  await strapi.documents(CASO_UID).update({
    documentId,
    data: {
      pagoEstado: 'pagado',
      pagoMonto: monto,
      pagoFecha: new Date().toISOString(),
      // Solo avanza la etapa si el caso sigue al inicio; si el equipo ya lo movió, no se regresa.
      ...(['new', 'in_coordination'].includes(caso.estado) ? { estado: 'in_assessment' } : {}),
      patientNextStep: 'Recibimos tu primer pago. Te confirmamos por WhatsApp la fecha de tu valoración.',
      nextAction: `Primer pago recibido ($${monto.toLocaleString('es-MX')}): confirmar fecha de valoración con el paciente.`,
    } as any,
  });
  return { estado: 'procesado', detalle: `${caso.caseNumber} pagado ($${monto})` };
}
