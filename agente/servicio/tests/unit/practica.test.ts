/** Modo práctica del doctor: apertura, vencimiento, resumen y lo que ve la página pública. */
import { describe, expect, it } from "vitest";
import { unirCitas } from "../../../../src/api/cita/utils/del-medico.ts";
import { HORAS_MAXIMAS, datosApertura, estadoPublico, resumen, validarApertura, vencida } from "../../../../src/api/practica/utils/practica.ts";

const AHORA = new Date("2026-12-18T16:00:00Z");
const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000).toISOString();

describe("modo práctica", () => {
  it("valida la apertura", () => {
    expect(validarApertura({})).toEqual({ modalidad: "consultorio", minutos: null });
    expect(validarApertura({ modalidad: "videollamada" })).toEqual({ modalidad: "videollamada", minutos: null });
    expect(validarApertura({ minutos: 30 })).toEqual({ modalidad: "consultorio", minutos: 30 });
    expect(validarApertura({ minutos: 2 })).toHaveProperty("error");
    expect(validarApertura({ minutos: 500 })).toHaveProperty("error");
    expect(validarApertura({ minutos: 12.5 })).toHaveProperty("error");
    expect(validarApertura({ modalidad: "casa" })).toHaveProperty("error");
    expect(validarApertura({ modalidad: "videollamada", minutos: 20 })).toHaveProperty("error");
  });

  it("en camino guarda la hora estimada; en el consultorio, la llegada", () => {
    const camino = datosApertura({ modalidad: "consultorio", minutos: 30 }, AHORA);
    expect(camino.estado).toBe("en_camino");
    expect(camino.llegadaEstimada).toBe("2026-12-18T16:30:00.000Z");
    expect(camino.llegoEn).toBeNull();
    const ya = datosApertura({ modalidad: "consultorio", minutos: null }, AHORA);
    expect(ya).toMatchObject({ estado: "activa", llegadaEstimada: null, llegoEn: AHORA.toISOString() });
    expect(datosApertura({ modalidad: "videollamada", minutos: null }, AHORA).llegoEn).toBeNull();
  });

  it("se vence a las HORAS_MAXIMAS", () => {
    expect(vencida({ estado: "activa", abiertaEn: hace(HORAS_MAXIMAS * 60 - 1) }, AHORA)).toBe(false);
    expect(vencida({ estado: "activa", abiertaEn: hace(HORAS_MAXIMAS * 60 + 1) }, AHORA)).toBe(true);
    expect(vencida({ estado: "cerrada", abiertaEn: hace(10_000) }, AHORA)).toBe(false);
  });

  it("resume minutos atendiendo y retraso contra lo que dijo", () => {
    const r = resumen({ documentId: "a", estado: "cerrada", modalidad: "consultorio", abiertaEn: hace(300), llegadaEstimada: hace(270), llegoEn: hace(260), cerradaEn: hace(20) }, AHORA);
    expect(r.minutos).toBe(240);
    expect(r.retraso).toBe(10);
    const abierta = resumen({ documentId: "b", estado: "activa", modalidad: "videollamada", abiertaEn: hace(45) }, AHORA);
    expect(abierta.minutos).toBe(45);
    expect(abierta.retraso).toBeNull();
    expect(resumen({ documentId: "c", estado: "en_camino", modalidad: "consultorio", abiertaEn: hace(10), llegadaEstimada: hace(-20) }, AHORA).minutos).toBe(0);
  });

  it("la página pública solo ve estado y hora estimada", () => {
    expect(estadoPublico(null, AHORA)).toEqual({ estado: "sin_practica", modalidad: null, llegadaEstimada: null });
    expect(estadoPublico({ estado: "en_camino", modalidad: "consultorio", abiertaEn: hace(5), llegadaEstimada: hace(-25) }, AHORA)).toEqual({ estado: "en_camino", modalidad: "consultorio", llegadaEstimada: hace(-25) });
    expect(estadoPublico({ estado: "activa", modalidad: "consultorio", abiertaEn: hace(60), llegadaEstimada: hace(30) }, AHORA)).toEqual({ estado: "activa", modalidad: "consultorio", llegadaEstimada: null });
    expect(estadoPublico({ estado: "activa", modalidad: "consultorio", abiertaEn: hace(HORAS_MAXIMAS * 60 + 5) }, AHORA).estado).toBe("sin_practica");
  });
});

describe("citas del médico de los dos lados (casos y agendador)", () => {
  const c = (caso: string | null, inicio: string, folio: string) => ({ caso, inicio, folio, paciente: "Sintética", telefono: null, confirmada: false });
  it("las junta por hora y la ligada a un caso sale una vez", () => {
    const deCasos = [c("c1", "2026-12-30T18:00:00.000Z", "LYM-1"), c("c2", "2026-12-30T16:00:00.000Z", "LYM-2")];
    const citas = [c(null, "2026-12-30T17:00:00.000Z", "CITA-1"), c("c1", "2026-12-30T19:00:00.000Z", "CITA-2"), c(null, "2026-12-30T20:00:00.000Z", "CITA-3")];
    expect(unirCitas(deCasos, citas).map((x) => x.folio)).toEqual(["LYM-2", "CITA-1", "CITA-2", "CITA-3"]);
  });
});
