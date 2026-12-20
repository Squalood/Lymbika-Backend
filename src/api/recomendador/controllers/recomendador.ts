import Anthropic from '@anthropic-ai/sdk';
import { ChatNoDisponible, conversar, type MensajeChat } from '../utils/chat';
import { ipDe, registrar } from '../utils/limite';
import { encendido } from '../utils/reglas';
import { cabeFoto, fotoDe, FotoNoDisponible, leerFoto } from '../utils/receta-foto';

/**
 * POST /api/recomendador/chat — { mensajes: [{ rol: "usuario" | "asistente", texto }] }
 *   → { respuesta, productos }
 *
 * Errores con código estable para el frontend: `{ error: { code } }`
 * - APAGADO (503): RECOMENDADOR_ACTIVO no está en true.
 * - LIMITE (429): pasó el límite de mensajes (por visitante o el tope diario global).
 * - NO_DISPONIBLE (503): falló Claude o falta la API key.
 * - INVALIDO (400): el cuerpo no tiene la forma esperada.
 *
 * Del cuerpo solo se lee `mensajes`; cualquier otro campo se descarta.
 */

const MAX_MENSAJES = 12;
const MAX_TEXTO = { usuario: 1000, asistente: 3000 };

function error(ctx: any, status: number, code: string) {
  ctx.status = status;
  ctx.body = { error: { code } };
}

/** Valida el historial y se queda con los últimos 12 mensajes, empezando por el cliente. */
function historialDe(body: any): MensajeChat[] | null {
  const mensajes = body?.mensajes;
  if (!Array.isArray(mensajes) || !mensajes.length || mensajes.length > 40) return null;
  const limpios: MensajeChat[] = [];
  for (const m of mensajes) {
    if (!m || (m.rol !== 'usuario' && m.rol !== 'asistente') || typeof m.texto !== 'string') return null;
    const texto = m.texto.trim();
    if (!texto || texto.length > MAX_TEXTO[m.rol as 'usuario' | 'asistente']) return null;
    limpios.push({ rol: m.rol, texto });
  }
  if (limpios[limpios.length - 1].rol !== 'usuario') return null;
  const recientes = limpios.slice(-MAX_MENSAJES);
  while (recientes.length && recientes[0].rol !== 'usuario') recientes.shift();
  return recientes;
}

export default {
  async chat(ctx: any) {
    if (!encendido('RECOMENDADOR_ACTIVO')) return error(ctx, 503, 'APAGADO');

    const historial = historialDe(ctx.request.body);
    if (!historial) return error(ctx, 400, 'INVALIDO');

    if (registrar(ipDe(ctx))) return error(ctx, 429, 'LIMITE');

    const inicio = Date.now();
    try {
      const r = await conversar(historial);
      // Solo métricas: nunca el texto de la conversación (son datos de salud).
      strapi.log.info(`[recomendador] ${JSON.stringify({ ...r.uso, ms: Date.now() - inicio, tarjetas: r.productos.length })}`);
      ctx.body = { respuesta: r.respuesta, productos: r.productos };
    } catch (err: any) {
      const detalle = err instanceof Anthropic.APIError ? `API ${err.status}` : err instanceof ChatNoDisponible ? err.message : err?.message;
      strapi.log.error(`[recomendador] falló: ${detalle}`);
      return error(ctx, 503, 'NO_DISPONIBLE');
    }
  },
  /**
   * POST /api/recomendador/receta-foto — { imagen: "data:image/jpeg;base64,…" }
   *   → { legible, medicamentos: [{ nombre, presentacion }] }
   * Pública (auth: false) para las páginas de farmacia: solo lee la foto, no guarda nada ni
   * da precios. Errores: INVALIDO (400), LIMITE (429), NO_DISPONIBLE (503).
   */
  async recetaFoto(ctx: any) {
    const foto = fotoDe(ctx.request.body);
    if (!foto) return error(ctx, 400, 'INVALIDO');
    if (!cabeFoto(ipDe(ctx))) return error(ctx, 429, 'LIMITE');

    const inicio = Date.now();
    try {
      const r = await leerFoto(foto);
      // Solo métricas: nunca la foto ni lo que se leyó (son datos de salud).
      strapi.log.info(`[receta-foto] ${JSON.stringify({ ...r.uso, ms: Date.now() - inicio, leidos: r.lectura.medicamentos.length })}`);
      ctx.set('Cache-Control', 'no-store');
      ctx.body = r.lectura;
    } catch (err: any) {
      const detalle = err instanceof Anthropic.APIError ? `API ${err.status}` : err instanceof FotoNoDisponible ? err.message : err?.message;
      strapi.log.error(`[receta-foto] falló: ${detalle}`);
      return error(ctx, 503, 'NO_DISPONIBLE');
    }
  },
};
