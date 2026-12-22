/** P0 verdad operativa (21-dic-2026): una fila por documento y cifras con estado. Datos sintéticos. */

import { describe, expect, it } from "vitest";
import { metricaVentas, unaPorDocumento, type VentaPOS } from "../../../../src/api/operacion/utils/metricas-pos.ts";

const v = (doc: string, total: number, extra: Partial<VentaPOS> = {}): VentaPOS => ({ documentId: doc, fecha: "2026-12-21T18:00:00.000Z", total, estado: "completada", operador: "Caja", farmacia: "Farmacia Uno", farmaciaId: "f1", metodoPago: "efectivo", ...extra });
const caja = (estado: string, extra: Record<string, unknown> = {}) => ({ fecha: "2026-12-21T15:00:00.000Z", estado, farmacia: "Farmacia Uno", diffMXN: null, diffCard: null, diffTransfe: null, operador: "Caja", ...extra });
const DIA = { desde: "2026-12-21", hasta: "2026-12-21", hoy: "2026-12-21" };

describe("una fila por documento", () => {
  it("regresión: 82 filas (borrador + publicada) son 41 ventas, no «la mitad» a ojo", () => {
    const filas = Array.from({ length: 41 }, (_, i) => [
      { id: i * 2 + 1, documentId: `d${i}`, publishedAt: null, total: 205.5 },
      { id: i * 2 + 2, documentId: `d${i}`, publishedAt: "2026-12-21", total: 205.5 },
    ]).flat();
    const r = unaPorDocumento(filas);
    expect(r.filas).toHaveLength(41);
    expect(r.descartadas).toBe(41);
    expect(r.filas.every((f) => f.publishedAt)).toBe(true);
  });

  it("un documento solo en borrador cuenta una vez; si el borrador cambió, gana la publicada", () => {
    const r = unaPorDocumento([
      { id: 1, documentId: "a", publishedAt: null, total: 10 },
      { id: 2, documentId: "b", publishedAt: null, total: 99 },
      { id: 3, documentId: "b", publishedAt: "x", total: 50 },
    ]);
    expect(r.filas.map((f) => f.total).sort()).toEqual([10, 50]);
  });
});

describe("métrica de ventas", () => {
  it("sin canceladas, con devoluciones; caja abierta hoy = PROVISIONAL", () => {
    const m = metricaVentas({
      ventas: [v("a", 100), v("b", 250), v("c", 999, { estado: "cancelada" })],
      devoluciones: [{ documentId: "r", fecha: "2026-12-21T19:00:00.000Z", monto: 50, estado: "Completada", farmacia: "Farmacia Uno", farmaciaId: "f1" }],
      cajas: [caja("Abierta")],
      ...DIA,
    });
    expect(m).toMatchObject({ ventaRegistrada: 350, devoluciones: 50, ventaNeta: 300, operaciones: 2, canceladas: 1, estado: "PROVISIONAL", moneda: "MXN" });
  });

  it("corte con diferencia = INCONSISTENTE y dice que no es faltante confirmado", () => {
    const m = metricaVentas({ ventas: [v("a", 100)], devoluciones: [], cajas: [caja("Cerrada", { diffMXN: -80 })], ...DIA, hoy: "2026-12-22" });
    expect(m.estado).toBe("INCONSISTENTE");
    expect(m.inconsistencias[0]).toMatch(/no es faltante confirmado/);
  });

  it("todo cerrado sin diferencias = VERIFICADO", () => {
    const m = metricaVentas({ ventas: [v("a", 100)], devoluciones: [], cajas: [caja("Cerrada", { diffMXN: 0 })], ...DIA, hoy: "2026-12-22" });
    expect(m.estado).toBe("VERIFICADO");
  });

  it("sin registros = SIN_INFORMACION, no $0 confirmado", () => {
    const m = metricaVentas({ ventas: [], devoluciones: [], cajas: [], ...DIA, farmaciasActivas: ["Farmacia Uno"] });
    expect(m.estado).toBe("SIN_INFORMACION");
    expect(m.porFarmacia[0].motivo).toMatch(/no significa \$0/);
  });

  it("caja de ayer sin corte = INCOMPLETO; farmacia activa sin datos baja VERIFICADO a INCOMPLETO", () => {
    expect(metricaVentas({ ventas: [v("a", 1, { fecha: "2026-12-20T18:00:00.000Z" })], devoluciones: [], cajas: [caja("Abierta", { fecha: "2026-12-20T15:00:00.000Z" })], desde: "2026-12-20", hasta: "2026-12-21", hoy: "2026-12-21" }).estado).toBe("INCOMPLETO");
    const m = metricaVentas({ ventas: [v("a", 100)], devoluciones: [], cajas: [caja("Cerrada")], ...DIA, hoy: "2026-12-22", farmaciasActivas: ["Farmacia Uno", "Farmacia Dos"] });
    expect(m.estado).toBe("INCOMPLETO");
  });

  it("solo proveeduría queda fuera del total; ventas sin caja ese día = INCONSISTENTE", () => {
    const m = metricaVentas({ ventas: [v("a", 100), v("w", 500, { farmacia: "Wiebe" })], devoluciones: [], cajas: [], ...DIA, excluir: ["Wiebe"] });
    expect(m.ventaRegistrada).toBe(100);
    expect(m.estado).toBe("INCONSISTENTE");
  });
});
