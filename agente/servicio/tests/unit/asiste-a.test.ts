/** Quien asiste a un doctor (user.asisteA): alcance del doctor sin dejar de ser del equipo. */
import { describe, expect, it } from "vitest";
import { alcanceDe, esDoctor, filtroTareaDeAlcance } from "../../../../src/api/case/utils/alcance.ts";

const rodriguez = { documentId: "doc-rodriguez", doctorName: "Dr. Prueba Rodríguez" };
const otro = { documentId: "doc-otro", doctorName: "Dra. Prueba Otra" };

describe("asiste a un doctor", () => {
  it("sin doctor ni asisteA es coordinación (sin alcance)", () => {
    expect(alcanceDe({})).toBeNull();
    expect(alcanceDe(null)).toBeNull();
    expect(esDoctor(null)).toBe(false);
  });

  it("el doctor propio gana y es doctor", () => {
    const a = alcanceDe({ doctor: rodriguez, asisteA: otro });
    expect(a).toEqual(rodriguez);
    expect(esDoctor(a)).toBe(true);
  });

  it("quien asiste queda en el alcance de su doctor, marcado como asistente", () => {
    const a = alcanceDe({ asisteA: rodriguez });
    expect(a).toEqual({ ...rodriguez, asistente: true });
    expect(esDoctor(a)).toBe(false);
  });

  it("tareas: el doctor solo las de sus casos; quien asiste, esas más las sin caso", () => {
    expect(filtroTareaDeAlcance(rodriguez)).toEqual({ caso: { selected_doctor: { documentId: { $eq: "doc-rodriguez" } } } });
    expect(filtroTareaDeAlcance({ ...rodriguez, asistente: true })).toEqual({
      $or: [{ caso: { selected_doctor: { documentId: { $eq: "doc-rodriguez" } } } }, { caso: { id: { $null: true } } }],
    });
  });
});
