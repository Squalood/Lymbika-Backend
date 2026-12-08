/**
 * Nombre del paciente para el modelo (7-dic-2026): completo en /asistente;
 * solo el de pila en el grupo de WhatsApp y al atender un mensaje entrante.
 */
import { describe, expect, it } from "vitest";
import { minimizarCaso } from "../../src/servicios/privacidad.ts";
import { conNombreCompleto } from "../../src/servicios/casos.ts";

const caso = { documentId: "d1", caseNumber: "LYM-TEST-N01", fullName: "  María   Sintética López ", phone: "6560000001", estado: "new", narrative: "relato" };

describe("nombre completo del paciente", () => {
  it("minimizarCaso: nombre completo solo si se pide; nunca teléfono ni relato", () => {
    expect(minimizarCaso(caso)).not.toHaveProperty("nombre");
    const c = minimizarCaso(caso, { nombreCompleto: true });
    expect(c).toMatchObject({ nombrePila: "María", nombre: "María Sintética López" });
    expect(JSON.stringify(c)).not.toMatch(/6560000001|relato/);
  });

  it("solo en /asistente: no en el grupo ni con un mensaje entrante", () => {
    expect(conNombreCompleto({})).toBe(true);
    expect(conNombreCompleto({ canal: "grupo" })).toBe(false);
    expect(conNombreCompleto({ entrante: {} as any })).toBe(false);
  });
});
