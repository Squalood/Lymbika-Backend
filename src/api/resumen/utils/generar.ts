/**
 * Arma los resúmenes y el reporte para un alcance (null = coordinación, ve todo).
 * Lo usan el controller (dashboard, con el JWT) y el cron de correo.
 */

import type { DoctorAsignado } from "../../case/utils/alcance";
import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import {
  HORAS_DETENIDO,
  diarioPorResponsable,
  reporteOrigen,
  resumenDiario,
  resumenSemanal,
} from "./calculo";
import { cargarActividades, cargarCasos } from "./datos";

export async function generarDiario(strapi: any, doctor: DoctorAsignado | null, hoy = hoyLocal(), ahora = new Date()) {
  const casos = await cargarCasos(strapi, doctor);
  const recientes = await cargarActividades(strapi, new Date(ahora.getTime() - HORAS_DETENIDO * 3600_000));
  const opciones = {
    hoy,
    ahora,
    conActividadReciente: new Set(recientes.map((a) => a.casoDocumentId)),
    incluirCotizaciones: !doctor,
  };
  return {
    total: resumenDiario(casos, opciones),
    porResponsable: diarioPorResponsable(casos, opciones),
  };
}

export async function generarSemanal(strapi: any, doctor: DoctorAsignado | null, hoy = hoyLocal()) {
  const casos = await cargarCasos(strapi, doctor);
  // Margen de un día antes del periodo: la bitácora guarda instantes UTC.
  const actividades = await cargarActividades(strapi, new Date(`${sumarDias(hoy, -16)}T00:00:00Z`), ["cambio_etapa"]);
  return resumenSemanal(casos, actividades, { hoy, incluirCotizaciones: !doctor });
}

export async function generarOrigen(strapi: any, doctor: DoctorAsignado | null, desde: string, hasta: string) {
  const casos = await cargarCasos(strapi, doctor);
  return reporteOrigen(casos, { desde, hasta });
}
