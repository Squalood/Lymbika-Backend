/** Consulta del doctor: limpieza, pedido para la farmacia, seguimiento, dictado. */
import { describe, expect, it } from "vitest";
import { frecuentesDeRecetas,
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

// ── Agente de la consulta ──────────────────────────────────────────────────
import { contextoConsulta, limpiarPlan } from "../../../../src/api/consulta/utils/agente-consulta.ts";

describe("agente de la consulta", () => {
  it("limpia el plan: vacíos fuera, documentos válidos, seguimiento solo con días", () => {
    const p = limpiarPlan({
      respuesta: "Listo",
      paciente: { nombre: "Paciente Ficticio", edad: "", sexo: "X" },
      campos: { motivo: "Tos", diagnostico: "" },
      signos: { temp: "38", fc: "" },
      recetaAgregar: [{ nombre: "Paracetamol", cantidad: 0 }, { nombre: "" }],
      recetaQuitar: ["Ibuprofeno", ""],
      documentos: [{ tipo: "incapacidad", dias: 3, desde: "mañana" }, { tipo: "receta" }, { tipo: "constancia", horaEntrada: "9:30", horaSalida: "nueve" }],
      seguimiento: { dias: 0, motivo: "x" },
      referencia: { especialidad: "", motivo: "x" },
      avisos: ["a", "b", "c", "d"],
      preguntas: [],
    });
    expect(p.paciente).toEqual({ nombre: "Paciente Ficticio" });
    expect(p.campos).toEqual({ motivo: "Tos" });
    expect(p.recetaAgregar).toHaveLength(1);
    expect(p.recetaAgregar[0].cantidad).toBe(1);
    expect(p.recetaQuitar).toEqual(["Ibuprofeno"]);
    expect(p.documentos).toEqual([{ tipo: "incapacidad", dias: 3 }, { tipo: "constancia", horaEntrada: "9:30" }]);
    expect(p.seguimiento).toBeNull();
    expect(p.referencia).toBeNull();
    expect(p.avisos).toHaveLength(3);
  });

  it("el contexto lleva lo clínico y la receta, nunca el teléfono", () => {
    const t = contextoConsulta({ pacienteNombre: "Paciente Ficticio", pacienteTelefono: "6560000123", alergias: "Penicilina", receta: [{ nombre: "Paracetamol", frecuencia: "cada 8 horas" }] }, "2026-12-17");
    expect(t).toContain("alergias: Penicilina");
    expect(t).toContain("Paracetamol, cada 8 horas");
    expect(t).not.toContain("6560000123");
  });
});

describe("medicamentos frecuentes del doctor", () => {
  it("agrupa por nombre sin acentos, cuenta y deja la pauta más reciente", () => {
    const r = frecuentesDeRecetas([
      [{ nombre: "Paracetamol", dosis: "1 tableta", frecuencia: "cada 8 horas", duracion: "3 días", cantidad: 1 }],
      [{ nombre: "paracetamol ", dosis: "2 tabletas", frecuencia: "cada 6 horas", cantidad: 2 }, { nombre: "Omeprazol", cantidad: 1 }],
      [{ nombre: "Omeprázol" }, { nombre: "Ibuprofeno" }, { nombre: "" }],
      "basura",
    ]);
    expect(r.map((x) => [x.nombre, x.veces])).toEqual([["Paracetamol", 2], ["Omeprazol", 2], ["Ibuprofeno", 1]]);
    expect(r[0]).toMatchObject({ dosis: "1 tableta", frecuencia: "cada 8 horas" });
  });
});
