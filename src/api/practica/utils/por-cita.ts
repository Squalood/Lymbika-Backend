/**
 * Perfil «por cita» (Dr. Parra, 21-dic-2026: «el cirujano de la torre es por cita, normalmente
 * solo atiende para cerrar cirugía o para operar, pero queremos también generarle consulta;
 * son dos perfiles de médicos distintos»). Para él el modo práctica no es «activar»: es su
 * agenda de valoraciones y su camino de la valoración a la cirugía, con sus propios casos
 * (`selected_doctor`). Función pura para probarla sin Strapi.
 */

import { diaLocal } from "../../case/utils/fechas";

export type CasoPorCita = {
  documentId: string;
  estado?: string | null;
  fullName?: string | null;
  phone?: string | null;
  caseNumber?: string | null;
  citaConsulta?: string | null;
  citaConfirmada?: boolean | null;
  surgeryDate?: string | null;
  quotePresented?: boolean | null;
  estadoContacto?: string | null;
  isTest?: boolean | null;
};

/** `caso` es null en las citas del agendador (colección `cita`) que no vienen de un caso. */
export type CitaProxima = { caso: string | null; inicio: string; paciente: string | null; telefono: string | null; confirmada: boolean; folio: string | null };
export type Embudo = { valoracion: number; decidiendo: number; programadas: number; operadosMes: number };

const VALORACION = new Set(["new", "in_coordination", "in_assessment"]);
const PROGRAMADA = new Set(["scheduled", "in_surgery"]);
const OPERADO = new Set(["in_follow_up", "closed_won"]);

export function porCita(casos: CasoPorCita[], ahora: Date, dias = 14): { proximas: CitaProxima[]; embudo: Embudo } {
  const vivos = casos.filter((c) => !c.isTest && c.estado !== "closed_lost" && c.estadoContacto !== "declino");
  const desde = ahora.getTime() - 30 * 60_000;
  const hasta = ahora.getTime() + dias * 86_400_000;
  const mes = diaLocal(ahora).slice(0, 7);
  const proximas = vivos
    .filter((c) => c.citaConsulta && new Date(c.citaConsulta).getTime() >= desde && new Date(c.citaConsulta).getTime() <= hasta)
    .sort((a, b) => new Date(a.citaConsulta!).getTime() - new Date(b.citaConsulta!).getTime())
    .slice(0, 12)
    .map((c) => ({ caso: c.documentId, inicio: new Date(c.citaConsulta!).toISOString(), paciente: String(c.fullName ?? "").trim() || null, telefono: c.phone ?? null, confirmada: Boolean(c.citaConfirmada), folio: c.caseNumber ?? null }));
  const embudo: Embudo = { valoracion: 0, decidiendo: 0, programadas: 0, operadosMes: 0 };
  for (const c of vivos) {
    const e = c.estado ?? "new";
    if (VALORACION.has(e)) embudo.valoracion++;
    else if (e === "in_decision") embudo.decidiendo++;
    else if (PROGRAMADA.has(e)) embudo.programadas++;
    else if (OPERADO.has(e) && c.surgeryDate && diaLocal(c.surgeryDate).slice(0, 7) === mes) embudo.operadosMes++;
  }
  return { proximas, embudo };
}
