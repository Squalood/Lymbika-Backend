/** Consulta del doctor: limpieza, pedido para la farmacia, seguimiento, dictado. */
import { describe, expect, it } from "vitest";
import {
  datosDeConsulta,
  enlaceWhatsapp,
  folioConsulta,
  limpiarReceta,
  nombreCorto,
  pedidoParaFarmacia,
  textoReferencia,
  validarSeguimiento,
} from "../../../../src/api/consulta/utils/consulta.ts";
import { limpiarDictado } from "../../../../src/api/consulta/utils/dictado.ts";

const AHORA = new Date("2026-12-17T18:00:00Z");

describe("consulta del doctor", () => {
  it("solo guarda los campos conocidos, limpios", () => {
    const d = datosDeConsulta({ motivo: "  Tos  ", pacienteTelefono: "(656) 000-0101", pacienteSexo: "X", signos: { ta: "120/80", temp: 37.5, otro: "no" }, autor: 99, folio: "CON-1" }, AHORA);
    expect(d).toEqual({ motivo: "Tos", pacienteTelefono: "6560000101", pacienteSexo: null, signos: { ta: "120/80", temp: "37.5" } });
  });

  it("receta: sin nombre fuera, cantidad entre 1 y 99, producto solo con id válido", () => {
    const r = limpiarReceta([{ nombre: "Paracetamol", cantidad: 0, producto: "x" }, { nombre: "" }, { nombre: "Amoxicilina", cantidad: 300, producto: "abcdefghijklmnopqrstuvwx" }]);
    expect(r.map((l) => [l.nombre, l.cantidad, l.producto])).toEqual([["Paracetamol", 1, null], ["Amoxicilina", 99, "abcdefghijklmnopqrstuvwx"]]);
  });

  it("folio, nombre corto y WhatsApp", () => {
    expect(folioConsulta(2026, 12)).toBe("CON-2026-000012");
    expect(nombreCorto("ana maría lópez")).toBe("ana M.");
    expect(enlaceWhatsapp("6560000101", "Hola, ¿cómo sigue?")).toBe("https://wa.me/526560000101?text=Hola%2C%20%C2%BFc%C3%B3mo%20sigue%3F");
    expect(enlaceWhatsapp("123", "x")).toBeNull();
  });

  it("seguimiento: fecha de hoy en adelante y mensaje", () => {
    expect(validarSeguimiento({ fecha: "2026-12-16", mensaje: "x" }, "2026-12-17")).toMatch(/pasada/);
    expect(validarSeguimiento({ fecha: "2026-12-20" }, "2026-12-17")).toMatch(/mensaje/);
    expect(validarSeguimiento({ fecha: "2026-12-20", mensaje: " ¿Cómo sigue? " }, "2026-12-17")).toEqual({ fecha: "2026-12-20", mensaje: "¿Cómo sigue?" });
  });

  it("la farmacia ve qué surtir, no la nota clínica", () => {
    const p = pedidoParaFarmacia({
      documentId: "c1", folio: "CON-2026-000001", pacienteNombre: "Ana López", diagnostico: "secreto", motivo: "secreto",
      membrete: { nombre: "Dr. Prueba" }, receta: [{ producto: null, nombre: "Paracetamol", presentacion: "500 mg", dosis: "1 tableta", frecuencia: "cada 8 h", duracion: "3 días", cantidad: 2 }],
    });
    expect(JSON.stringify(p)).not.toContain("secreto");
    expect(p).toMatchObject({ paciente: "Ana L.", doctor: "Dr. Prueba", lineas: [{ nombre: "Paracetamol", cantidad: 2, indicaciones: "1 tableta, cada 8 h, 3 días" }] });
  });

  it("referencia con lo que hay", () => {
    const t = textoReferencia({ pacienteNombre: "Ana", pacienteEdad: "30 años", alergias: "Penicilina", membrete: { nombre: "Dr. Prueba" } }, "Cardiología", "soplo", "2026-12-17");
    expect(t).toContain("especialista en Cardiología");
    expect(t).toContain("Alergias: Penicilina");
    expect(t).not.toContain("Impresión diagnóstica");
  });

  it("dictado: vacíos fuera", () => {
    const r = limpiarDictado({ motivo: "Tos", exploracion: "", signos: { ta: "", temp: "38" }, receta: [{ nombre: "Paracetamol", cantidad: 1 }], faltan: ["diagnóstico"] });
    expect(r).toMatchObject({ campos: { motivo: "Tos" }, signos: { temp: "38" }, faltan: ["diagnóstico"] });
    expect(r.receta).toHaveLength(1);
  });
});
