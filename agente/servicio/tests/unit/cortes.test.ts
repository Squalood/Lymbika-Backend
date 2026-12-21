/** 21-dic-2026: cortes de caja del POS para dirección (solo lectura). Datos sintéticos. */

import { describe, expect, it } from "vitest";
import { aFila, resumenCortes } from "../../../../src/api/operacion/utils/cortes.ts";

const caja = (x: Record<string, unknown>) => aFila({ pharmacy: { nombre: "Farmacia Uno" }, operador: "Ana", ...x });

describe("cortes de caja", () => {
  it("suma lo cerrado y señala caja sin corte y diferencia", () => {
    const r = resumenCortes(
      [
        caja({ fecha: "2026-12-21T15:00:00Z", estado: "Cerrada", closedBy: "Ana", finalCashMXN: "1500", expectedMXN: "1580", diffMXN: "-80", finalCard: "900", finalTransfe: "200" }),
        caja({ fecha: "2026-12-20T15:00:00Z", estado: "Abierta" }),
        caja({ fecha: "2026-12-10T15:00:00Z", estado: "Cerrada", finalCashMXN: "999" }),
      ],
      "2026-12-21",
      "2026-12-20",
    );
    const f = r.farmacias[0];
    expect(f.totales).toMatchObject({ cortes: 1, efectivoContado: 1500, tarjeta: 900, transferencia: 200, diferenciaEfectivo: -80 });
    expect(f.atencion).toHaveLength(2);
    expect(f.atencion.join(" ")).toMatch(/sin corte.*Ana/);
    expect(f.atencion.join(" ")).toMatch(/-80/);
  });

  it("la caja abierta de hoy no es «sin corte» todavía", () => {
    const r = resumenCortes([caja({ fecha: "2026-12-21T15:00:00Z", estado: "Abierta" })], "2026-12-21", "2026-12-21");
    expect(r.farmacias[0].atencion).toEqual([]);
    expect(r.farmacias[0].cajas[0].abiertaAun).toBe(true);
  });
});
