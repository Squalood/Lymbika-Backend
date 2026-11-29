/**
 * resumen controller (sin content type)
 *
 * Endpoints para mostrar en el dashboard los mismos resúmenes que salen por
 * correo. Todo se calcula con código (utils/calculo.ts), sin IA. El alcance es
 * el del usuario del JWT: el especialista solo ve sus casos y nunca cotizaciones.
 */

import { doctorDelUsuario, esFechaValida } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { generarDiario, generarOrigen, generarSemanal } from "../utils/generar";

const MAX_DIAS_REPORTE = 400;

function fechaParam(ctx, nombre: string, porDefecto: string): string | null {
  const valor = ctx.query?.[nombre];
  if (valor === undefined || valor === "") return porDefecto;
  return esFechaValida(valor) ? valor : null;
}

export default {
  // GET /resumenes/diario?fecha=YYYY-MM-DD
  async diario(ctx) {
    if (!ctx.state.user) return ctx.unauthorized();
    const fecha = fechaParam(ctx, "fecha", hoyLocal());
    if (!fecha) return ctx.badRequest("fecha debe ser YYYY-MM-DD.");
    const doctor = await doctorDelUsuario(strapi, ctx.state.user.id);
    ctx.body = { data: await generarDiario(strapi, doctor, fecha) };
  },

  // GET /resumenes/semanal?fecha=YYYY-MM-DD (cualquier día; el periodo es la semana anterior)
  async semanal(ctx) {
    if (!ctx.state.user) return ctx.unauthorized();
    const fecha = fechaParam(ctx, "fecha", hoyLocal());
    if (!fecha) return ctx.badRequest("fecha debe ser YYYY-MM-DD.");
    const doctor = await doctorDelUsuario(strapi, ctx.state.user.id);
    ctx.body = { data: await generarSemanal(strapi, doctor, fecha) };
  },

  // GET /reportes/origen?desde=YYYY-MM-DD&hasta=YYYY-MM-DD (por defecto, últimos 90 días)
  async origen(ctx) {
    if (!ctx.state.user) return ctx.unauthorized();
    const hoy = hoyLocal();
    const hasta = fechaParam(ctx, "hasta", hoy);
    const desde = fechaParam(ctx, "desde", sumarDias(hasta ?? hoy, -89));
    if (!desde || !hasta || desde > hasta) return ctx.badRequest("desde/hasta deben ser YYYY-MM-DD y desde <= hasta.");
    if (desde < sumarDias(hasta, -MAX_DIAS_REPORTE)) return ctx.badRequest(`Rango máximo: ${MAX_DIAS_REPORTE} días.`);
    const doctor = await doctorDelUsuario(strapi, ctx.state.user.id);
    ctx.body = { data: await generarOrigen(strapi, doctor, desde, hasta) };
  },
};
