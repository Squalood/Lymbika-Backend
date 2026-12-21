/**
 * 404 de verdad para archivos del admin que no existen (20-dic-2026).
 *
 * Strapi sirve el panel como SPA: cualquier ruta bajo /admin que no sea un archivo regresa el
 * index.html con 200. Para un .js eso es engañoso: el navegador recibe HTML y el panel muestra
 * «Something went wrong» ('text/html' is not a valid JavaScript MIME type), sin decir que el
 * archivo es de un deploy anterior. Con 404 el error es claro y src/admin/app.tsx recarga la
 * página una vez para traer el panel nuevo.
 */
const ARCHIVO = /^\/admin\/.+\.(m?js|css|map)$/;

export default () => async (ctx: any, next: () => Promise<void>) => {
  await next();
  if ((ctx.method === 'GET' || ctx.method === 'HEAD') && ARCHIVO.test(ctx.path) && /html/.test(ctx.type || '')) {
    ctx.status = 404;
    ctx.type = 'text/plain';
    ctx.body = 'No existe';
    ctx.set('Cache-Control', 'no-store');
  }
};
