/**
 * Triage de WhatsApp sin Strapi ni Google: revisión determinista del mensaje,
 * huecos libres, texto de la respuesta, número para wa.me y a quién se escala.
 */

import { describe, expect, it } from "vitest";
import { numeroWhatsapp, resumenAutomatico, revisarMensaje, textoRespuesta } from "../../src/servicios/triage.ts";
import { huecosLibres, instanteLocal, leerHorario, textoHorario } from "../../src/servicios/horarios.ts";
import { elegirDisponible } from "../../../../src/api/operacion/utils/equipo.ts";

const tipos = (t: string) => revisarMensaje(t).alarmas.map((a) => a.tipo).sort();

describe("revisarMensaje: lo que nunca contesta el asistente", () => {
  it.each([
    ["Me duele mucho la herida y tengo fiebre desde ayer", ["sintomas"]],
    ["Es urgente, mi mamá no puede respirar bien", ["sintomas"]],
    ["¿Es normal lo que me salió en los resultados del laboratorio?", ["clinico"]],
    ["¿Qué dosis de paracetamol puedo tomar después de la cirugía?", ["clinico"]],
    ["Pésimo servicio, nadie me contesta, quiero poner una queja", ["queja"]],
    ["¿Tienen descuento o convenio con mi aseguradora?", ["precio"]],
    ["¿Me lo pueden dejar a meses sin intereses?", ["precio"]],
  ])("%s → %j", (texto, esperado) => {
    expect(tipos(texto)).toEqual(esperado);
  });

  it("sin acentos ni mayúsculas también", () => {
    expect(tipos("ME DUELE EL PECHO")).toEqual(["sintomas"]);
    expect(tipos("Quiero una QUEJA formal")).toEqual(["queja"]);
  });

  it("consulta y farmacia sin alarma", () => {
    const consulta = revisarMensaje("Hola, ¿tienen cita con un médico general esta semana?");
    expect(consulta.alarmas).toEqual([]);
    expect(consulta.consulta).toBe(true);
    const farmacia = revisarMensaje("¿Tienen omeprazol de 20 mg en tabletas?");
    expect(farmacia.alarmas).toEqual([]);
    expect(farmacia.farmacia).toBe(true);
    expect(revisarMensaje("Buenas tardes").alarmas).toEqual([]);
  });

  it("el resumen para quien retoma no copia el texto del paciente", () => {
    const r = resumenAutomatico({ nombre: "Lucía Ficticia Pérez", telefono: "656 111 2233", folio: "LYM-TEST-F07", motivos: ["describe síntomas o una posible urgencia"] });
    expect(r).toBe("Lucía (…2233) LYM-TEST-F07 escribió por WhatsApp: describe síntomas o una posible urgencia. El asistente no le respondió; necesita a una persona.");
    expect(r).not.toMatch(/Ficticia|656 111/);
  });
});

describe("horarios libres (hora de Ciudad Juárez)", () => {
  const horario = leerHorario({ lun: [["09:00", "12:00"]], mar: [["09:00", "11:00"]], mie: [["10:00", "10:30"]], dom: [["xx", "1"]], jue: [["14:00", "10:00"]] });

  it("descarta tramos mal formados", () => {
    expect(horario).toEqual({ lun: [["09:00", "12:00"]], mar: [["09:00", "11:00"]], mie: [["10:00", "10:30"]] });
  });

  it("invierno UTC−7 y verano UTC−6", () => {
    expect(instanteLocal("2026-12-01", "10:00").toISOString()).toBe("2026-12-01T17:00:00.000Z");
    expect(instanteLocal("2026-07-01", "10:00").toISOString()).toBe("2026-07-01T16:00:00.000Z");
    expect(textoHorario(instanteLocal("2026-12-01", "10:00"))).toBe("martes 1 de diciembre, 10:00");
  });

  it("2 h de anticipación, sin encimarse con lo ocupado y repartidos en días distintos", () => {
    const desde = new Date("2026-11-30T15:00:00Z"); // lunes 08:00 en Juárez
    const ocupado = [{ inicio: instanteLocal("2026-12-01", "09:00"), fin: instanteLocal("2026-12-01", "10:00") }];
    const r = huecosLibres({ horario, duracionMin: 30, ocupados: ocupado, desde, dias: 4, cantidad: 3 });
    expect(r.map((h) => textoHorario(h.inicio))).toEqual(["lunes 30 de noviembre, 10:00", "martes 1 de diciembre, 10:00", "miércoles 2 de diciembre, 10:00"]);
  });

  it("si solo un día tiene espacio, completa con más horarios de ese día", () => {
    const r = huecosLibres({ horario: { lun: [["09:00", "12:00"]] }, duracionMin: 60, ocupados: [], desde: new Date("2026-11-30T13:00:00Z"), dias: 2, cantidad: 3 });
    expect(r.map((h) => textoHorario(h.inicio))).toEqual(["lunes 30 de noviembre, 09:00", "lunes 30 de noviembre, 10:00", "lunes 30 de noviembre, 11:00"]);
  });

  it("sin horario no inventa huecos", () => {
    expect(huecosLibres({ horario: {}, duracionMin: 30, ocupados: [], desde: new Date(), dias: 7, cantidad: 3 })).toEqual([]);
  });
});

describe("respuesta y WhatsApp", () => {
  it("el texto solo lleva los horarios que se le dan y no presiona", () => {
    const t = textoRespuesta({ nombre: "Lucía Ficticia", especialidad: "Medicina general", doctor: "Dr. Sintético A", horarios: ["martes 1 de diciembre, 10:00", "miércoles 2 de diciembre, 10:00"] });
    expect(t).toContain("¡Hola Lucía!");
    expect(t).toContain("• martes 1 de diciembre, 10:00\n• miércoles 2 de diciembre, 10:00");
    expect(t).toContain("Si ninguno te queda");
    expect(t).not.toMatch(/Ficticia|urgente|último|hoy mismo/i);
  });

  it.each([
    ["656 861 2147", "526568612147"],
    ["+52 1 656 861 2147", "526568612147"],
    ["+52 656 861 2147", "526568612147"],
    ["+1 915 555 0100", "19155550100"],
    ["2147", null],
  ])("%s → %s", (entrada, esperado) => {
    expect(numeroWhatsapp(entrada)).toBe(esperado);
  });
});

describe("a quién se escala: responsable en horario; si no, respaldo", () => {
  const valeria = { id: 1, firstName: "Valeria", horasJornada: 2, bloqueInicio: "15:00", bloqueFin: "17:00", whatsapp: "6560000001" };
  const marcos = { id: 2, firstName: "Marcos", horasJornada: 8, whatsapp: "6560000002" }; // 09:00–17:00
  const enJuarez = (hhmm: string) => instanteLocal("2026-12-01", hhmm);

  it("15:30 → responsable", () => expect(elegirDisponible([valeria, marcos], enJuarez("15:30"))?.nombre).toBe("Valeria"));
  it("10:00 → respaldo", () => expect(elegirDisponible([valeria, marcos], enJuarez("10:00"))?.nombre).toBe("Marcos"));
  it("20:00 (nadie en horario) → el responsable", () => {
    const r = elegirDisponible([valeria, marcos], enJuarez("20:00"));
    expect(r).toMatchObject({ nombre: "Valeria", disponible: false, whatsapp: "6560000001" });
  });
  it("sin jornada capturada cuenta como disponible", () => {
    expect(elegirDisponible([{ id: 3, username: "sinjornada" }, marcos], enJuarez("20:00"))?.nombre).toBe("sinjornada");
  });
});
