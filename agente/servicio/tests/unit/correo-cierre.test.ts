/**
 * El correo de las rutinas (cierre del día, supervisión…) se lee en el
 * teléfono: lleva título, notas y puntos, nunca los datos crudos del reporte.
 * Los nombres salen sin espacios dobles.
 */
import { describe, expect, it } from "vitest";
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

describe("correos digeribles (dic-2026)", () => {
  it("excepciones, preguntas y reporte del día se quedan en el panel; brief y supervisión salen", async () => {
    const { SOLO_PANEL } = await import("../../../../src/api/operacion/utils/entregar.ts");
    expect([...SOLO_PANEL].sort()).toEqual(["excepciones", "plan", "pregunta", "propuestas", "reporte_dia", "vigia"]) // el plan va en el correo de las 7:30; las propuestas, en el WBR; el vigía, varias veces al día, solo en el panel;
    expect(SOLO_PANEL.includes("brief")).toBe(false);
    expect(SOLO_PANEL.includes("supervision")).toBe(false);
  });
  it("Tu día: saludo con nombre, máximo 5 puntos y botón para entrar", () => {
    const items = Array.from({ length: 8 }, (_, n) => ({ texto: `Punto ${n + 1}`, impacto: 10 }));
    const html = aHtml({ titulo: "Brief", items }, "brief", "Adilene");
    expect(html).toContain("Buenos días, Adilene");
    expect(html).toContain("Punto 5");
    expect(html).not.toContain("Punto 6");
    expect(html).toContain("Y 3 más en el asistente");
    expect(html).toContain("/dashboard/asistente");
  });
});
