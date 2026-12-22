/** Fase 2 (21-dic-2026): farmacia que ya vende vs «decidir su apertura». Datos sintéticos. */

import { describe, expect, it } from "vitest";
import { detectarContradicciones, hechosDeOperacion, senasDe } from "../../../../src/api/operacion/utils/contradicciones.ts";
import type { TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";
import type { VentaPOS } from "../../../../src/api/operacion/utils/metricas-pos.ts";

const venta = (farmacia: string, fecha: string, estado = "completada"): VentaPOS => ({ documentId: `${farmacia}${fecha}`, fecha, total: 100, estado, operador: null, farmacia, farmaciaId: "f", metodoPago: null });
const tarea = (titulo: string, extra: Partial<TareaOp> = {}): TareaOp =>
  ({ documentId: titulo, titulo, estado: "pendiente", tipo: "seguimiento", confidencial: false, prioridad: "normal", vencimiento: null, minutos: 15, responsableId: 1, sugeridoId: null, aceptacion: "aceptada", evidencia: null, completadaEn: null, bloqueadaDesde: null, iniciadaEn: null, origen: null, opKey: null, casoDocumentId: null, folio: null, createdAt: "2026-11-01", ...extra }) as TareaOp;
const ventas = [venta("Farma Sintética Norte", "2026-12-02T18:00:00Z"), venta("Farma Sintética Norte", "2026-12-20T18:00:00Z")];

describe("contradicciones", () => {
  it("reconoce la farmacia por su palabra distintiva", () => {
    expect(senasDe("Farma Sintética Norte")).toEqual(["sintetica", "norte"]);
  });

  it("tarea abierta de decidir la apertura de una farmacia que ya vende: se señala con evidencia, no se cierra", () => {
    const r = detectarContradicciones({ ventas, tareas: [tarea("Decidir fecha de apertura de Norte")], hoy: "2026-12-21" });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ farmacia: "Farma Sintética Norte", evidencia: { ventas30: 2, primeraVenta: "2026-12-02" }, item: { fuente: "tarea", regulatorio: false } });
    expect(r[0].recomendacion).toMatch(/ya vende/);
  });

  it("requisito regulatorio: se marca para confirmar, nunca como cumplido", () => {
    const r = detectarContradicciones({ ventas, tareas: [tarea("Aviso de funcionamiento COFEPRIS para abrir Norte", { tipo: "regulatorio" })], hoy: "2026-12-21" });
    expect(r[0].item.regulatorio).toBe(true);
    expect(r[0].recomendacion).toMatch(/NO se da por cumplido/);
  });

  it("línea del contexto de empresa también cuenta; tareas cerradas, otras farmacias o sin ventas no", () => {
    const r = detectarContradicciones({
      ventas: [...ventas, venta("Farma Sintética Sur", "2026-12-10T18:00:00Z", "cancelada")],
      tareas: [tarea("Decidir apertura de Norte", { estado: "hecha" }), tarea("Decidir apertura de Sur"), tarea("Revisar inventario de Norte")],
      contexto: ["- Abrir Norte en diciembre"],
      hoy: "2026-12-21",
    });
    expect(r.map((x) => x.item.fuente)).toEqual(["contexto"]);
    expect(hechosDeOperacion(r)[0]).toMatch(/YA OPERA/);
  });
});
