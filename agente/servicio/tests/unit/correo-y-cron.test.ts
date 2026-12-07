/**
 * Correo de resúmenes (render, sin SMTP) y horario del cron con la misma
 * librería que usa Strapi (node-schedule), sin levantar Strapi.
 */

import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import path from "node:path";
import { correoDiario, correoSemanal } from "../../../../src/api/resumen/utils/correo.ts";
import { resumenDiario, resumenSemanal, type CasoResumen } from "../../../../src/api/resumen/utils/calculo.ts";

const caso: CasoResumen = {
  documentId: "abc",
  caseNumber: "LYM-TEST-X1",
  fullName: "Rosa Sintética Pérez",
  estado: "scheduled",
  nextAction: "Confirmar quirófano",
  nextActionOwner: { documentId: "u1", nombre: "Carla" },
  nextActionDue: "2026-11-20",
  surgeryDate: "2026-11-22T18:00:00.000Z",
  surgeryDateConfirmed: false,
  createdAt: "2026-11-10T18:00:00.000Z",
  updatedAt: new Date().toISOString(),
};

describe("correo de resúmenes", () => {
  it("diario: datos mínimos, cirugía sin confirmar marcada, intro con conteos", () => {
    const r = resumenDiario([caso], { hoy: "2026-11-21", ahora: new Date() });
    const c = correoDiario("Resumen diario", r);
    expect(c.subject).toBe("Resumen diario · 2026-11-21");
    expect(c.text).toContain("Hoy: 1 vencidos");
    expect(c.text).toContain("LYM-TEST-X1 · scheduled");
    expect(c.text).toContain("(SIN CONFIRMAR)");
    // C10: ni nombre del paciente ni texto libre en el correo; el detalle, en el dashboard.
    expect(c.text + c.html).not.toContain("Pérez");
    expect(c.text + c.html).not.toContain("Rosa");
    expect(c.text + c.html).not.toContain("Confirmar quirófano");
    expect(c.html).toContain("/dashboard/operations/abc");
  });
  it("escapa HTML de textos del equipo", () => {
    const r = resumenDiario([{ ...caso, nextActionOwner: { documentId: "u1", nombre: "<script>x</script>" } }], { hoy: "2026-11-21", ahora: new Date() });
    expect(correoDiario("t", r).html).not.toContain("<script>");
  });
  it("semanal", () => {
    const c = correoSemanal(resumenSemanal([{ ...caso, createdAt: "2026-11-18T18:00:00.000Z" }], [], { hoy: "2026-11-23" }));
    expect(c.subject).toContain("2026-11-16");
    expect(c.text).toContain("1 casos nuevos");
  });
});

describe("cron en America/Ciudad_Juarez (node-schedule de Strapi)", () => {
  const require = createRequire(path.resolve(import.meta.dirname, "../../../../package.json"));
  const schedule = require("node-schedule");
  const horaLocal = (d: Date) =>
    new Intl.DateTimeFormat("es-MX", { timeZone: "America/Ciudad_Juarez", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);

  it("diario a las 7:30 y semanal lunes 8:00, hora de Juárez", () => {
    const diario = schedule.scheduleJob({ rule: "30 7 * * *", tz: "America/Ciudad_Juarez" }, () => {});
    const semanal = schedule.scheduleJob({ rule: "0 8 * * 1", tz: "America/Ciudad_Juarez" }, () => {});
    try {
      expect(horaLocal(diario.nextInvocation().toDate())).toMatch(/07:30/);
      expect(horaLocal(semanal.nextInvocation().toDate())).toMatch(/lun.*08:00/);
    } finally {
      diario.cancel();
      semanal.cancel();
    }
  });
});
