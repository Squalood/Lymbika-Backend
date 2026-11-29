/**
 * Pruebas unitarias sin Strapi ni modelo: bordes de zona horaria del cálculo de
 * resúmenes (código de Strapi, importado directo) y firma de propuestas.
 */

import { describe, expect, it } from "vitest";
import { diaLocal, semanaIso, lunesDe } from "../../../../src/api/case/utils/fechas.ts";
import { listasDelCaso, reporteOrigen, type CasoResumen } from "../../../../src/api/resumen/utils/calculo.ts";
import { verificarToken } from "../../src/servicios/propuestas.ts";
import crypto from "node:crypto";

const caso = (extra: Partial<CasoResumen>): CasoResumen => ({
  documentId: "x",
  caseNumber: "LYM-TEST-X",
  fullName: "Ana Sintética",
  estado: "in_coordination",
  nextAction: "a",
  nextActionOwner: { documentId: "u", nombre: "U" },
  nextActionDue: "2026-12-10",
  createdAt: "2026-11-01T18:00:00.000Z",
  updatedAt: new Date().toISOString(),
  ...extra,
});

describe("fechas en America/Ciudad_Juarez", () => {
  it("una hora UTC de madrugada sigue siendo el día anterior en Juárez", () => {
    expect(diaLocal("2026-12-02T05:00:00Z")).toBe("2026-12-01"); // 22:00 MST
    expect(diaLocal("2026-07-02T05:00:00Z")).toBe("2026-07-01"); // 23:00 MDT
  });
  it("semana ISO y lunes", () => {
    expect(semanaIso("2026-01-01")).toBe("2026-W01");
    expect(semanaIso("2027-01-01")).toBe("2026-W53");
    expect(lunesDe("2026-11-28")).toBe("2026-11-23");
  });
  it("cirugía a las 22:00 locales del último día de la ventana sí cuenta", () => {
    const o = { hoy: "2026-11-24", ahora: new Date("2026-11-24T15:00:00Z") };
    expect(listasDelCaso(caso({ surgeryDate: "2026-12-02T05:00:00Z" }), o)).toContain("cirugias7d"); // 1-dic local = hoy+7
    expect(listasDelCaso(caso({ surgeryDate: "2026-12-02T08:00:00Z" }), o)).not.toContain("cirugias7d"); // 2-dic local
  });
  it("el reporte de origen asigna el caso a su día local", () => {
    const r = reporteOrigen([caso({ createdAt: "2026-12-01T03:00:00Z" })], { desde: "2026-11-30", hasta: "2026-11-30" });
    expect(r.total).toBe(1); // 20:00 del 30-nov en Juárez
  });
  it("un caso cerrado no cae en listas operativas", () => {
    const o = { hoy: "2026-11-24", ahora: new Date() };
    expect(listasDelCaso(caso({ estado: "closed_lost", nextActionDue: "2026-01-01", priority: "urgent" }), o)).toEqual([]);
  });
});

describe("firma de propuestas", () => {
  const secreto = "s".repeat(40);
  const firmar = (carga: object) => {
    const cuerpo = Buffer.from(JSON.stringify(carga)).toString("base64url");
    return `${cuerpo}.${crypto.createHmac("sha256", secreto).update(cuerpo).digest("base64url")}`;
  };
  it("acepta un token íntegro y rechaza uno alterado o con otro secreto", () => {
    const token = firmar({ v: 1, id: "P-000000000000" });
    expect(verificarToken(token, secreto).id).toBe("P-000000000000");
    expect(() => verificarToken(token.replace(/.$/, (c) => (c === "A" ? "B" : "A")), secreto)).toThrow();
    expect(() => verificarToken(token, "t".repeat(40))).toThrow();
    expect(() => verificarToken("basura", secreto)).toThrow();
  });
});
