/**
 * Precios por sucursal (operacion/utils/precios.ts): el mismo cálculo que el POS
 * (tarifas.ts + pricing.ts). Datos sintéticos.
 */
import { describe, expect, it } from "vitest";
import { conIva, leerTarifas, precioEnTarifa, servicioConIva } from "../../../../src/api/operacion/utils/precios.ts";

const tarifas = leerTarifas([
  {
    nombre: "Precio Sucursal",
    precioBase: "priceMember",
    reglas: [
      { grupo: "patente", porcentaje: 10 },
      { grupo: "generico", porcentaje: "20" },
      { grupo: "categoria", categoria: { slug: "insumos" }, porcentaje: 5 },
    ],
  },
  { nombre: "Precio Sucursal", precioBase: "price", reglas: [{ grupo: "patente", porcentaje: 1 }] }, // repetida: se descarta
  { nombre: "Sin reglas", reglas: [] },
  { nombre: "Categoría sin categoría", reglas: [{ grupo: "categoria", porcentaje: 3 }] },
  { nombre: "Mostrador +2", precioBase: "price", reglas: [{ grupo: "generico", porcentaje: 2 }, { grupo: "patente", porcentaje: -4 }] },
]);

describe("precios por sucursal", () => {
  it("descarta tarifas repetidas, sin reglas o con reglas inválidas", () => {
    expect(tarifas.map((t) => t.nombre)).toEqual(["Precio Sucursal", "Mostrador +2"]);
    expect(tarifas[1].reglas).toHaveLength(1);
  });

  it("aplica la regla por tipo sobre el precio base y suma el IVA", () => {
    const t = tarifas[0];
    expect(precioEnTarifa({ price: 120, priceMember: 100, drug_type: "branded", impuesto: "iva0" }, t)).toEqual({ precio: 110, porcentaje: 10 });
    expect(precioEnTarifa({ price: 120, priceMember: 100, drug_type: "generic", impuesto: "iva16" }, t)).toEqual({ precio: 139.2, porcentaje: 20 });
  });

  it("la categoría gana a patente o genérico", () => {
    expect(precioEnTarifa({ price: 50, priceMember: 40, drug_type: "branded", categoria: "insumos" }, tarifas[0])?.porcentaje).toBe(5);
  });

  it("sin regla o sin precio base no aplica (va a mostrador)", () => {
    expect(precioEnTarifa({ price: 50, priceMember: 40, drug_type: null }, tarifas[0])).toBeNull();
    expect(precioEnTarifa({ price: 50, priceMember: null, drug_type: "generic" }, tarifas[0])).toBeNull();
  });

  it("mostrador y consultas con su IVA", () => {
    expect(conIva(100, "iva16")).toBe(116);
    expect(conIva(35, null)).toBe(35);
    expect(conIva(null, "iva8")).toBeNull();
    expect(servicioConIva(500)).toBe(540);
  });
});
