/**
 * 21-dic-2026: la consulta registrada con el asistente o apartada en la página
 * cuenta aunque no tenga hoja en el Consultorio; «sin doctor» toma el del caso.
 * Datos sintéticos.
 */

import { describe, expect, it } from "vitest";
import { unirConsultas } from "../../../../src/api/operacion/utils/consultas-agendadas.ts";

const HASTA = "2026-12-22T06:00:00.000Z";

describe("consultas que cuentan", () => {
  it("la cita agendada de hoy cuenta con su doctor; la de mañana todavía no", () => {
    const r = unirConsultas([], [
      { caso: "c1", fecha: "2026-12-21T17:00:00.000Z", doctor: "d1", doctorNombre: "Dra. Uno" },
      { caso: "c2", fecha: "2026-12-22T17:00:00.000Z", doctor: "d1", doctorNombre: "Dra. Uno" },
    ], HASTA);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ caso: "c1", doctorNombre: "Dra. Uno", origen: "agendada" });
  });

  it("si ya tiene hoja en el Consultorio no se cuenta dos veces", () => {
    const r = unirConsultas(
      [{ fecha: "2026-12-21T17:10:00.000Z", doctor: "d1", doctorNombre: "Dra. Uno", caso: "c1" }],
      [{ caso: "c1", fecha: "2026-12-21T17:00:00.000Z", doctor: "d1", doctorNombre: "Dra. Uno" }],
      HASTA,
    );
    expect(r).toHaveLength(1);
    expect(r[0].origen).toBe("consultorio");
  });

  it("hoja sin doctor toma el del caso, luego el de quien la capturó", () => {
    const r = unirConsultas(
      [
        { fecha: "2026-12-21T15:00:00.000Z", doctor: null, doctorNombre: null, caso: "c3", doctorCaso: { id: "d2", nombre: "Dr. Dos" } },
        { fecha: "2026-12-21T16:00:00.000Z", doctor: null, doctorNombre: null, caso: null, doctorAutor: { id: "d3", nombre: "Dra. Tres" } },
        { fecha: "2026-12-21T16:30:00.000Z", doctor: null, doctorNombre: null, caso: null },
      ],
      [],
      HASTA,
    );
    expect(r.map((x) => x.doctorNombre)).toEqual(["Dr. Dos", "Dra. Tres", null]);
  });
});
