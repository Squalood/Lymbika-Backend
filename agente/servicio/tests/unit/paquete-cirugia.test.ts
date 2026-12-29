/** Paquetes de cirugía (26-dic-2026): reglas puras de requisitos, hospitales, precio, perfil e indicaciones. */
import { describe, expect, it } from "vitest";
import {
  PLANTILLAS,
  aEstudio,
  renglonesPorHospital,
  porcentajesEfectivos,
  rentabilidadDe,
  sinRespuestaDeEquipo,
  edadEn,
  formatoDe,
  hospitalDeConceptos,
  impideListo,
  perfilDeEspecialidad,
  perfilDeFuentes,
  soloCedula,
  proponerHospitales,
  requisitosDelCaso,
  requisitosDelPaquete,
} from "../../../../src/api/paquete-cirugia/utils/paquete.ts";
import { cotizacionActual, emitirCotizacion, nuevaVersion, versionActual } from "../../../../src/api/paquete-cirugia/utils/cotizacion.ts";
import { agregarAjuste, ajustesDe, quitarAjuste, requisitosExtra } from "../../../../src/api/paquete-cirugia/utils/ajustes.ts";
import { quitarListo } from "../../../../src/api/paquete-cirugia/utils/listo.ts";
import { paquetesActivos } from "../../../../src/api/paquete-cirugia/utils/activo.ts";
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
      costos: { "Star Médica": { hospital: 30000, implantes: 0, insumos: 15000, vigenteHasta: "2027-03-31" }, "Hospital EMA": { hospital: 35000, implantes: 0, insumos: 15000, precioPropuesto: 169999, vigenteHasta: "2027-03-31" } },
      precios: { "rate-star": 149999 },
    };
    const sinPct = renglonesPorHospital(base);
    expect(sinPct.map((r) => r.nombre)).toEqual(["Star Médica", "Hospital EMA", "UME"]);
    // No se supone el porcentaje: falta y no hay margen.
    expect(sinPct[0].faltan).toEqual(["Porcentaje de primer ayudante (lo define dirección)", "Porcentaje de anestesiólogo (lo define dirección)"]);
    expect(sinPct[0].margen).toBeNull();
    expect(sinPct[2].faltan).toEqual(["Hospital", "Implantes (0 si no lleva)", "Insumos", "Vigencia de los costos", "Porcentaje de primer ayudante (lo define dirección)", "Porcentaje de anestesiólogo (lo define dirección)", "Precio de Lymbika"]);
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
      costos: { UME: { hospital: 28000, implantes: 0, insumos: 14000, precioPropuesto: 179999, vigenteHasta: "2027-03-31" } },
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
      costos: { UME: { hospital: 60000, implantes: 0, insumos: 30000, precioPropuesto: 179999, vigenteHasta: "2027-03-31" } },
      precios: {},
    })[0];
    // 80,000 + 60,000 + 30,000 + 16,000 = 186,000 > 179,999
    expect(r).toMatchObject({ costo: 186000, precioActual: null, margen: -6001, perdida: 6001, faltan: [] });
    expect(r.aviso).toBe("Pierdes $6,001 en UME. Precio de Lymbika $179,999 / costo interno $186,000.");
  });

  it("rentabilidad: incompletos, vencidos, pérdida, margen insuficiente y rentable (sin umbral inventado)", () => {
    const base = {
      hospitales: [{ nombre: "UME", hospital: null, estado: "por_confirmar" as const, fuente: "medico" }],
      honorarios: 80000,
      porcentajes: { primerAyudante: 20, segundoAyudante: 10, anestesiologo: 30 },
      equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }, { rol: "Anestesiólogo", participa: false }],
      precios: {},
      hoy: "2026-12-26",
    };
    // costo = 80,000 + 40,000 + 5,000 (implantes) + 20,000 + 3,000 (proveedor) + 16,000 = 164,000
    const costos = (extra: object) => ({ UME: { hospital: 40000, implantes: 5000, insumos: 20000, proveedores: [{ nombre: "Proveedor Sintético", concepto: "Renta de microscopio", monto: 3000 }], precioPropuesto: 179999, vigenteHasta: "2027-01-31", ...extra } });
    const r = (extra: object, margenMinimo?: { pesos: number | null; porcentaje: number | null }) => renglonesPorHospital({ ...base, costos: costos(extra), margenMinimo })[0];
    expect(r({})).toMatchObject({ costo: 164000, margen: 15999, rentabilidad: "rentable", minimoExigido: null });
    expect(r({ implantes: null }).rentabilidad).toBe("costos_incompletos");
    expect(r({ vigenteHasta: "2026-12-01" })).toMatchObject({ rentabilidad: "costos_vencidos", vencidos: true, aviso: null });
    expect(r({ precioPropuesto: 150000 })).toMatchObject({ rentabilidad: "perdida", perdida: 14000 });
    // Mínimo $20,000 o 10 % (18,000): se exige el mayor.
    const bajo = r({}, { pesos: 20000, porcentaje: 10 });
    expect(bajo).toMatchObject({ rentabilidad: "margen_insuficiente", minimoExigido: 20000 });
    expect(bajo.aviso).toBe("Margen insuficiente en UME: $15,999 (mínimo $20,000).");
    expect(r({}, { pesos: null, porcentaje: 8 })).toMatchObject({ rentabilidad: "rentable", minimoExigido: 14400 });
    expect(rentabilidadDe(-1, 100, { pesos: null, porcentaje: null }).rentabilidad).toBe("perdida");
  });

  it("porcentajes: referencia 30/20/10, la plantilla y el acuerdo del paquete mandan; null quita", () => {
    expect(porcentajesEfectivos(undefined, undefined)).toMatchObject({ anestesiologo: 30, primerAyudante: 20, segundoAyudante: 10, fuente: { anestesiologo: "referencia" } });
    const p = porcentajesEfectivos({ anestesiologo: 25 }, { primerAyudante: 18, segundoAyudante: null });
    expect(p).toMatchObject({ anestesiologo: 25, primerAyudante: 18, segundoAyudante: null, fuente: { anestesiologo: "acuerdo", primerAyudante: "plantilla", segundoAyudante: null } });
    // Solo aplica si participa: el segundo ayudante que no participa es $0 aunque no tenga %.
    const fila = renglonesPorHospital({
      hospitales: [{ nombre: "UME", hospital: null, estado: "por_confirmar", fuente: "medico" }],
      honorarios: 100000,
      porcentajes: porcentajesEfectivos(undefined, undefined),
      equipoQuirurgico: [{ rol: "Primer ayudante" }, { rol: "Segundo ayudante", participa: false }, { rol: "Anestesiólogo" }],
      costos: { UME: { hospital: 1, implantes: 0, insumos: 1, precioPropuesto: 200000, vigenteHasta: "2027-01-01" } },
      precios: {},
    })[0];
    expect(fila.equipo.map((e) => [e.clave, e.monto, e.fuente])).toEqual([
      ["primerAyudante", 20000, "referencia"],
      ["segundoAyudante", 0, "referencia"],
      ["anestesiologo", 30000, "referencia"],
    ]);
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

describe("cotizaciones versionadas y ajustes del paciente", () => {
  const datos = {
    emitidaEn: "2026-12-26T18:00:00.000Z",
    emitidaPor: "Equipo Sintético",
    serviceRate: "rate-ema",
    paquete: "1 Nivel",
    cirugia: "Columna lumbar (prueba)",
    cirujano: "Dr. Sintético A",
    hospital: "Hospital EMA",
    conceptos: ["Paciente Hospital EMA", "Honorarios"],
    noIncluye: [],
    importe: 189999,
    vigenteHasta: "2027-01-25",
    precioVersion: 1,
  };
  it("cada emisión es una versión congelada; la anterior queda reemplazada; pide motivo y vigencia", () => {
    expect(emitirCotizacion([], { ...datos, vigenteHasta: "" }, null, "2026-12-26")).toEqual({ error: "Escribe hasta cuándo vale la cotización (hoy o después)." });
    const v1 = emitirCotizacion([], datos, null, "2026-12-26");
    if ("error" in v1) throw new Error(v1.error);
    expect(v1.nueva).toMatchObject({ version: 1, estado: "vigente", importe: 189999, motivo: null });
    expect(emitirCotizacion(v1.lista, { ...datos, importe: 199999 }, null, "2026-12-27")).toEqual({ error: "Ya hay una cotización emitida: escribe el motivo de la nueva versión." });
    const v2 = emitirCotizacion(v1.lista, { ...datos, importe: 199999, precioVersion: 2 }, "Cambió el precio del hospital", "2026-12-27");
    if ("error" in v2) throw new Error(v2.error);
    expect(v2.lista.map((c) => [c.version, c.estado, c.importe])).toEqual([
      [1, "reemplazada", 189999],
      [2, "vigente", 199999],
    ]);
    expect(cotizacionActual(v2.lista, "2027-02-01")).toMatchObject({ version: 2, vencida: true });
  });
  it("versiones del precio: el que ya existía es la 1", () => {
    const l = nuevaVersion([], 149999, 159999, "Dirección", "ajuste", "2026-12-26T00:00:00Z");
    expect(l.map((x) => [x.version, x.precio])).toEqual([
      [1, 149999],
      [2, 159999],
    ]);
    expect(versionActual(l)).toBe(2);
    expect(versionActual([])).toBe(1);
  });
  it("ajustes: solo del paciente, sin repetir lo del paquete; los estudios se vuelven requisitos", () => {
    const vacio = ajustesDe(null);
    expect(agregarAjuste(vacio, "estudio", "Resonancia magnética de columna lumbar", "Dr.", "x", ["Resonancia magnética de columna lumbar"])).toEqual({ error: "Eso ya está en este caso." });
    const r = agregarAjuste(vacio, "estudio", "Densitometría ósea", "Dr.", "x", []);
    if ("error" in r) throw new Error(r.error);
    expect(requisitosExtra(r.ajustes)).toEqual([{ clave: "extra_estudio_densitometria_osea", nombre: "Densitometría ósea", tipo: "estudio", regla: { siempre: true } }]);
    expect(quitarAjuste(r.ajustes, "estudio", "extra_estudio_densitometria_osea")?.estudio).toEqual([]);
    expect(quitarAjuste(r.ajustes, "material", "nada")).toBeNull();
  });
});

describe("interruptor PAQUETES_CIRUGIA", () => {
  const strapiFalso = () => {
    const llamadas: string[] = [];
    return { llamadas, db: { query: () => ({ update: async () => llamadas.push("update") }) }, service: () => ({ registrar: async () => llamadas.push("bitacora") }) };
  };
  it("apagado: no toca el caso ni la bitácora; encendido: quita «Listo para operar»", async () => {
    const antes = process.env.PAQUETES_CIRUGIA;
    try {
      for (const v of ["0", "no", "apagado", "OFF", "false"]) {
        process.env.PAQUETES_CIRUGIA = v;
        expect(paquetesActivos()).toBe(false);
        const s = strapiFalso();
        expect(await quitarListo(s, { id: 1, documentId: "x", listoParaOperarEn: "2026-12-27" }, "prueba", 1)).toBe(false);
        expect(s.llamadas).toEqual([]);
      }
      for (const v of ["", "1", "si"]) {
        process.env.PAQUETES_CIRUGIA = v;
        expect(paquetesActivos()).toBe(true);
      }
      const s = strapiFalso();
      expect(await quitarListo(s, { id: 1, documentId: "x", listoParaOperarEn: "2026-12-27" }, "prueba", 1)).toBe(true);
      expect(s.llamadas).toEqual(["update", "bitacora"]);
    } finally {
      if (antes === undefined) delete process.env.PAQUETES_CIRUGIA;
      else process.env.PAQUETES_CIRUGIA = antes;
    }
  });
});

describe("perfil con todas las fuentes (caso Dr. Guinto, 28-dic-2026, sintético)", () => {
  it("datos de receta que solo dicen la cédula: manda el servicio de la ficha", () => {
    // Antes ganaba «Cédula de especialidad 1234567» → especialista, aunque la ficha dijera Neurocirugía.
    expect(perfilDeEspecialidad("Cédula de especialidad 1234567")).toBe("especialista");
    expect(perfilDeFuentes("Cédula de especialidad 1234567", ["Neurocirugía"])).toEqual({ perfil: "cirujano", especialidad: "Neurocirugía" });
  });
  it("gana lo más quirúrgico entre receta y servicios", () => {
    expect(perfilDeFuentes("Medicina general", ["Cirugía general"]).perfil).toBe("cirujano");
    expect(perfilDeFuentes("Neurocirugía", []).perfil).toBe("cirujano");
    expect(perfilDeFuentes(null, ["Dermatología", "Ortopedia"])).toEqual({ perfil: "cirujano", especialidad: "Ortopedia" });
    expect(perfilDeFuentes("Dermatología", []).perfil).toBe("especialista");
    expect(perfilDeFuentes("Medicina general", []).perfil).toBe("general");
  });
  it("sin nada que diga especialidad: general, y la cédula no cuenta", () => {
    expect(perfilDeFuentes("", [])).toEqual({ perfil: "general", especialidad: null });
    expect(perfilDeFuentes("Cédula 1234567", [null])).toEqual({ perfil: "general", especialidad: null });
    expect(soloCedula("8536977")).toBe(true);
    expect(soloCedula("Neurocirugía")).toBe(false);
  });
});
