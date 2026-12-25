/**
 * contar_cirugias(desde, hasta) (encargo LOS, punto 4): cirugías con fecha en
 * el rango (días de Ciudad Juárez, ambos incluidos), por especialista y por
 * hospital. No cuenta casos perdidos. Excluye casos de prueba en producción.
 * Desde el 25-dic-2026 también dice cuáles ya se hicieron (`cirugiaRealizadaEn`) y quién
 * refirió al paciente (`doctorReferente`). Sin montos: el dinero va en otro reporte.
 */

import { incluirCasosDePrueba } from "../../resumen/utils/datos";
import { diaLocal } from "../../case/utils/fechas";

export type ConteoCirugias = {
  desde: string;
  hasta: string;
  total: number;
  confirmadas: number;
  /** Con fecha de realización capturada. */
  realizadas: number;
  porReferente: Record<string, number>;
  porEspecialista: Record<string, number>;
  porHospital: Record<string, number>;
  casos: Array<{ folio: string; documentId: string; fecha: string; confirmada: boolean; realizada: boolean; especialista: string; referente: string; hospital: string }>;
  fuente: string;
};

export function agruparCirugias(filas: any[], desde: string, hasta: string): ConteoCirugias {
  const casos = filas
    .filter((c) => c.surgeryDate && c.estado !== "closed_lost")
    .map((c) => ({
      folio: c.caseNumber ?? "sin folio",
      documentId: c.documentId,
      fecha: diaLocal(c.surgeryDate),
      confirmada: Boolean(c.surgeryDateConfirmed),
      realizada: Boolean(c.cirugiaRealizadaEn),
      especialista: c.selected_doctor?.doctorName ?? "Sin especialista",
      referente: c.doctorReferente?.doctorName ?? "Sin médico referente",
      hospital: c.hospital?.hospitalName ?? "Sin hospital",
    }))
    .filter((c) => c.fecha >= desde && c.fecha <= hasta)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const cuenta = (k: "especialista" | "hospital" | "referente") =>
    casos.reduce<Record<string, number>>((acc, c) => ((acc[c[k]] = (acc[c[k]] ?? 0) + 1), acc), {});
  return {
    desde,
    hasta,
    total: casos.length,
    confirmadas: casos.filter((c) => c.confirmada).length,
    realizadas: casos.filter((c) => c.realizada).length,
    porEspecialista: cuenta("especialista"),
    porReferente: cuenta("referente"),
    porHospital: cuenta("hospital"),
    casos,
    fuente: "Casos de Operación con fecha de cirugía (surgeryDate); excluye casos perdidos. Realizada = tiene cirugiaRealizadaEn.",
  };
}

export async function contarCirugias(strapi: any, desde: string, hasta: string, filtroDoctor: any = null) {
  const and: any[] = [{ surgeryDate: { $notNull: true } }];
  if (!incluirCasosDePrueba()) and.push({ isTest: { $ne: true } });
  if (filtroDoctor) and.push(filtroDoctor);
  // Margen de un día a cada lado por la zona horaria; el filtro fino es por día local.
  and.push({ surgeryDate: { $gte: `${desde}T00:00:00.000Z` } });
  const filas = await strapi.db.query("api::case.case").findMany({
    where: { $and: and },
    select: ["documentId", "caseNumber", "estado", "surgeryDate", "surgeryDateConfirmed", "cirugiaRealizadaEn"],
    populate: { selected_doctor: { select: ["doctorName"] }, doctorReferente: { select: ["doctorName"] }, hospital: { select: ["hospitalName"] } },
  });
  return agruparCirugias(filas, desde, hasta);
}
