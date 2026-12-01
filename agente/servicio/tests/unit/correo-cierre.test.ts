/**
 * El correo de las rutinas (cierre del día, supervisión…) se lee en el
 * teléfono: lleva título, notas y puntos, nunca los datos crudos del reporte.
 * Los nombres salen sin espacios dobles.
 */
import { expect, it } from "vitest";
import { aTexto } from "../../../../src/api/operacion/utils/rutinas.ts";
import { aHtml } from "../../../../src/api/operacion/utils/entregar.ts";
import { nombreDeUsuario } from "../../../../src/api/case/utils/alcance.ts";

const reporte = {
  titulo: "Cierre del día · 2026-11-30",
  notas: ["Contactos registrados: 7"],
  items: [{ texto: "Persona Uno: 0% (0 de 5)", impacto: 1 }],
  datos: { cumplimiento: [{ persona: "Persona Uno", completadas: 0, meta: 5 }] },
};

it("el correo no trae los datos crudos (JSON), solo lo legible", () => {
  for (const cuerpo of [aTexto(reporte), aHtml(reporte)]) {
    expect(cuerpo).toContain("Cierre del día");
    expect(cuerpo).toContain("Persona Uno: 0% (0 de 5)");
    expect(cuerpo).not.toContain('"cumplimiento"');
    expect(cuerpo).not.toContain("<pre");
  }
});

it("nombres sin espacios dobles", () => {
  expect(nombreDeUsuario({ firstName: "Omar ", lastName: " Aldama" })).toBe("Omar Aldama");
  expect(nombreDeUsuario({ firstName: "Omar  ", lastName: "" , username: "x" })).toBe("Omar");
});
