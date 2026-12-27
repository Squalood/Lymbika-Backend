/** Paquetes de cirugía (26-dic-2026): reglas puras de requisitos, hospitales, precio, perfil e indicaciones. */
import { describe, expect, it } from "vitest";
import {
  PLANTILLAS,
  aEstudio,
  renglonesPorHospital,
  sinRespuestaDeEquipo,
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

  it("un renglón por hospital: el precio publicado queda en su hospital; los demás necesitan todos sus costos", () => {
    const base = {
      hospitales: [
        { nombre: "Star Médica", hospital: "h-star", estado: "confirmado" as const, fuente: "concepto", serviceRate: "rate-star" },
        { nombre: "Hospital EMA", hospital: "h-ema", estado: "por_confirmar" as const, fuente: "medico" },
        { nombre: "UME", hospital: null, estado: "por_confirmar" as const, fuente: "medico" },
      ],
      honorarios: 80000,
      porcentajes: { primerAyudante: null, segundoAyudante: null, anestesiologo: null },
      equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }, { rol: "Anestesiólogo" }],
      costos: { "Star Médica": { hospital: 30000, insumos: 15000 }, "Hospital EMA": { hospital: 35000, insumos: 15000, precioPropuesto: 169999 } },
      precios: { "rate-star": 149999 },
    };
    const sinPct = renglonesPorHospital(base);
    expect(sinPct.map((r) => r.nombre)).toEqual(["Star Médica", "Hospital EMA", "UME"]);
    // No se supone el porcentaje: falta y no hay margen.
    expect(sinPct[0].faltan).toEqual(["Porcentaje de primer ayudante (lo define dirección)", "Porcentaje de anestesiólogo (lo define dirección)"]);
    expect(sinPct[0].margen).toBeNull();
    expect(sinPct[2].faltan).toEqual(["Hospital", "Insumos", "Porcentaje de primer ayudante (lo define dirección)", "Porcentaje de anestesiólogo (lo define dirección)", "Precio de Lymbika"]);
    const con = renglonesPorHospital({ ...base, porcentajes: { primerAyudante: 20, segundoAyudante: null, anestesiologo: 25 } });
    // Star: 80,000 + 30,000 + 15,000 + 16,000 (20 %) + 20,000 (25 %) = 161,000; segundo ayudante no lo pidió (0).
    expect(con[0]).toMatchObject({ costo: 161000, total: 149999, precioActual: 149999, margen: -11001, faltan: [] });
    expect(con[0].equipo.find((e) => e.clave === "segundoAyudante")).toMatchObject({ participa: false, aplica: false, monto: 0 });
    expect(con[0].perdida).toBe(11001);
    expect(con[0].aviso).toBe("Precio actual $149,999 / precio propuesto $161,000. Costo interno $161,000.");
    // EMA: sin precio publicado; total = precio de Lymbika, sin aviso de precio actual.
    expect(con[1]).toMatchObject({ costo: 166000, total: 169999, precioActual: null, margen: 3999, perdida: null, aviso: null, faltan: [] });
  });

  it("anestesiólogo y ayudantes sin Sí ni No nunca cuentan como $0: faltan", () => {
    const r = renglonesPorHospital({
      hospitales: [{ nombre: "UME", hospital: null, estado: "por_confirmar", fuente: "medico" }],
      honorarios: 80000,
      porcentajes: { primerAyudante: 20, segundoAyudante: 10, anestesiologo: 25 },
      equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Instrumentista" }],
      costos: { UME: { hospital: 28000, insumos: 14000, precioPropuesto: 179999 } },
      precios: {},
    })[0];
    expect(r.equipo.map((e) => [e.rol, e.participa, e.monto])).toEqual([
      ["Primer ayudante", true, 16000],
      ["Segundo ayudante", null, null],
      ["Anestesiólogo", null, null],
    ]);
    expect(r.faltan).toEqual(["¿Participa segundo ayudante? (Sí o No)", "¿Participa anestesiólogo? (Sí o No)"]);
    expect(r.margen).toBeNull();
    expect(sinRespuestaDeEquipo([{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }])).toEqual(["Anestesiólogo"]);
  });

  it("paquete nuevo con margen negativo avisa «Pierdes $X»", () => {
    const r = renglonesPorHospital({
      hospitales: [{ nombre: "UME", hospital: null, estado: "por_confirmar", fuente: "medico" }],
      honorarios: 80000,
      porcentajes: { primerAyudante: 20, segundoAyudante: 10, anestesiologo: 25 },
      equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }, { rol: "Anestesiólogo", participa: false }],
      costos: { UME: { hospital: 60000, insumos: 30000, precioPropuesto: 179999 } },
      precios: {},
    })[0];
    // 80,000 + 60,000 + 30,000 + 16,000 = 186,000 > 179,999
    expect(r).toMatchObject({ costo: 186000, precioActual: null, margen: -6001, perdida: 6001, faltan: [] });
    expect(r.aviso).toBe("Pierdes $6,001 en UME. Precio de Lymbika $179,999 / costo interno $186,000.");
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

  it("reconoce marca + genérico y marca + marca; lo desconocido dice «No pude revisar»", () => {
    const m = (nombre: string, duracion = "48 horas") => ({ nombre, dosis: "40 mg", via: "IV", frecuencia: "cada 12 horas", duracion });
    const av = (meds: any[]) => avisosIndicaciones(limpiarIndicaciones({ ...base, medicamentos: meds }), "Negadas");
    expect(av([m("Dynastat"), m("Ketorolaco")])).toEqual([{ tipo: "aine_doble", texto: "Dos antiinflamatorios juntos: Dynastat (parecoxib) y Ketorolaco." }]);
    expect(av([m("Dynastat"), m("Voltaren 75")])[0].texto).toBe("Dos antiinflamatorios juntos: Dynastat (parecoxib) y Voltaren 75 (diclofenaco).");
    expect(av([m("Dynastat"), m("Ketorolaco"), m("Voltaren")])[0].texto).toBe("3 antiinflamatorios juntos: Dynastat (parecoxib), Ketorolaco y Voltaren (diclofenaco).");
    expect(av([m("Dolac"), m("Supradol")])[0].texto).toBe("El mismo antiinflamatorio dos veces: Dolac (ketorolaco) y Supradol (ketorolaco).");
    expect(av([m("Keflin", "")])[0]).toMatchObject({ tipo: "antibiotico_sin_duracion", texto: "Keflin (cefalotina): antibiótico sin duración." });
    expect(av([m("Xyzetol")])).toEqual([{ tipo: "no_revisado", texto: "No pude revisar: Xyzetol. No está en la lista de medicamentos que reconozco; revísalo tú." }]);
    // «Amoxicilina con ácido clavulánico» no se confunde con amoxicilina sola; Tempra se reconoce y no avisa.
    expect(av([m("Augmentin"), m("Tempra")])).toEqual([]);
  });

  it("texto cortado y nada que avisar cuando todo está completo", () => {
    expect(avisosIndicaciones(limpiarIndicaciones({ ...base, medicamentos: [], cuidados: ["Vigilar sangrado de la herida y"] }), "Penicilina").map((a) => a.tipo)).toEqual(["cortado"]);
    expect(avisosIndicaciones(limpiarIndicaciones({ ...base, medicamentos: [base.medicamentos[0]] }), "Negadas")).toEqual([]);
  });
});
