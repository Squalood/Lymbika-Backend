/**
 * Lector de chats de WhatsApp (encargo LOS 17), sin Strapi ni modelo.
 */

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analizarChat, fechasEn, leerMensajes } from "../../src/servicios/whatsapp.ts";

const CHAT = fs.readFileSync(path.join(import.meta.dirname, "../fixtures/chat-ficticio.txt"), "utf8");

describe("lector de chats", () => {
  it("lee los dos formatos de exportación y las líneas de continuación", () => {
    const m = leerMensajes("29/11/2026, 10:15 - Ana Prueba: hola\nsegunda línea\n[30/11/26, 9:00:00] Lymbika: ok");
    expect(m).toHaveLength(2);
    expect(m[0]).toMatchObject({ fecha: "2026-11-29", autor: "Ana Prueba", texto: "hola\nsegunda línea" });
    expect(m[1].fecha).toBe("2026-11-30");
  });

  it("fechas dd/mm y '9 de diciembre', con el año del mensaje (o el siguiente si ya pasó)", () => {
    expect(fechasEn("el 2/12", "2026-11-25")).toEqual(["2026-12-02"]);
    expect(fechasEn("para el 9 de diciembre", "2026-11-25")).toEqual(["2026-12-09"]);
    expect(fechasEn("el 5/01", "2026-11-25")).toEqual(["2027-01-05"]);
  });

  it("chat ficticio: estudios, cotización, cita, cirugía, pago y síntomas", () => {
    const a = analizarChat(CHAT, "2026-11-29");
    expect(a.paciente.nombre).toBe("Lucía Ficticia");
    expect(a.estudios.map((e) => e.tipo)).toEqual(["Biometría hemática", "Electrocardiograma"]);
    expect(a.estudios[0].fecha).toBe("2026-12-02");
    expect(a.cotizacion).toBe(true);
    expect(a.citas).toEqual(["2026-12-04"]);
    expect(a.cirugia).toBe("2026-12-09");
    expect(a.pago).toBe(true);
    expect(a.sintomas).toBe(true);
    expect(a.etapa).toBe("scheduled");
  });

  it("el resumen no lleva texto del paciente ni síntomas", () => {
    const a = analizarChat(CHAT, "2026-11-29");
    expect(a.resumen).not.toMatch(/fiebre|dolor|transferencia del anticipo|Lucía/i);
    expect(a.resumen).toMatch(/se avisó a coordinación médica/);
  });

  it("los síntomas que pregunta el equipo no disparan la alerta", () => {
    const a = analizarChat("[1/12/26, 9:00:00] Lymbika: ¿Ha tenido fiebre?\n[1/12/26, 9:01:00] Pedro Prueba: No, todo bien", "2026-12-01");
    expect(a.sintomas).toBe(false);
  });
});
