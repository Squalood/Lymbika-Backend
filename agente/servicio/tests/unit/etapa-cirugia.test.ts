/** Capturar la cirugía realizada pasa el caso a seguimiento (25-dic-2026). */
import { describe, expect, it } from "vitest";
import { etapaPorCirugiaRealizada } from "../../../../src/api/case/utils/etapa-cirugia.ts";

const base = { nueva: "2026-12-20", anterior: null, estado: "in_decision", trajoEstado: false, hoy: "2026-12-25" };

describe("etapa por cirugía realizada", () => {
  it("antes de operar pasa a seguimiento", () => {
    for (const estado of ["new", "in_coordination", "in_assessment", "in_decision", "scheduled", "in_surgery"])
      expect(etapaPorCirugiaRealizada({ ...base, estado })).toBe("in_follow_up");
    expect(etapaPorCirugiaRealizada({ ...base, nueva: "2026-12-25" })).toBe("in_follow_up");
  });

  it("no toca casos cerrados ni ya en seguimiento", () => {
    for (const estado of ["in_follow_up", "closed_won", "closed_lost", null])
      expect(etapaPorCirugiaRealizada({ ...base, estado })).toBeNull();
  });

  it("solo cuando la fecha pasa de vacía a una que no es futura", () => {
    expect(etapaPorCirugiaRealizada({ ...base, anterior: "2026-12-19" })).toBeNull();
    expect(etapaPorCirugiaRealizada({ ...base, nueva: "2026-12-26" })).toBeNull();
    expect(etapaPorCirugiaRealizada({ ...base, nueva: "" })).toBeNull();
    expect(etapaPorCirugiaRealizada({ ...base, nueva: null })).toBeNull();
  });

  it("si la petición trae etapa, manda la del equipo", () => {
    expect(etapaPorCirugiaRealizada({ ...base, trajoEstado: true })).toBeNull();
  });
});
