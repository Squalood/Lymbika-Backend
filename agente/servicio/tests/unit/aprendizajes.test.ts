/**
 * Aprendizajes (memoria con aprobación): sin datos de pacientes y alcance.
 */
import { describe, expect, it } from "vitest";
import { activosPara, datoDePaciente, MAX_ACTIVOS, type AprendizajeActivo } from "../../../../src/api/aprendizaje/utils/aprendizajes.ts";

describe("sin datos de pacientes", () => {
  const nombres = ["María Fernanda López Ruiz", "Juan Pérez"];
  it("deja pasar una regla de trabajo", () => {
    expect(datoDePaciente("Cuando confirmes una cita, manda el recordatorio un día antes por la mañana.", nombres)).toBeNull();
    expect(datoDePaciente("A Omar pásale primero las cotizaciones de cirugía de rodilla.", nombres)).toBeNull();
  });
  it("rechaza teléfono, correo, folio, nombre de paciente y datos clínicos", () => {
    expect(datoDePaciente("Llama al 656 123 4567 antes de las 10", nombres)).toMatch(/teléfono/);
    expect(datoDePaciente("Escribe a paciente@correo.com", nombres)).toMatch(/correo/);
    expect(datoDePaciente("En LYM-2026-000012 no ofrezcas descuento", nombres)).toMatch(/folio/);
    expect(datoDePaciente("Con maría fernanda confirma siempre por llamada", nombres)).toMatch(/nombre de un paciente/);
    expect(datoDePaciente("Con Juan Pérez confirma siempre por llamada", nombres)).toMatch(/nombre de un paciente/);
    expect(datoDePaciente("Si el paciente tiene fiebre, avisa", nombres)).toMatch(/clínico/);
    expect(datoDePaciente("Cuando el diagnóstico sea dudoso, espera", nombres)).toMatch(/clínico/);
  });
});

describe("alcance de los aprobados", () => {
  const a = (i: number, extra: Partial<AprendizajeActivo>): AprendizajeActivo => ({
    documentId: `a${i}`, texto: `Regla ${i}`, alcance: "equipo", area: null, personaId: null, aprobadoEn: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T10:00:00.000Z`, ...extra,
  });
  it("equipo para todos; persona solo para ella; área solo para quien la tiene", () => {
    const lista = [a(1, {}), a(2, { alcance: "persona", personaId: 7 }), a(3, { alcance: "area", area: "agenda" }), a(4, { alcance: "persona", personaId: 8 })];
    expect(activosPara(lista, { id: 7, areas: ["agenda"] }).map((x) => x.documentId).sort()).toEqual(["a1", "a2", "a3"]);
    expect(activosPara(lista, { id: 9, areas: ["seguimiento"] }).map((x) => x.documentId)).toEqual(["a1"]);
  });
  it(`máximo ${MAX_ACTIVOS}, los más recientes primero`, () => {
    const lista = Array.from({ length: 60 }, (_, i) => a(i, { aprobadoEn: new Date(Date.UTC(2026, 10, 1) + i * 3600_000).toISOString() }));
    const r = activosPara(lista, { id: 1, areas: [] });
    expect(r).toHaveLength(MAX_ACTIVOS);
    expect(r[0].documentId).toBe("a59");
  });
});
