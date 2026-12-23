/**
 * Conteo de visitas y toques de las páginas de farmacia (dic-2026, pedido del Dr. Parra:
 * saber cuánta gente entra y qué botón toca, por punto).
 *
 * La página manda `{ pagina, eventos }` como texto plano (así el navegador no hace preflight y
 * `sendBeacon` funciona al salir). Se suma al total del día (hora de Juárez); no se guarda IP,
 * cookie ni nada del visitante. El equipo lo ve en `/conteos/resumen`.
 */

import { factories } from "@strapi/strapi";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { doctorDelUsuario, esDoctor } from "../../case/utils/alcance";
import { miembroPorId } from "../../operacion/utils/equipo";
import { ipDe } from "../../recomendador/utils/limite";
import { MAX_DIAS_RESUMEN, MAX_EVENTOS_DIA, MAX_PAGINAS_DIA, PAGINA, resumir, validarEnvio, type Fila } from "../utils/conteo";

// `as any` hasta que `strapi develop` regenere types/generated con la colección nueva.
const UID = "api::conteo.conteo" as any;
const TABLA = "conteos";
const DIA = /^\d{4}-\d{2}-\d{2}$/;

// Tope por visitante en memoria (un solo proceso en Render): una visita normal son 1–10 eventos.
const POR_HORA = 300;
const marcas = new Map<string, { hora: number; cuenta: number }>();
function excede(ip: string, n: number, ahora = Date.now()) {
  const hora = Math.floor(ahora / 3_600_000);
  const m = marcas.get(ip);
  const actual = m && m.hora === hora ? m : { hora, cuenta: 0 };
  if (actual.cuenta + n > POR_HORA) return true;
  actual.cuenta += n;
  marcas.set(ip, actual);
  if (marcas.size > 5000) for (const [k, v] of marcas) if (v.hora !== hora) marcas.delete(k);
  return false;
}

function cuerpoDe(ctx: any): unknown {
  const b = ctx.request.body;
  if (typeof b !== "string") return b;
  try {
    return JSON.parse(b);
  } catch {
    return null;
  }
}

/** Suma `n` al total del día; si aún no hay fila, la crea (respetando los topes). */
async function sumar(pagina: string, dia: string, evento: string, n: number) {
  const db = strapi.db.connection;
  const tocadas = await db(TABLA).where({ pagina, dia, evento }).increment("total", n);
  if (Number(tocadas) > 0) return;
  const [{ eventos }] = await db(TABLA).where({ pagina, dia }).countDistinct({ eventos: "evento" });
  if (Number(eventos) >= MAX_EVENTOS_DIA) return;
  const [{ paginas }] = await db(TABLA).where({ dia }).countDistinct({ paginas: "pagina" });
  if (Number(paginas) >= MAX_PAGINAS_DIA && !(await db(TABLA).where({ pagina, dia }).first())) return;
  await strapi.documents(UID).create({ data: { pagina, dia, evento, total: n } as any });
}

export default factories.createCoreController(UID, () => ({
  async sumar(ctx: any) {
    const envio = validarEnvio(cuerpoDe(ctx));
    if ("error" in envio) return ctx.badRequest(envio.error);
    const total = [...envio.eventos.values()].reduce((a, b) => a + b, 0);
    if (excede(ipDe(ctx), total)) {
      ctx.status = 429;
      ctx.body = { error: "demasiados eventos" };
      return;
    }
    const dia = hoyLocal();
    try {
      for (const [evento, n] of envio.eventos) await sumar(envio.pagina, dia, evento, n);
    } catch (e) {
      // Contar nunca debe romper la página: se registra y se contesta igual.
      strapi.log.warn(`[conteo] ${envio.pagina}: ${(e as Error).message}`);
    }
    ctx.status = 204;
  },

  /** `?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` (por omisión, los últimos 30 días) y `?pagina=` opcional (con sus subsitios). */
  async resumen(ctx: any) {
    const user = ctx.state.user;
    if (!user) return ctx.unauthorized();
    const [doctor, m] = await Promise.all([doctorDelUsuario(strapi, user.id), miembroPorId(strapi, user.id)]);
    if (esDoctor(doctor) && !(m && ["direccion", "direccion_medica", "control"].includes(m.nivel))) return ctx.forbidden("Los conteos de las páginas son del equipo de Lymbika.");
    const hoy = hoyLocal();
    const q = ctx.query ?? {};
    const hasta = DIA.test(String(q.hasta ?? "")) ? String(q.hasta) : hoy;
    let desde = DIA.test(String(q.desde ?? "")) ? String(q.desde) : sumarDias(hasta, -29);
    if (desde > hasta) return ctx.badRequest("desde va antes que hasta");
    if (desde < sumarDias(hasta, -(MAX_DIAS_RESUMEN - 1))) desde = sumarDias(hasta, -(MAX_DIAS_RESUMEN - 1));
    const pagina = PAGINA.test(String(q.pagina ?? "")) ? String(q.pagina) : null;
    const filas = (await strapi.documents(UID).findMany({
      // `?pagina=` trae esa página y sus subsitios (`rc-farma-delicias` incluye `rc-farma-delicias/estudios`).
      filters: { dia: { $gte: desde, $lte: hasta }, ...(pagina ? { $or: [{ pagina }, { pagina: { $startsWith: `${pagina}/` } }] } : {}) } as any,
      fields: ["pagina", "dia", "evento", "total"] as any,
      limit: 20_000,
    })) as unknown as Fila[];
    ctx.body = { data: { desde, hasta, paginas: resumir(filas) } };
  },
}));
