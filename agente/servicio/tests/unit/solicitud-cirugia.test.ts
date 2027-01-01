import { describe, expect, it } from "vitest";
import { faltanDe, limpiarDictadoCirugia, limpiarHoja, mismoNombre, siguienteHabil, sinIdentidad, textoHoja } from "../../../../src/api/paquete-cirugia/utils/solicitud.ts";

const DICTADO = "L5-S1, cinco horas de quirófano, tres días posoperatorio de hospital, microscopio";
const v = (valor: string, frase = "") => ({ valor, frase });
const vacio = { cirugia: v(""), nivel: v(""), lado: v(""), hospital: v(""), fecha: v(""), horasQuirofano: v(""), diasHospital: v(""), notas: v(""), equipo: [], implantes: [], equipoQuirurgico: [], estudios: [] };

describe("dictado de la cirugía", () => {
  it("acomoda lo que dictó el Dr. Parra", () => {
    const h = limpiarDictadoCirugia({ ...vacio, nivel: v("L5-S1", "L5-S1"), horasQuirofano: v("5", "cinco horas de quirófano"), diasHospital: v("3", "tres días posoperatorio de hospital"), equipo: [v("Microscopio", "microscopio")] }, DICTADO);
    expect(h).toMatchObject({ cirugia: null, nivel: "L5-S1", horasQuirofano: 5, diasHospital: 3, equipo: ["Microscopio"], implantes: [] });
  });
  it("descarta lo que no dijo: sin frase, con frase inventada o con una frase que no lo dice", () => {
    const h = limpiarDictadoCirugia({ ...vacio, cirugia: v("Microdiscectomía", "L5-S1"), implantes: [v("Tornillos", "tornillos"), v("Caja intersomática")], hospital: v("Star Médica", "en Star Médica") }, DICTADO);
    expect(h).toMatchObject({ cirugia: null, hospital: null, implantes: [] });
  });
  it("fecha solo si existe y horas dentro de lo posible", () => {
    const t = "el 31 de febrero, 90 horas";
    const h = limpiarDictadoCirugia({ ...vacio, fecha: v("2027-02-31", "31 de febrero"), horasQuirofano: v("90", "90 horas") }, t);
    expect(h).toMatchObject({ fecha: null, horasQuirofano: null });
  });
  it("al modelo no le llegan nombre, teléfono ni correo", () => {
    const t = sinIdentidad("Paciente Rosa Sintética Uno, tel 656 555 0101, rosa@ejemplo.com, hernia L4-L5. Rosa pide Star Médica", ["Rosa Sintética"]);
    expect(t).not.toMatch(/Rosa|Sintética|555|ejemplo/i);
    expect(t).toMatch(/hernia L4-L5/);
    expect(t).toMatch(/Star Médica/);
  });
});

describe("hoja", () => {
  it("lo que no dijo sale como falta", () => {
    const h = limpiarHoja({ nivel: "L5-S1", horasQuirofano: 5, diasHospital: "3", equipo: ["Microscopio", "Microscopio", ""] });
    expect(h.equipo).toEqual(["Microscopio"]);
    expect(faltanDe(h)).toEqual(["cirugía", "hospital", "fecha", "implantes", "equipo quirúrgico", "estudios"]);
    expect(textoHoja(h)).toBe("L5-S1. 5 horas de quirófano. 3 días de hospital. Equipo: Microscopio");
  });
  it("«Que Lymbika me proponga» no es un hospital que falte", () => {
    expect(faltanDe(limpiarHoja({ hospital: { modo: "proponer", nombre: "X" } }))).not.toContain("hospital");
    expect(limpiarHoja({ hospital: { modo: "elegido" } }).hospital.modo).toBe("falta");
  });
  it("día hábil siguiente", () => {
    expect(siguienteHabil("2027-01-08", [1, 2, 3, 4, 5])).toBe("2027-01-11"); // viernes → lunes
    expect(siguienteHabil("2027-01-05", [1, 2, 3, 4, 5])).toBe("2027-01-06");
  });
  it("mismo WhatsApp y otro nombre no se junta solo", () => {
    expect(mismoNombre("Ana Prueba López", "ana prueba")).toBe(true);
    expect(mismoNombre("Ana Prueba", "Luis Prueba")).toBe(false);
    expect(mismoNombre("Ana Prueba", "")).toBe(false);
  });
});
