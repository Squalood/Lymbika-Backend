/** Revisión de farmacias, área farmacia y decisiones vencidas. */
import { describe, expect, it } from "vitest";
import { revisarFarmacia, type DatosFarmacia } from "../../../../src/api/operacion/utils/farmacias.ts";
import { elegirResponsable, type Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import { pideCompromiso, pideDecision } from "../../../../src/api/operacion/utils/vencidos.ts";

const HOY = "2026-12-17"; // jueves
const base = (extra: Partial<DatosFarmacia> = {}): DatosFarmacia => ({
  documentId: "f1", nombre: "R+C Delicias", ventas: [], cajas: [], facturas: [], bajoMinimo: 0, conExistencia: 120, lotesSinCaducidad: 0, ...extra,
});
const venta = (dia: string, total = 100) => ({ fecha: `${dia}T18:00:00.000Z`, total });

describe("revisión de farmacias", () => {
  it("con ventas, cortes y facturas al día: solo líneas, sin acciones", () => {
    const r = revisarFarmacia(base({ ventas: [venta("2026-12-14"), venta("2026-12-15"), venta("2026-12-16", 250)], cajas: [{ documentId: "c1", fecha: "2026-12-16T15:00:00.000Z", estado: "Cerrada", diffMXN: 10 }] }), HOY);
    expect(r.lineas[0]).toBe("Ventas 7 días: 3 por $450");
    expect(r.lineas[1]).toBe("Cajas: todas con corte");
    expect(r.acciones).toEqual([]);
  });

  it("3 días hábiles sin ventas, caja sin corte, descuadre, factura vencida, lotes sin caducidad", () => {
    const r = revisarFarmacia(
      base({
        cajas: [
          { documentId: "c1", fecha: "2026-12-15T15:00:00.000Z", estado: "Abierta", diffMXN: null },
          { documentId: "c2", fecha: "2026-12-12T15:00:00.000Z", estado: "Cerrada", diffMXN: -120 },
        ],
        facturas: [{ estado: "emitida", estadoPago: "pendiente", total: 5000, montoPagado: 1000, fecha: "2026-11-20T12:00:00.000Z", vence: "2026-12-10", cliente: "Municipio de Delicias" }],
        lotesSinCaducidad: 4,
        bajoMinimo: 6,
      }),
      HOY,
    );
    const claves = r.acciones.map((a) => a.clave);
    expect(claves).toEqual(["sinventas", "caja:c1", "descuadre", "facturas", "lotes", "minimo"]);
    expect(r.acciones.find((a) => a.clave === "facturas")!.titulo).toBe("R+C Delicias: cobrar 1 factura vencida ($4,000)");
    expect(r.acciones.find((a) => a.clave === "facturas")!.tipo).toBe("facturacion");
    expect(r.acciones.find((a) => a.clave === "facturas")!.motivo).toMatch(/Municipio de Delicias: \$4,000, venció 2026-12-10/);
    expect(r.lineas[2]).toMatch(/por cobrar \$4,000 \(1 vencidas por \$4,000\)/);
  });
});

describe("área farmacia", () => {
  const m = (id: number, areas: string[]) => ({ id, documentId: `m${id}`, nombre: `P${id}`, email: null, horasJornada: 8, inicio: "00:00", fin: "23:59", bloque: false, areas, nivel: "operativo", veConfidencial: false, whatsapp: null }) as unknown as Miembro;
  it("va a quien tiene el área farmacia; si nadie la tiene, a agenda", () => {
    expect(elegirResponsable([m(1, ["agenda"]), m(2, ["farmacia"])], [], "farmacia", 20, { hoy: HOY }).responsable?.id).toBe(2);
    expect(elegirResponsable([m(1, ["agenda"])], [], "farmacia", 20, { hoy: HOY }).responsable?.id).toBe(1);
  });
});

describe("decisiones vencidas", () => {
  it("una decisión no pide fecha de compromiso: pide decidir", () => {
    const t = { estado: "pendiente", vencimiento: "2026-12-08", fechaCompromiso: null };
    expect(pideCompromiso({ ...t, tipo: "decision_direccion" }, HOY)).toBe(false);
    expect(pideDecision({ ...t, tipo: "decision_direccion" }, HOY)).toBe(true);
    expect(pideCompromiso({ ...t, tipo: "datos" }, HOY)).toBe(true);
    expect(pideDecision({ ...t, tipo: "datos" }, HOY)).toBe(false);
  });
});

// ── Ventas con pérdida y catálogo bajo el costo (27-dic-2026) ───────────────
import { accionCatalogo, catalogoBajoCosto, ventasConPerdida, type Renglon } from "../../../../src/api/operacion/utils/farmacias.ts";

const renglon = (extra: Partial<Renglon> = {}): Renglon => ({
  fecha: "2026-12-15T18:00:00.000Z", producto: "Producto A", cantidad: 1, totalLine: 116, tax: "iva16", unitCost: 80,
  precioManual: false, precioLista: null, esMembresia: false, operador: "Caja 1", ...extra,
});

describe("ventas con pérdida", () => {
  it("compara subtotal sin IVA contra el costo y da la causa", () => {
    const r = ventasConPerdida(
      [
        renglon(), // 100 sin IVA vs 80: gana
        renglon({ producto: "Sibofix", totalLine: 115, tax: "iva0", unitCost: 150 }), // lista bajo costo: pierde 35
        renglon({ producto: "Veridex", totalLine: 108, tax: "iva8", unitCost: 130, precioManual: true, precioLista: 180 }), // manual: pierde 30
        renglon({ producto: "Insulina", cantidad: 2, totalLine: 400, tax: "iva0", unitCost: 210, esMembresia: true }), // membresía: pierde 20
        renglon({ producto: "Redondeo", totalLine: 100, tax: "iva0", unitCost: 100.3 }), // < 50 centavos: no
        renglon({ producto: "Sin costo", totalLine: 10, unitCost: null }),
        renglon({ producto: "Fuera de rango", fecha: "2026-12-01T18:00:00.000Z", totalLine: 1, unitCost: 100 }),
      ],
      "2026-12-10",
      "2026-12-17",
    );
    expect(r.map((x) => [x.producto, x.causa, Math.round(x.perdida)])).toEqual([
      ["Sibofix", "lista", 35],
      ["Veridex", "manual", 30],
      ["Insulina", "membresia", 20],
    ]);
  });

  it("la revisión de la farmacia vuelve la pérdida una tarea con causa y detalle", () => {
    const r = revisarFarmacia(base({ ventas: [venta("2026-12-14"), venta("2026-12-15"), venta("2026-12-16")], renglones: [renglon({ producto: "Sibofix", totalLine: 115, tax: "iva0", unitCost: 150 })] }), HOY);
    const a = r.acciones.find((x) => x.clave === "perdida")!;
    expect(a.titulo).toBe("R+C Delicias: 1 venta por debajo del costo ($35)");
    expect(a.tipo).toBe("farmacia");
    expect(a.motivo).toMatch(/precio de lista menor al costo: 1/);
    expect(a.motivo).toMatch(/Sibofix ×1: cobrado \$115\.00 sin IVA, costo \$150\.00/);
    expect(r.lineas.some((l) => l.startsWith("Ventas con pérdida 7 días: 1 renglones"))).toBe(true);
  });

  it("sin pérdidas no agrega línea ni tarea", () => {
    const r = revisarFarmacia(base({ renglones: [renglon()] }), HOY);
    expect(r.acciones.find((x) => x.clave === "perdida")).toBeUndefined();
  });
});

describe("catálogo bajo el costo de compra", () => {
  it("usa ultimoCosto, no priceMember, y marca mostrador y miembro", () => {
    const ps = [
      { productName: "Bien", price: 150, priceMember: 120, ultimoCosto: 100 },
      { productName: "Miembro bajo", price: 150, priceMember: 90, ultimoCosto: 100 },
      { productName: "Mostrador bajo", price: 75, priceMember: 121, ultimoCosto: 110 },
      { productName: "Sin compra", price: 75, priceMember: 121, ultimoCosto: null },
    ];
    const b = catalogoBajoCosto(ps);
    expect(b.map((x) => [x.productName, x.mostradorBajo, x.miembroBajo])).toEqual([
      ["Mostrador bajo", true, false],
      ["Miembro bajo", false, true],
    ]);
    const a = accionCatalogo(ps)!;
    expect(a.titulo).toBe("Catálogo: 2 productos con precio menor al costo de compra");
    expect(a.motivo).toMatch(/Mostrador bajo el costo: 1; miembro bajo el costo: 1/);
    expect(accionCatalogo([ps[0], ps[3]])).toBeNull();
  });
});
