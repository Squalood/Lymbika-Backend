/** Compromisos (parte 4), sin Strapi: qué se descarta antes de proponer. Datos sintéticos. */
import { describe, expect, it } from "vitest";
import { datoSensible, esquemaCompromisos } from "../../src/servicios/compromisos.ts";

describe("compromisos", () => {
  it("folio, correo y teléfono se descartan; una fecha ISO no es teléfono", () => {
    expect(datoSensible("Mandar el expediente LYM-2026-0042")).toMatch(/folio/);
    expect(datoSensible("Escribir a alguien@correo.test")).toMatch(/correo/);
    expect(datoSensible("Llamar al 656 123 4567")).toMatch(/teléfono/);
    expect(datoSensible("Entregar el brochure el 2026-12-19")).toBeNull();
  });

  it("de 1 a 8 compromisos, con fecha YYYY-MM-DD y sin campos de más (el texto pegado no cabe)", () => {
    const uno = { que: "Enviar la propuesta de convenio", responsable: "Olga", fecha: "2026-12-19" };
    expect(esquemaCompromisos.safeParse({ compromisos: [uno] }).success).toBe(true);
    expect(esquemaCompromisos.safeParse({ compromisos: [] }).success).toBe(false);
    expect(esquemaCompromisos.safeParse({ compromisos: Array(9).fill(uno) }).success).toBe(false);
    expect(esquemaCompromisos.safeParse({ compromisos: [{ ...uno, fecha: "el jueves" }] }).success).toBe(false);
    expect(esquemaCompromisos.safeParse({ compromisos: [uno], texto: "chat pegado" }).success).toBe(false);
    expect(esquemaCompromisos.safeParse({ compromisos: [{ ...uno, chat: "x" }] }).success).toBe(false);
  });
});
