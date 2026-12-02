/**
 * Límite de mensajes del recomendador, en memoria.
 *
 * Funciona porque el backend corre en un solo proceso (Render). Si algún día corre en
 * varias instancias, cada una tendría su propio contador y el límite real se multiplicaría.
 * No es la defensa de costo principal: esa es el límite de gasto mensual de la API key del
 * bot en la consola de Anthropic (docs/recomendador.md). Esto evita que una sola persona o
 * un script se coma ese presupuesto.
 */

const numero = (v: string | undefined, porDefecto: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
};

const HORA = 60 * 60_000;
const DIA = 24 * HORA;

// Por visitante: una conversación normal son 3-6 mensajes.
const porHora = () => numero(process.env.RECOMENDADOR_LIMITE_HORA, 20);
const porDia = () => numero(process.env.RECOMENDADOR_LIMITE_DIA, 60);
// Entre todos los visitantes: a ~US$0.003 por mensaje con Haiku, 3,000 son ~US$9 al día.
const globalPorDia = () => numero(process.env.RECOMENDADOR_LIMITE_GLOBAL_DIA, 3000);

const visitas = new Map<string, number[]>();
let global: { dia: number; cuenta: number } = { dia: 0, cuenta: 0 };

export type Rechazo = 'visitante' | 'global';

/** Cuenta el mensaje si cabe; si no, dice qué límite se pasó. */
export function registrar(ip: string, ahora = Date.now()): Rechazo | null {
  const dia = Math.floor(ahora / DIA);
  if (global.dia !== dia) global = { dia, cuenta: 0 };
  if (global.cuenta >= globalPorDia()) return 'global';

  const marcas = (visitas.get(ip) ?? []).filter((t) => ahora - t < DIA);
  const enLaHora = marcas.filter((t) => ahora - t < HORA).length;
  if (enLaHora >= porHora() || marcas.length >= porDia()) {
    visitas.set(ip, marcas);
    return 'visitante';
  }
  marcas.push(ahora);
  visitas.set(ip, marcas);
  global.cuenta++;

  // Limpieza ocasional para que el mapa no crezca sin fin.
  if (visitas.size > 5000) {
    for (const [k, v] of visitas) if (!v.some((t) => ahora - t < DIA)) visitas.delete(k);
  }
  return null;
}

/**
 * IP del visitante. Con `proxy: true` (config/server.ts), Koa toma el primer valor de
 * X-Forwarded-For, que el cliente puede inventar. Se prefieren las cabeceras que pone el
 * borde de la red y, si no hay, el último valor de X-Forwarded-For, que agrega el proxy de
 * Render. Si aun así alguien la falsea, lo frena el tope global.
 */
export function ipDe(ctx: any): string {
  const h = ctx.request.headers ?? {};
  const borde = h['true-client-ip'] ?? h['cf-connecting-ip'];
  if (typeof borde === 'string' && borde) return borde.trim();
  const xff = typeof h['x-forwarded-for'] === 'string' ? h['x-forwarded-for'].split(',').map((s: string) => s.trim()).filter(Boolean) : [];
  return xff[xff.length - 1] ?? ctx.request.ip ?? 'desconocida';
}
