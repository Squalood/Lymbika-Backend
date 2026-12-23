/**
 * Acuerdos con los médicos que Lymbika administra (22-dic-2026, Dr. Parra:
 * «fungimos como administradora, operadora y asistente para ellos»; «se les
 * cobra 200 pesos por consulta, excepto a la Dra. Iracheta»).
 *
 * El cobro de la consulta es del médico: Lymbika lo administra y le liquida.
 * Lo de Lymbika es una cuota fija por consulta (y, si se acuerda, por
 * procedimiento). Se guardan en `ajuste-operacion.acuerdos`; sin guardar,
 * valen los de arranque de abajo. Honorarios: solo dirección los ve.
 */

import type { LineaPOS, VentaConLineas } from "./metricas-pos";

export type AcuerdoMedico = { doctor: string; nombre: string; cuotaConsulta: number | null; cuotaProcedimiento: number | null };
export type Acuerdos = {
  /** Farmacia (POS) donde se cobran las consultas de estos médicos. */
  farmacia: string;
  cuotaConsulta: number | null;
  cuotaProcedimiento: number | null;
  /** Médicos con acuerdo distinto al general (null = falta capturarlo). */
  medicos: AcuerdoMedico[];
};

/** De arranque: $200 por consulta en el Consultorio 631; la Dra. Iracheta tiene otro acuerdo (por capturar). */
export const ACUERDOS_INICIALES: Acuerdos = {
  farmacia: "Consultorio 631",
  cuotaConsulta: 200,
  cuotaProcedimiento: null,
  medicos: [{ doctor: "", nombre: "Iracheta", cuotaConsulta: null, cuotaProcedimiento: null }],
};

export class AcuerdoInvalido extends Error {}

const monto = (v: unknown, campo: string) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new AcuerdoInvalido(`${campo} debe ser un monto entre 0 y 1,000,000.`);
  return Math.round(n * 100) / 100;
};

export function normalizarAcuerdos(raw: unknown): Acuerdos {
  if (!raw || typeof raw !== "object") return ACUERDOS_INICIALES;
  const r = raw as any;
  const farmacia = typeof r.farmacia === "string" && r.farmacia.trim() ? r.farmacia.trim().slice(0, 80) : ACUERDOS_INICIALES.farmacia;
  const medicos = (Array.isArray(r.medicos) ? r.medicos : []).slice(0, 60).map((m: any, i: number) => {
    const nombre = typeof m?.nombre === "string" ? m.nombre.trim().slice(0, 80) : "";
    if (!nombre) throw new AcuerdoInvalido(`Falta el nombre del médico ${i + 1}.`);
    return {
      doctor: typeof m?.doctor === "string" ? m.doctor.slice(0, 40) : "",
      nombre,
      cuotaConsulta: monto(m?.cuotaConsulta, `La cuota por consulta de ${nombre}`),
      cuotaProcedimiento: monto(m?.cuotaProcedimiento, `La cuota por procedimiento de ${nombre}`),
    };
  });
  return { farmacia, cuotaConsulta: monto(r.cuotaConsulta, "La cuota general por consulta"), cuotaProcedimiento: monto(r.cuotaProcedimiento, "La cuota general por procedimiento"), medicos };
}

const sinAcento = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Acuerdo de un médico: el suyo (por documentId o por nombre) o el general. */
export function acuerdoDe(a: Acuerdos, doctorId: string | null, nombre: string | null): { cuotaConsulta: number | null; cuotaProcedimiento: number | null; propio: boolean } {
  const n = sinAcento(nombre ?? "");
  const m = a.medicos.find((x) => (doctorId && x.doctor === doctorId) || (x.nombre && n.includes(sinAcento(x.nombre))));
  return m ? { cuotaConsulta: m.cuotaConsulta, cuotaProcedimiento: m.cuotaProcedimiento, propio: true } : { cuotaConsulta: a.cuotaConsulta, cuotaProcedimiento: a.cuotaProcedimiento, propio: false };
}

const esProcedimiento = (l: LineaPOS) => l.servicioTipo === "procedure";
/** Línea de un médico: trae su tarifa (service-rate con doctor). */
export const esDelMedico = (l: LineaPOS) => Boolean(l.doctorId || l.doctorNombre);

/** Cuota de Lymbika por una línea de un médico, o null si el acuerdo no está capturado. */
export function cuotaDeLinea(a: Acuerdos, l: LineaPOS): number | null {
  const ac = acuerdoDe(a, l.doctorId ?? null, l.doctorNombre ?? null);
  const cuota = esProcedimiento(l) ? ac.cuotaProcedimiento : ac.cuotaConsulta;
  return cuota == null ? null : cuota * l.cantidad;
}

export type Liquidacion = {
  doctor: string;
  consultas: number;
  procedimientos: number;
  cobrado: number;
  cuotaLymbika: number | null;
  aLiquidar: number | null;
  falta: string | null;
};

/** Liquidación por médico en la farmacia del acuerdo: cuánto se cobró por su cuenta, la cuota de Lymbika y lo que le toca. */
export function liquidar(a: Acuerdos, ventas: VentaConLineas[]): Liquidacion[] {
  const objetivo = sinAcento(a.farmacia);
  const por = new Map<string, Liquidacion>();
  for (const v of ventas) {
    if (!sinAcento(v.farmacia).includes(objetivo) && !objetivo.includes(sinAcento(v.farmacia))) continue;
    for (const l of v.lineas) {
      if (!esDelMedico(l)) continue;
      const nombre = l.doctorNombre ?? "Médico sin nombre";
      const f = por.get(nombre) ?? { doctor: nombre, consultas: 0, procedimientos: 0, cobrado: 0, cuotaLymbika: 0, aLiquidar: 0, falta: null };
      if (esProcedimiento(l)) f.procedimientos += l.cantidad;
      else f.consultas += l.cantidad;
      f.cobrado += l.totalLinea;
      const c = cuotaDeLinea(a, l);
      if (c == null) {
        f.cuotaLymbika = null;
        f.falta = esProcedimiento(l) ? "Falta capturar su cuota por procedimiento" : "Falta capturar su cuota por consulta";
      } else if (f.cuotaLymbika != null) f.cuotaLymbika += c;
      por.set(nombre, f);
    }
  }
  return [...por.values()]
    .map((f) => ({ ...f, cobrado: Math.round(f.cobrado), cuotaLymbika: f.cuotaLymbika == null ? null : Math.round(f.cuotaLymbika), aLiquidar: f.cuotaLymbika == null ? null : Math.round(f.cobrado - f.cuotaLymbika) }))
    .sort((x, y) => y.cobrado - x.cobrado);
}
