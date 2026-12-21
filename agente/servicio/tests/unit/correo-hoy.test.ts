/**
 * 21-dic-2026 («no llegó ningún email»): Configuración › Rutinas dice por
 * persona si le llegó el correo de las 8:00 y, si no, la causa que se arregla.
 * Datos sintéticos.
 */

import { describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import { estadoCorreoHoy } from "../../../../src/api/operacion/utils/correo-hoy.ts";
import { recibeCorreoManana } from "../../../../src/api/operacion/utils/manana.ts";

const m = (id: number, nombre: string, extra: Partial<Miembro> = {}): Miembro => ({
  id, documentId: `u${id}`, nombre, email: `${nombre.toLowerCase()}@ejemplo.test`, horasJornada: 8, inicio: "09:00", fin: "17:00",
  bloque: false, areas: [], nivel: "operativo", veConfidencial: false, whatsapp: null, ...extra,
});
const ok = { cron: true, smtp: true, correoApagado: false };
const id = (x: string) => x;

describe("estado del correo de hoy", () => {
  it("dirección y dirección médica lo reciben aunque no tengan jornada", () => {
    expect(recibeCorreoManana(m(1, "Ana", { horasJornada: 0, nivel: "direccion" }), "08:00")).toBe(true);
    expect(recibeCorreoManana(m(2, "Bea", { horasJornada: 0, nivel: "direccion_medica" }), "08:00")).toBe(true);
    expect(recibeCorreoManana(m(3, "Ciro", { horasJornada: 0 }), "08:00")).toBe(false);
  });

  it("sin cron no corrió y lo dice", () => {
    const r = estadoCorreoHoy([m(1, "Ana")], [], { ...ok, cron: false }, id);
    expect(r.personas[0].estado).toBe("sin_cron");
    expect(r.diagnostico).toMatch(/OPERACION_CRON/);
  });

  it("sin SMTP se generó pero no salió", () => {
    const r = estadoCorreoHoy([m(1, "Ana"), m(2, "Bea")], [
      { destinatarioId: 1, correo: "sin_smtp", creada: "2026-12-21T15:00:00Z" },
      { destinatarioId: 2, correo: "sin_smtp", creada: "2026-12-21T15:00:00Z" },
    ], { ...ok, smtp: false }, id);
    expect(r.enviados).toBe(0);
    expect(r.diagnostico).toMatch(/SMTP_HOST/);
  });

  it("un reintento enviado cuenta como llegado; sin correo en la cuenta se nombra", () => {
    const r = estadoCorreoHoy([m(1, "Ana"), m(2, "Bea", { email: null })], [
      { destinatarioId: 1, correo: "sin_smtp", creada: "2026-12-21T15:00:00Z" },
      { destinatarioId: 1, correo: "enviado", creada: "2026-12-21T16:00:00Z" },
      { destinatarioId: 2, correo: "sin_correo", creada: "2026-12-21T15:00:00Z" },
    ], ok, id);
    expect(r.personas[0]).toMatchObject({ estado: "enviado", hora: "2026-12-21T16:00:00Z" });
    expect(r.personas[1].texto).toMatch(/no tiene correo/);
    expect(r.diagnostico).toMatch(/1 no tienen correo/);
  });

  it("a todos les llegó: sin diagnóstico", () => {
    const r = estadoCorreoHoy([m(1, "Ana")], [{ destinatarioId: 1, correo: "enviado", creada: "x" }], ok, id);
    expect(r.diagnostico).toBeNull();
  });
});
