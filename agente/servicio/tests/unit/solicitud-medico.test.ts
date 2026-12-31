/** Registro corto del médico: validación y correo (lógica pura). */
import { describe, expect, it } from "vitest";
import { correoSolicitud, excedeLimiteSolicitud, validarFotoCedula, validarSolicitud } from "../../../../src/api/operacion/utils/solicitud-medico.ts";

const base = { nombre: "Ana Sintética Pérez", cedula: "12345678", whatsapp: "+52 656 123 4567", consentimiento: "true" };

describe("solicitud de médico", () => {
  it("limpia los datos y, sin especialidad, es medicina general", () => {
    expect(validarSolicitud(base)).toEqual({ nombre: "Ana Sintética Pérez", cedula: "12345678", whatsapp: "6561234567", especialidad: "Medicina general" });
  });
  it("dice qué falta", () => {
    expect(() => validarSolicitud({ ...base, nombre: "Ana" })).toThrow(/completo/);
    expect(() => validarSolicitud({ ...base, cedula: "1" })).toThrow(/cédula/);
    expect(() => validarSolicitud({ ...base, consentimiento: undefined })).toThrow(/autorización/);
    expect(() => validarFotoCedula(null)).toThrow(/foto/);
    expect(() => validarFotoCedula({ nombre: "a.zip", mime: "application/zip", bytes: 1 })).toThrow(/PDF/);
  });
  it("el correo escapa lo que escribió el médico", () => {
    expect(correoSolicitud(validarSolicitud({ ...base, nombre: "Ana <b>X</b>" }), "a@b.co", "https://x.co").html).not.toContain("<b>");
  });
  it("cinco envíos por hora por cuenta", () => {
    for (let i = 0; i < 5; i++) expect(excedeLimiteSolicitud(-1, 1000)).toBe(false);
    expect(excedeLimiteSolicitud(-1, 1000)).toBe(true);
    expect(excedeLimiteSolicitud(-1, 1000 + 3_600_001)).toBe(false);
  });
});
