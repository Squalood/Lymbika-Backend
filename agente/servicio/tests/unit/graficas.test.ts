import { describe, expect, it } from "vitest";
import { aplicarGraficas, graficasDe, registrarGraficas, type Grafica } from "../../src/servicios/graficas.ts";
import { PROMPT_SISTEMA, ANEXO_GRUPO } from "../../src/agente.ts";

describe("gráficas del chat (solo con datos de las herramientas)", () => {
  it("resumen diario → casos abiertos por etapa, en el orden del embudo", () => {
    const [g] = graficasDe("resumen_operacion", { resumen: { porEtapa: { scheduled: 2, new: 5, in_assessment: 3 } }, fuente: "Resumen diario" });
    expect(g.titulo).toBe("Casos abiertos por etapa");
    expect(g.filas).toEqual([
      { etiqueta: "Nuevo", valor: 5 },
      { etiqueta: "Valoración / estudios", valor: 3 },
      { etiqueta: "Programado", valor: 2 },
    ]);
    expect(g.total).toBe(10);
    expect(g.fuente).toBe("Resumen diario");
  });

  it("resumen semanal → nuevos por canal y cirugías de la semana por día", () => {
    const gs = graficasDe("resumen_operacion", {
      resumen: {
        nuevos: { porCanal: { whatsapp: 4, web: 1, sin_canal: 0 } },
        cirugiasSemana: { lista: [{ surgeryDate: "2026-12-07" }, { surgeryDate: "2026-12-07T15:00:00Z" }, { surgeryDate: "2026-12-09" }] },
      },
    });
    expect(gs.map((g) => g.titulo)).toEqual(["Casos nuevos por canal", "Cirugías de la semana"]);
    expect(gs[0].filas).toEqual([{ etiqueta: "WhatsApp", valor: 4 }, { etiqueta: "Web", valor: 1 }]);
    expect(gs[1].filas).toEqual([{ etiqueta: "Lun", valor: 2 }, { etiqueta: "Mié", valor: 1 }]);
  });

  it("reporte de origen → contactos por canal; cirugías → por hospital; pendientes → avance del día", () => {
    expect(graficasDe("reporte_origen", { rango: { desde: "2026-11-01", hasta: "2026-11-30" }, porCanal: { phone: 2, whatsapp: 7 } })[0]).toMatchObject({
      titulo: "Contactos por canal (2026-11-01 a 2026-11-30)",
      filas: [{ etiqueta: "WhatsApp", valor: 7 }, { etiqueta: "Teléfono", valor: 2 }],
    });
    expect(graficasDe("contar_cirugias", { porHospital: { "Star Médica": 3 }, fuente: "x" })[0].filas).toEqual([{ etiqueta: "Star Médica", valor: 3 }]);
    expect(graficasDe("mis_pendientes", { avance: { completadas: 3, meta: 5 } })[0]).toMatchObject({ tipo: "avance", total: 3, meta: 5 });
    expect(graficasDe("mis_pendientes", { avance: null })).toEqual([]);
  });

  it("herramientas sin números o datos vacíos no dan gráfica", () => {
    expect(graficasDe("buscar_casos", { total: 3 })).toEqual([]);
    expect(graficasDe("reporte_origen", { porCanal: {} })).toEqual([]);
    expect(graficasDe("resumen_operacion", { resumen: null })).toEqual([]);
  });

  it("más de 8 categorías se juntan en Otros", () => {
    const conteo = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`h${i}`, 11 - i]));
    const [g] = graficasDe("contar_cirugias", { porHospital: conteo });
    expect(g.filas).toHaveLength(8);
    expect(g.filas[7]).toEqual({ etiqueta: "Otros", valor: 4 + 3 + 2 + 1 });
  });

  it("registrar asigna ids G1, G2… con tope de 6", () => {
    const lista: Grafica[] = [];
    for (let i = 0; i < 8; i++) registrarGraficas(lista, "reporte_origen", { porCanal: { web: i + 1 } });
    expect(lista.map((g) => g.id)).toEqual(["G1", "G2", "G3", "G4", "G5", "G6"]);
  });

  it("el texto final solo conserva marcadores de gráficas armadas por el servidor", () => {
    const lista: Grafica[] = [];
    registrarGraficas(lista, "reporte_origen", { porCanal: { web: 2 } });
    const r = aplicarGraficas("La mayoría llega por web.\n\n[[grafica:G1]]\n\n[[grafica:G9]]\n[[ Grafica : g1 ]]\nFuente: Reporte", lista);
    expect(r.texto).toBe("La mayoría llega por web.\n\n[[grafica:G1]]\n\nFuente: Reporte");
    expect(r.graficas.map((g) => g.id)).toEqual(["G1"]);
    expect(aplicarGraficas("Sin gráficas [[grafica:G1]]", []).texto).toBe("Sin gráficas");
  });

  it("el prompt pide 2 a 3 líneas y gráficas solo de la herramienta; el grupo, sin gráficas", () => {
    expect(PROMPT_SISTEMA).toContain("de 2 a 3 líneas");
    expect(PROMPT_SISTEMA).toContain("[[grafica:G1]]");
    expect(PROMPT_SISTEMA).toContain("Nunca escribas tú los números de una gráfica");
    expect(ANEXO_GRUPO).toContain("sin gráficas");
  });
});
