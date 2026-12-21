import type { StrapiApp } from '@strapi/strapi/admin';

/**
 * Recarga sola el panel cuando una pantalla pide un archivo de un deploy anterior (20-dic-2026).
 *
 * El admin baja el código de cada pantalla (Products, POS…) la primera vez que se abre. Si la
 * pestaña quedó abierta desde antes de un deploy o de un reinicio de Render, pide archivos que
 * ya no existen; el servidor contesta con el HTML del panel y salía «Something went wrong» con
 * "'text/html' is not a valid JavaScript MIME type". Vite avisa con `vite:preloadError`: se
 * recarga la página una vez (la marca en sessionStorage evita un ciclo si el archivo de verdad
 * falta) y la recarga trae el panel nuevo.
 */
const MARCA = 'lymbika-admin-recargado';

function recargarUnaVez(evento?: Event) {
  try {
    const ultima = Number(sessionStorage.getItem(MARCA) || 0);
    if (Date.now() - ultima < 60_000) return; // ya se recargó hace poco: dejar que Strapi muestre el error
    sessionStorage.setItem(MARCA, String(Date.now()));
    if (sessionStorage.getItem(MARCA) === null) return;
  } catch {
    return; // sin sessionStorage no hay marca: mejor no recargar que arriesgar un ciclo
  }
  evento?.preventDefault();
  window.location.reload();
}

export default {
  config: {
    locales: [],
  },
  bootstrap(_app: StrapiApp) {
    window.addEventListener('vite:preloadError', (e) => recargarUnaVez(e));
    // Por si el import no pasó por el ayudante de Vite: mismo caso, otro mensaje.
    window.addEventListener('unhandledrejection', (e) => {
      const texto = String((e.reason && (e.reason.message || e.reason)) || '');
      if (/dynamically imported module|not a valid JavaScript MIME type|Importing a module script failed/i.test(texto)) recargarUnaVez(e);
    });
  },
};
