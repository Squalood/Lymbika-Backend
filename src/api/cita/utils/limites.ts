/**
 * Límites de las rutas públicas del agendador. Viven en memoria (una sola instancia en Render),
 * igual que los del intake de casos: se reinician con cada despliegue.
 */

const VENTANA_MS = 10 * 60 * 1000;
const MAX_POR_VENTANA = 10;
const porIp = new Map<string, number[]>();

/** true si esa IP ya apartó o canceló demasiadas veces en los últimos 10 minutos. */
export function excedeLimite(ip: string): boolean {
  const ahora = Date.now();
  const recientes = (porIp.get(ip) ?? []).filter((t) => ahora - t < VENTANA_MS);
  if (recientes.length >= MAX_POR_VENTANA) {
    porIp.set(ip, recientes);
    return true;
  }
  recientes.push(ahora);
  porIp.set(ip, recientes);
  return false;
}

const filas = new Map<string, Promise<unknown>>();

/**
 * Ejecuta `fn` después de lo que ya esté en la fila de `clave` (un candado por médico): dos
 * pacientes que eligen la misma hora a la vez no la apartan los dos.
 */
export function enFila<T>(clave: string, fn: () => Promise<T>): Promise<T> {
  const previa = filas.get(clave) ?? Promise.resolve();
  const actual = previa.catch(() => undefined).then(fn);
  filas.set(clave, actual);
  actual.finally(() => {
    if (filas.get(clave) === actual) filas.delete(clave);
  }).catch(() => undefined);
  return actual;
}
