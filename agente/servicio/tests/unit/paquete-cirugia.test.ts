/** Paquetes de cirugía (26-dic-2026): reglas puras de requisitos, hospitales, precio, perfil e indicaciones. */
import { describe, expect, it } from "vitest";
import {
  PLANTILLAS,
  aEstudio,
  cuadre,
  edadEn,
  formatoDe,
  hospitalDeConceptos,
  impideListo,
  perfilDeEspecialidad,
  proponerHospitales,
  requisitosDelCaso,
  requisitosDelPaquete,
} from "../../../../src/api/paquete-cirugia/utils/paquete.ts";
import { avisosIndicaciones, limpiarIndicaciones } from "../../../../src/api/paquete-cirugia/utils/indicaciones.ts";

const lumbar = PLANTILLAS.find((p) => p.servicio === "cirugia-de-hernias-lumbares")!;
const HOY = "2026-12-26";

describe("hernia de disco lumbar: requisitos", () => {
  it("siempre resonancia y dinámicas; protocolo y VPO desde 40 años; protocolo sin contenido inventado", () => {
    expect(lumbar.requisitos.map((r) => r.clave)).toEqual(["resonancia_lumbar", "rx_dinamicas_lumbar", "protocolo_preoperatorio", "vpo"]);
    expect(lumbar.requisitos.find((r) => r.clave === "protocolo_preoperatorio")!.contenido).toBeNull();
  });

  it("edad exacta por fecha de nacimiento", () => {
    expect(edadEn("1981-06-10", HOY)).toBe(45);
    expect(edadEn("1986-12-27", HOY)).toBe(39);
    expect(edadEn("1986-12-26", HOY)).toBe(40);
    expect(edadEn(null, HOY)).toBeNull();
    expect(edadEn("no-es-fecha", HOY)).toBeNull();
  });

  it("45 años: aplican los cuatro y el protocolo queda pendiente de dirección médica", () => {
    const r = requisitosDelCaso(lumbar.requisitos, [], 45);
    expect(r.map((x) => x.aplica)).toEqual(["siempre", "siempre", "por_edad", "por_edad"]);
    expect(r.every((x) => x.estado === "falta")).toBe(true);
    expect(r.find((x) => x.clave === "protocolo_preoperatorio")!.pendienteDireccionMedica).toBe(true);
  });

  it("30 años: protocolo y VPO no aplican, salvo que el médico los pida", () => {
    const r = requisitosDelCaso(lumbar.requisitos, [], 30);
    expect(r.find((x) => x.clave === "vpo")!.aplica).toBe("no");
    const pedido = requisitosDelCaso(lumbar.requisitos, [{ documentId: "e1", requisito: "vpo", estado: "falta" }], 30);
    expect(pedido.find((x) => x.clave === "vpo")!.aplica).toBe("pedido_por_medico");
    // A los 45, aunque ya haya fila (pedida o conseguida), aplica por edad.
    expect(requisitosDelCaso(lumbar.requisitos, [{ documentId: "e2", requisito: "vpo", estado: "solicitado" }], 45).find((x) => x.clave === "vpo")!.aplica).toBe("por_edad");
  });

  it("sin fecha de nacimiento no supone menos de 40: «Falta fecha de nacimiento»", () => {
    const r = requisitosDelCaso(lumbar.requisitos, [], null);
    expect(r.find((x) => x.clave === "vpo")!.aplica).toBe("falta_fecha");
    expect(impideListo(r, false)).toContain("Falta fecha de nacimiento");
  });

  it("estados: Pedido, Recibido, Revisado, No aplica", () => {
    expect(aEstudio("pedido")).toEqual({ estado: "solicitado", revisado: false });
    expect(aEstudio("revisado")).toEqual({ estado: "resultado_recibido", revisado: true });
    const r = requisitosDelCaso(
      lumbar.requisitos,
      [
        { documentId: "a", requisito: "resonancia_lumbar", estado: "resultado_recibido", revisadoEn: "2026-12-20T10:00:00Z" },
        { documentId: "b", requisito: "rx_dinamicas_lumbar", estado: "resultado_recibido" },
        { documentId: "c", requisito: "protocolo_preoperatorio", estado: "solicitado" },
        { documentId: "d", requisito: "vpo", estado: "no_aplica", noAplicaMotivo: "Valorado la semana pasada", noAplicaPor: "Dra. Prueba" },
      ],
      45,
    );
    expect(r.map((x) => x.estado)).toEqual(["revisado", "recibido", "pedido", "no_aplica"]);
    expect(impideListo(r, true)).toEqual(["Radiografías dinámicas de columna lumbar: Recibido", "Protocolo preoperatorio: Pedido"]);
  });

  it("el paquete solo guarda sus diferencias con la plantilla", () => {
    const r = requisitosDelPaquete(lumbar.requisitos, { quitar: ["rx_dinamicas_lumbar"], agregar: [{ clave: "emg", nombre: "Electromiografía", tipo: "estudio", regla: { siempre: true } }] });
    expect(r.map((x) => x.clave)).toEqual(["resonancia_lumbar", "protocolo_preoperatorio", "vpo", "emg"]);
  });
});

describe("hospitales, formatos, precio y perfil", () => {
  const fichas = [
    { documentId: "h-star", hospitalName: "Star Médica" },
    { documentId: "h-ema", hospitalName: "Hospital EMA" },
  ];
  it("el hospital sale del concepto «Paciente X» y queda por confirmar; no se adivina", () => {
    expect(hospitalDeConceptos(["Honorarios", "Paciente EMA"])).toBe("Hospital EMA");
    expect(hospitalDeConceptos(["Honorarios"])).toBeNull();
    const p = proponerHospitales(["Paciente Star Medica"], [], [], fichas);
    expect(p).toEqual([{ nombre: "Star Médica", hospital: "h-star", estado: "por_confirmar", fuente: "concepto" }]);
    const sinConcepto = proponerHospitales([], ["Hospital EMA"], ["Star Médica", "UME"], fichas);
    expect(sinConcepto.map((h) => [h.nombre, h.hospital, h.estado])).toEqual([
      ["Star Médica", "h-star", "por_confirmar"],
      ["UME", null, "por_confirmar"],
      ["Hospital EMA", "h-ema", "por_confirmar"],
    ]);
  });

  it("sin formato autorizado con archivo: «Falta formato»", () => {
    expect(formatoDe(null, "nota_posquirurgica").estado).toBe("falta_formato");
    expect(formatoDe([{ clave: "nota_posquirurgica", nombre: "Nota", codigo: "F-CIR-GM-006", autorizado: false }], "nota_posquirurgica").estado).toBe("falta_formato");
    expect(formatoDe([{ clave: "nota_posquirurgica", nombre: "Nota", archivo: "x.pdf", autorizado: true }], "nota_posquirurgica").estado).toBe("autorizado");
  });

  it("nunca cambia el precio: si no cuadra, aviso «precio actual / precio propuesto»", () => {
    expect(cuadre(149999, 60000, { hospital: 50000 }, null).completo).toBe(false);
    expect(cuadre(149999, 60000, { hospital: 50000, insumos: 20000 }, null)).toMatchObject({ cuadra: true, aviso: null, costo: 130000 });
    const c = cuadre(149999, 80000, { hospital: 60000, insumos: 25000 }, 175000);
    expect(c.cuadra).toBe(false);
    expect(c.aviso).toMatch(/^Precio actual \$149,999 \/ precio propuesto \$175,000\. Costo interno \$165,000\.$/);
  });

  it("perfil por especialidad", () => {
    expect(perfilDeEspecialidad("Neurocirugía")).toBe("cirujano");
    expect(perfilDeEspecialidad("Medicina general")).toBe("general");
    expect(perfilDeEspecialidad("Dermatología")).toBe("especialista");
    expect(perfilDeEspecialidad(null)).toBe("general");
  });
});

describe("indicaciones médicas: avisan sin cambiar nada", () => {
  const base = {
    dieta: "Dieta blanda a tolerancia",
    soluciones: ["Solución Hartmann 1000 ml para 8 horas"],
    cuidados: ["Deambulación asistida a las 6 horas"],
    medicamentos: [
      { nombre: "Ketorolaco", dosis: "30 mg", via: "IV", frecuencia: "cada 8 horas", duracion: "48 horas" },
      { nombre: "Cefalotina", dosis: "1 g", via: "IV", frecuencia: "cada 8 horas", duracion: "" },
      { nombre: "Diclofenaco", dosis: "75 mg", via: "IM", frecuencia: "cada 12 horas", duracion: "3 días" },
      { nombre: "Omeprazol", dosis: "40 cucharadas", via: "IV", frecuencia: "cada 24 horas", duracion: "3 días" },
    ],
  };
  it("alergias sin capturar, dos AINE, antibiótico sin duración y unidad rara", () => {
    const i = limpiarIndicaciones(base);
    const tipos = avisosIndicaciones(i, null).map((a) => a.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["alergias", "aine_doble", "antibiotico_sin_duracion", "unidad"]));
    // No cambia nada de lo escrito.
    expect(i.medicamentos[1].duracion).toBe("");
    expect(i.medicamentos[3].dosis).toBe("40 cucharadas");
  });

  it("texto cortado y nada que avisar cuando todo está completo", () => {
    expect(avisosIndicaciones(limpiarIndicaciones({ ...base, medicamentos: [], cuidados: ["Vigilar sangrado de la herida y"] }), "Penicilina").map((a) => a.tipo)).toEqual(["cortado"]);
    expect(avisosIndicaciones(limpiarIndicaciones({ ...base, medicamentos: [base.medicamentos[0]] }), "Negadas")).toEqual([]);
  });
});
