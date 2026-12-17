/** Medicamentos por caducar: tramos, orden, qué hacer y línea del tablero. */
import { describe, expect, it } from "vitest";
import { lineaTablero, porFarmacia, tramoDe } from "../../../../src/api/operacion/utils/caducidades.ts";

const HOY = "2026-12-17";
const lote = (producto: string, caduca: string, cantidad = 5, farmaciaId = "f1") => ({ farmacia: farmaciaId === "f1" ? "R+C Delicias" : "Lymbika", farmaciaId, producto, lote: "L1", caduca, cantidad });

describe("caducidades", () => {
  it("tramos: vencido, 30, 60, 90; más lejos no cuenta", () => {
    expect(tramoDe("2026-12-16", HOY)).toBe("vencido");
    expect(tramoDe("2026-12-17", HOY)).toBe("30");
    expect(tramoDe("2027-01-16", HOY)).toBe("30");
    expect(tramoDe("2027-02-10", HOY)).toBe("60");
    expect(tramoDe("2027-03-17", HOY)).toBe("90");
    expect(tramoDe("2027-03-18", HOY)).toBeNull();
  });

  it("por farmacia, lo más cercano primero y qué hacer; sin existencia no cuenta", () => {
    const g = porFarmacia([lote("Paracetamol", "2027-01-05"), lote("Amoxicilina", "2026-12-01", 3), lote("Ibuprofeno", "2027-02-01", 0), lote("Omeprazol", "2027-03-01", 2, "f2")], HOY);
    const rc = g.find((x) => x.farmaciaId === "f1")!;
    expect(rc.vencidos).toBe(1);
    expect(rc.en30).toBe(1);
    expect(rc.lineas[0]).toBe("2026-12-01 · Amoxicilina (lote L1) · 3 pzas · retirar del anaquel y registrar la merma en el POS");
    expect(rc.lineas[1]).toMatch(/Paracetamol.*promover o mover/);
    expect(g.find((x) => x.farmaciaId === "f2")!.en90).toBe(1);
    expect(lineaTablero(g)).toBe("Caducidades: 1 lotes vencidos con existencia, 1 caducan en 30 días, 1 en 31–90 días");
    expect(lineaTablero([])).toBe("Caducidades: nada vence en 90 días");
  });
});
