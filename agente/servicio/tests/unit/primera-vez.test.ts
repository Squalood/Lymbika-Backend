/** Primera vez del médico y paciente de EJEMPLO: reglas puras (26-dic-2026). */
import { describe, expect, it } from "vitest";
import { PACIENTE_EJEMPLO, cambiarPrimeraVez, datosDeEjemplo, ejemploProbado, leerPrimeraVez, limpiarEdicionDeEjemplo } from "../../../../src/api/consulta/utils/primera-vez.ts";

const AHORA = new Date("2026-12-26T18:00:00Z");

describe("paciente de EJEMPLO", () => {
  it("nace con nombre de EJEMPLO, sin teléfono ni caso", () => {
    expect(datosDeEjemplo()).toEqual({ esEjemplo: true, pacienteNombre: PACIENTE_EJEMPLO, pacienteTelefono: null, caso: null });
  });

  it("al editarlo no acepta caso ni teléfono, no se desmarca y el nombre sigue diciendo EJEMPLO", () => {
    expect(limpiarEdicionDeEjemplo({ caso: "x", esEjemplo: false, pacienteTelefono: "6560000000", pacienteNombre: "Juan" })).toEqual({ pacienteTelefono: null, pacienteNombre: "EJEMPLO · Juan" });
    expect(limpiarEdicionDeEjemplo({ pacienteNombre: "Ejemplo · Ana" })).toEqual({ pacienteNombre: "Ejemplo · Ana" });
    expect(limpiarEdicionDeEjemplo({ pacienteNombre: "" })).toEqual({ pacienteNombre: PACIENTE_EJEMPLO });
    expect(limpiarEdicionDeEjemplo({ diagnostico: "Dx" })).toEqual({ diagnostico: "Dx" });
  });

  it("probado = escribió algo clínico, una receta o un documento", () => {
    expect(ejemploProbado(null)).toBe(false);
    expect(ejemploProbado({ motivo: " ", receta: [], documentos: null })).toBe(false);
    expect(ejemploProbado({ diagnostico: "Faringitis" })).toBe(true);
    expect(ejemploProbado({ receta: [{ nombre: "Paracetamol" }] })).toBe(true);
  });
});

describe("primera vez por cuenta", () => {
  it("lee vacío o basura como no saltada", () => {
    expect(leerPrimeraVez(null)).toEqual({ saltada: false, saltadaEn: null });
    expect(leerPrimeraVez("x")).toEqual({ saltada: false, saltadaEn: null });
    expect(leerPrimeraVez({ saltada: "si" })).toEqual({ saltada: false, saltadaEn: null });
  });

  it("solo acepta sí o no; la fecha la pone el servidor y se conserva la primera", () => {
    expect(cambiarPrimeraVez(null, { saltada: "si" }, AHORA)).toBeNull();
    expect(cambiarPrimeraVez(null, {}, AHORA)).toBeNull();
    expect(cambiarPrimeraVez(null, { saltada: true, saltadaEn: "1999-01-01" }, AHORA)).toEqual({ saltada: true, saltadaEn: AHORA.toISOString() });
    expect(cambiarPrimeraVez({ saltada: true, saltadaEn: "2026-12-20T00:00:00.000Z" }, { saltada: true }, AHORA)).toEqual({ saltada: true, saltadaEn: "2026-12-20T00:00:00.000Z" });
    expect(cambiarPrimeraVez({ saltada: true, saltadaEn: "2026-12-20T00:00:00.000Z" }, { saltada: false }, AHORA)).toEqual({ saltada: false, saltadaEn: null });
  });
});
