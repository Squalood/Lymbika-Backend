import { describe, expect, it } from "vitest";
import {
  FrenoIntentos,
  alertaDe,
  cubre,
  evaluarLinea,
  firmarAutorizacion,
  leerAutorizacion,
  limpiarMotivo,
  type Autorizacion,
} from "../../../../src/api/pos-stock/utils/bajo-costo.ts";

// Datos sintéticos.
describe("evaluarLinea: precio sin IVA contra costo", () => {
  it("ok cuando cubre el costo", () => {
    expect(evaluarLinea(116, "iva16", 100).estado).toBe("ok");
  });
  it("bajo-costo y precio mínimo con y sin IVA", () => {
    const e = evaluarLinea(110, "iva16", 100);
    expect(e.estado).toBe("bajo-costo");
    expect(e.precioSinIva).toBe(94.83);
    expect(e.minimoSinIva).toBe(100);
    expect(e.minimoConIva).toBe(116);
  });
  it("iva0 compara el precio completo", () => {
    expect(evaluarLinea(99.99, "iva0", 100).estado).toBe("bajo-costo");
    expect(evaluarLinea(100, "iva0", 100).estado).toBe("ok");
  });
  it("medio centavo de tolerancia por redondeo", () => {
    expect(evaluarLinea(108, "iva8", 100.004).estado).toBe("ok");
  });
  it("sin costo no bloquea: sin-costo", () => {
    expect(evaluarLinea(50, "iva0", null).estado).toBe("sin-costo");
    expect(evaluarLinea(50, "iva0", 0).estado).toBe("sin-costo");
  });
  it("costo más de 3 veces el precio: costo-dudoso, no pide subir precio", () => {
    expect(evaluarLinea(101, "iva0", 914.19).estado).toBe("costo-dudoso");
    expect(evaluarLinea(100, "iva0", 300).estado).toBe("bajo-costo");
  });
});

describe("autorización firmada", () => {
  const a: Autorizacion = { v: 1, autorizoId: 2, autorizoNombre: "encargada-prueba", cajeroId: 3, farmacia: "farm-1", motivo: "Cliente frecuente, precio pactado", fecha: "2026-12-28T18:00:00.000Z", lineas: [{ productDocumentId: "p1", unitPrice: 90 }] };
  it("se lee con el mismo secreto", () => {
    expect(leerAutorizacion(firmarAutorizacion(a, "s1"), "s1")).toEqual(a);
  });
  it("otro secreto, alterada o basura = null", () => {
    const t = firmarAutorizacion(a, "s1");
    expect(leerAutorizacion(t, "s2")).toBeNull();
    const [c, f] = t.split(".");
    const otra = Buffer.from(JSON.stringify({ ...a, lineas: [{ productDocumentId: "p1", unitPrice: 1 }] })).toString("base64url");
    expect(leerAutorizacion(`${otra}.${f}`, "s1")).toBeNull();
    expect(leerAutorizacion(`${c}.x`, "s1")).toBeNull();
    expect(leerAutorizacion("basura", "s1")).toBeNull();
    expect(leerAutorizacion({ token: t }, "s1")).toBeNull();
  });
  it("no se parece a un JWT de sesión (2 partes, no 3)", () => {
    expect(firmarAutorizacion(a, "s1").split(".")).toHaveLength(2);
  });
  it("cubre el producto a ese precio o más, no a menos", () => {
    expect(cubre(a, "p1", 90)).toBe(true);
    expect(cubre(a, "p1", 95)).toBe(true);
    expect(cubre(a, "p1", 80)).toBe(false);
    expect(cubre(a, "p2", 90)).toBe(false);
  });
});

describe("motivo, alerta y freno", () => {
  it("motivo con al menos 5 letras útiles", () => {
    expect(limpiarMotivo("   ")).toBeNull();
    expect(limpiarMotivo("ok!!")).toBeNull();
    expect(limpiarMotivo("  Precio   pactado ")).toBe("Precio pactado");
    expect(limpiarMotivo("x".repeat(400))!.length).toBe(300);
  });
  it("alerta según estado y autorización", () => {
    expect(alertaDe("bajo-costo", true)).toBe("bajo-costo-autorizado");
    expect(alertaDe("bajo-costo", false)).toBe("bajo-costo-sin-autorizar");
    expect(alertaDe("sin-costo", false)).toBe("sin-costo");
    expect(alertaDe("costo-dudoso", false)).toBe("costo-dudoso");
    expect(alertaDe("ok", false)).toBeNull();
  });
  it("5 fallos en 10 min bloquean; pasan solos", () => {
    const f = new FrenoIntentos();
    for (let i = 0; i < 5; i++) f.fallo("c", 1000);
    expect(f.bloqueado("c", 2000)).toBe(true);
    expect(f.bloqueado("c", 1000 + 10 * 60 * 1000 + 1)).toBe(false);
  });
});
