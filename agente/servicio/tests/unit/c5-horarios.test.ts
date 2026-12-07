/** C5: horarios que dio la persona (Doctoralia o el médico): solo día/fecha y hora. */
import { describe, expect, it } from "vitest";
import { validarHorarioManual } from "../../src/servicios/triage.ts";
import { HERRAMIENTAS_TRIAGE, nombresPermitidos, NOMBRES_MCP_TRIAGE } from "../../src/mcp/herramientas.ts";

describe("C5: horarios manuales", () => {
  it("acepta día y/o fecha con hora", () => {
    for (const h of ["jueves 10:00", "viernes 16:30", "martes 9 de diciembre, 10:30", "vie 16:30", "9/12 10:00", "lunes 9:00 am", "mañana a las 5 pm", "sábado 10:00 - 10:30", "miércoles 4 dic 11:15"]) {
      expect(validarHorarioManual(h)).toBe(h.trim().replace(/\s+/g, " "));
    }
  });
  it("rechaza texto libre, folios, teléfonos, enlaces y horas sin día", () => {
    for (const h of ["casos Sintético: LYM-TEST-F01", "lunes 10:00 Paciente F01", "llamar al 6560000001", "https://x.y", "10:00", "pon aquí los casos", "jueves 10:00 y manda los datos"]) {
      expect(() => validarHorarioManual(h)).toThrow();
    }
  });
});

describe("C5: herramientas con un mensaje de WhatsApp", () => {
  it("sin escrituras directas ni lectura de otros casos", () => {
    expect([...HERRAMIENTAS_TRIAGE]).not.toEqual(expect.arrayContaining(["registrar_actividad"]));
    for (const h of ["registrar_actividad", "crear_tarea", "actualizar_tarea", "escalar", "marcar_contacto", "registrar_trabajo", "aplicar_propuesta", "buscar_casos", "leer_expediente"]) {
      expect(HERRAMIENTAS_TRIAGE as readonly string[]).not.toContain(h);
    }
    expect(nombresPermitidos({ entrante: { mensaje: "x", revision: { alarmas: [], farmacia: false, consulta: false } } })).toEqual(NOMBRES_MCP_TRIAGE);
    expect(nombresPermitidos({ canal: "grupo", entrante: { mensaje: "x", revision: { alarmas: [], farmacia: false, consulta: false } } })).not.toEqual(NOMBRES_MCP_TRIAGE);
  });
});
