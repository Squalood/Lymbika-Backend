/**
 * Panorama (22-dic-2026, Dr. Parra): días seguidos sin venta, pedido semanal de
 * las farmacias de solo proveeduría, utilidad estimada, «¿de qué fue?» y
 * estudios por laboratorio. Datos sintéticos.
 */
import { describe, expect, it } from "vitest";
import { armarPanorama } from "../../../../src/api/operacion/utils/panorama.ts";
import { deQueFue, utilidadDe, type VentaConLineas } from "../../../../src/api/operacion/utils/metricas-pos.ts";

const HOY = "2026-12-17"; // jueves
const base = (extra: any = {}) =>
  ({
    hoy: HOY,
    farmacias: ["Consultorio", "Punto Semanal"],
    proveeduria: ["Punto Semanal"],
    ventas: [],
    cajas: [],
    consultas: [],
    snapshot: { estudios: [], entregasHoy: [], facturas: null, casos: [], actividades: [], tareas: [] },
    equipo: [],
    sinPerfil: [],
    listas: new Map(),
    detalles: new Map(),
    ...extra,
  }) as any;
const venta = (fecha: string, farmacia: string, total = 100) => ({ fecha, total, operador: null, farmacia });

describe("días sin venta", () => {
  it("si vendió hoy no hay alerta, aunque un día de la semana no vendiera", () => {
    const p = armarPanorama(base({ ventas: [venta("2026-12-17T17:00:00.000Z", "Consultorio"), venta("2026-12-15T17:00:00.000Z", "Consultorio")] }));
    const c = p.ventas.farmacias.find((f) => f.farmacia === "Consultorio")!;
    expect(c.diasSinVenta.length).toBeGreaterThan(0); // días sueltos de la semana
    expect(c.rachaSinVenta).toBe(0);
  });
  it("cuenta solo días seguidos hasta ayer", () => {
    const p = armarPanorama(base({ ventas: [venta("2026-12-14T17:00:00.000Z", "Consultorio")] }));
    expect(p.ventas.farmacias.find((f) => f.farmacia === "Consultorio")!.rachaSinVenta).toBe(2); // 15 y 16
  });
});

describe("farmacia de pedido semanal", () => {
  it("no marca días sin venta; alerta solo si pasan más de 7 días desde el último pedido", () => {
    const reciente = armarPanorama(base({ pedidos: new Map([["Punto Semanal", ["2026-12-12T18:00:00.000Z"]]]) }));
    const f = reciente.ventas.farmacias.find((x) => x.farmacia === "Punto Semanal")!;
    expect(f.rachaSinVenta).toBe(0);
    expect(f.cadencia).toBe("semanal");
    expect(f.diasDesdePedido).toBe(5);
    expect(f.pedidoAtrasado).toBe(false);
    const viejo = armarPanorama(base({ pedidos: new Map([["Punto Semanal", ["2026-12-08T18:00:00.000Z"]]]) }));
    expect(viejo.ventas.farmacias.find((x) => x.farmacia === "Punto Semanal")!.pedidoAtrasado).toBe(true);
  });
});

describe("utilidad", () => {
  const lineas: VentaConLineas[] = [
    // Consulta de un médico: lo de Lymbika es la comisión.
    { fecha: "2026-12-17T17:00:00.000Z", farmacia: "Consultorio", total: 1200, esProveedor: true, managementFee: 240, lineas: [{ nombre: "Consulta Dr. A", tipo: "service", cantidad: 1, precio: 1200, costo: null, totalLinea: 1200 }] },
    // Producto con costo y otro sin costo capturado.
    { fecha: "2026-12-17T18:00:00.000Z", farmacia: "Consultorio", total: 300, esProveedor: false, managementFee: null, lineas: [{ nombre: "Paracetamol", tipo: "product", cantidad: 2, precio: 100, costo: 60, totalLinea: 200 }, { nombre: "Gasas", tipo: "product", cantidad: 1, precio: 100, costo: null, totalLinea: 100 }] },
  ];
  it("comisión en consultas, precio − costo en productos y lo que no tiene costo aparte", () => {
    const u = utilidadDe(lineas);
    expect(u.venta).toBe(1500);
    expect(u.utilidad).toBe(240 + 80);
    expect(u.sinCosto).toBe(100);
    expect(u.margen).toBe(40); // margen de farmacia: 80 / 200 (la consulta es dinero administrado)
    expect(u.administrado).toBe(1200);
  });
  it("«¿de qué fue?» ordena por venta y da la utilidad de la consulta", () => {
    const top = deQueFue(lineas);
    expect(top[0]).toMatchObject({ nombre: "Consulta Dr. A", venta: 1200, utilidad: 240 });
    expect(top.find((x) => x.nombre === "Gasas")!.utilidad).toBeNull();
  });
  it("el panorama la trae por farmacia y en total, sin la de solo proveeduría", () => {
    const p = armarPanorama(base({ lineas: [...lineas, { fecha: "2026-12-17T18:00:00.000Z", farmacia: "Punto Semanal", total: 999, esProveedor: false, managementFee: null, lineas: [] }] }));
    expect(p.ventas.utilidad!.hoy.utilidad).toBe(320);
    expect(p.ventas.farmacias.find((f) => f.farmacia === "Consultorio")!.deQueFue.length).toBe(3);
  });
});

describe("estudios", () => {
  it("por tipo y por laboratorio, con cuántos tienen resultado", () => {
    const p = armarPanorama(
      base({
        estudios: [
          { fecha: "2026-12-16T17:00:00.000Z", tipo: "Biometría hemática", laboratorio: "Lab A", conResultado: true },
          { fecha: "2026-12-16T18:00:00.000Z", tipo: "Biometría hemática", laboratorio: "Lab B", conResultado: false },
          { fecha: "2026-12-01T18:00:00.000Z", tipo: "Viejo", laboratorio: "Lab A", conResultado: false },
        ],
      }),
    );
    expect(p.pacientes.estudios7).toEqual({ total: 2, conResultado: 1, porTipo: { "Biometría hemática": 2 }, porLaboratorio: { "Lab A": 1, "Lab B": 1 } });
  });
});

import { ACUERDOS_INICIALES, cuotaDeLinea, liquidar, normalizarAcuerdos } from "../../../../src/api/operacion/utils/acuerdos.ts";

describe("acuerdos con los médicos del 631", () => {
  const consulta = (doctor: string, fecha = "2026-12-17T17:00:00.000Z"): VentaConLineas => ({
    fecha,
    farmacia: "Consultorio 631",
    total: 1200,
    esProveedor: false,
    managementFee: null,
    lineas: [{ nombre: `Consulta ${doctor}`, tipo: "service", cantidad: 1, precio: 1200, costo: null, totalLinea: 1200, doctorId: null, doctorNombre: doctor, servicioTipo: "consultation" }],
  });
  const cuota = (l: any) => cuotaDeLinea(ACUERDOS_INICIALES, l);

  it("$200 por consulta a cada médico; la consulta es suya (administrada)", () => {
    const u = utilidadDe([consulta("Dr. Uno"), consulta("Dr. Uno")], cuota);
    expect(u).toMatchObject({ venta: 2400, utilidad: 400, administrado: 2400, sinAcuerdo: 0, sinCosto: 0 });
  });

  it("la Dra. Iracheta tiene otro acuerdo: sin capturar, no se inventa", () => {
    const u = utilidadDe([consulta("Dra. Karen Iracheta")], cuota);
    expect(u).toMatchObject({ utilidad: 0, administrado: 1200, sinAcuerdo: 1200 });
  });

  it("liquidación por médico: cobrado, cuota de Lymbika y lo que le toca", () => {
    const l = liquidar(ACUERDOS_INICIALES, [consulta("Dr. Uno"), consulta("Dr. Uno"), consulta("Dra. Karen Iracheta"), { ...consulta("Dr. Fuera"), farmacia: "Otra farmacia" }]);
    expect(l).toEqual([
      { doctor: "Dr. Uno", consultas: 2, procedimientos: 0, cobrado: 2400, cuotaLymbika: 400, aLiquidar: 2000, falta: null },
      { doctor: "Dra. Karen Iracheta", consultas: 1, procedimientos: 0, cobrado: 1200, cuotaLymbika: null, aLiquidar: null, falta: "Falta capturar su cuota por consulta" },
    ]);
  });

  it("un acuerdo capturado para la Dra. Iracheta se respeta y los montos se validan", () => {
    const a = normalizarAcuerdos({ ...ACUERDOS_INICIALES, medicos: [{ nombre: "Iracheta", cuotaConsulta: 100 }] });
    expect(liquidar(a, [consulta("Dra. Karen Iracheta")])[0]).toMatchObject({ cuotaLymbika: 100, aLiquidar: 1100 });
    expect(() => normalizarAcuerdos({ cuotaConsulta: -5 })).toThrow();
  });
});
