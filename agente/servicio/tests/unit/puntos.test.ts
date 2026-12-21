import { describe, expect, it } from "vitest";
import { leerPuntos, puntosDe, resolverNombres, resumenPunto } from "../../../../src/api/operacion/utils/puntos.ts";

// Datos sintéticos.
const HOY = "2026-12-17"; // jueves
const punto = leerPuntos([{ nombre: "Punto Norte", farmacias: ["f1"], doctores: ["d1"], responsables: [7], origen: ["Norte"] }])[0];

const caso = (id: string, x: Record<string, unknown> = {}) => ({ documentId: id, estado: "in_decision", abierto: true, nextAction: "Llamar", surgeryDate: null, createdAt: "2026-12-15T16:00:00.000Z", ...x }) as any;

const datos = {
  ventas: [
    { fecha: "2026-12-16T18:00:00.000Z", total: 300, farmacia: "f1" },
    { fecha: "2026-12-15T18:00:00.000Z", total: 100.4, farmacia: "f1" },
    { fecha: "2026-12-08T18:00:00.000Z", total: 250, farmacia: "f1" },
    { fecha: "2026-12-16T18:00:00.000Z", total: 999, farmacia: "otra" },
  ],
  cajas: [{ fecha: "2026-12-14T15:00:00.000Z", estado: "Abierta", farmacia: "f1" }],
  consultas: [
    { fecha: "2026-12-16T17:00:00.000Z", farmacia: "f1", doctor: "dX", doctorNombre: "Doctor X", tipo: "Consulta general", conReceta: true, pedidoEstado: "surtido", caso: "c1" },
    { fecha: "2026-12-16T18:00:00.000Z", farmacia: null, doctor: "d1", doctorNombre: "Doctor Uno", tipo: null, conReceta: true, pedidoEstado: "sin_pedido", caso: null },
    { fecha: "2026-12-09T17:00:00.000Z", farmacia: "f1", doctor: "d1", doctorNombre: "Doctor Uno", tipo: "Consulta general", conReceta: false, pedidoEstado: null, caso: null },
    { fecha: "2026-12-16T17:00:00.000Z", farmacia: "otra", doctor: "dZ", doctorNombre: "Otro", tipo: "X", conReceta: true, pedidoEstado: "surtido", caso: "c9" },
  ],
  origenes: [{ documentId: "c2", originDetail: "Consultorio norte, recepción" }],
  casos: [
    caso("c1", { estado: "scheduled", surgeryDate: "2026-12-22" }),
    caso("c2", { nextAction: null, createdAt: "2026-12-05T16:00:00.000Z" }),
    caso("c3", { surgeryDate: "2026-12-14", estado: "closed_won", abierto: false }), // de otro punto
    caso("c9"),
  ],
  estudios: [
    { documentId: "e1", casoDocumentId: "c1", estado: "agendado", createdAt: "2026-12-16T16:00:00.000Z" },
    { documentId: "e2", casoDocumentId: "c9", estado: "solicitado", createdAt: "2026-12-16T16:00:00.000Z" },
  ] as any,
};

describe("puntos físicos", () => {
  it("leerPuntos limpia lo guardado y descarta lo inválido o repetido", () => {
    const p = leerPuntos([{ nombre: "  Wiebe Healthcare " }, { nombre: "Wiebe Healthcare" }, { nombre: "" }, null, { nombre: "Consultorio 631", responsables: ["3", -1, "x"] }]);
    expect(p.map((x) => x.clave)).toEqual(["wiebe-healthcare", "consultorio-631"]);
    expect(p[1].responsables).toEqual([3]);
    expect(puntosDe(p, 3).map((x) => x.clave)).toEqual(["consultorio-631"]);
  });

  it("resumen: dinero, consultas por tipo, consumo de farmacia, casos y estudios del punto contra la semana anterior", () => {
    const r = resumenPunto(punto, datos, HOY);
    expect(r.dinero).toEqual({ semana: 400, anterior: 250, ventas: { semana: 2, anterior: 1 }, ticketPromedio: 200, esConsumo: false });
    expect(r.consultas).toMatchObject({ semana: 2, anterior: 1, porTipo: { "Consulta general": 1, "Sin tipo de consulta": 1 } });
    expect(r.consumoFarmacia).toEqual({ consultasConReceta: 2, surtidasEnFarmacia: 1, porcentajeSurtido: 50 });
    expect(r.casos).toMatchObject({ abiertos: 2, enValoracionODecision: 1, sinSiguienteAccion: 1, cirugiasProgramadas: 1, nuevos: { semana: 1, anterior: 1 } });
    expect(r.estudios).toMatchObject({ pedidos: { semana: 1, anterior: 0 }, pendientes: 1 });
    expect(r.administrativo).toMatchObject({ cajasSinCorte: 1, consultasSinCobro: 1 });
    expect(r.administrativo.diasSinVenta).toEqual(["2026-12-11", "2026-12-12", "2026-12-14"]);
  });

  it("punto con farmacia de solo proveeduría: su dinero es consumo", () => {
    expect(resumenPunto(punto, { ...datos, proveeduria: ["f1"] }, HOY).dinero?.esConsumo).toBe(true);
  });

  it("resurtido: cada envío del POS es un pedido; piezas sumadas, semana contra la anterior", () => {
    const envios = [
      { fecha: "2026-12-16T18:00:00.000Z", farmacia: "f1", pedido: "b1", piezas: 10 },
      { fecha: "2026-12-16T18:00:00.000Z", farmacia: "f1", pedido: "b1", piezas: 5 },
      { fecha: "2026-12-14T18:00:00.000Z", farmacia: "f1", pedido: "b2", piezas: 3 },
      { fecha: "2026-12-07T18:00:00.000Z", farmacia: "f1", pedido: "b0", piezas: 20 },
      { fecha: "2026-12-16T18:00:00.000Z", farmacia: "otra", pedido: "b9", piezas: 99 },
    ];
    expect(resumenPunto(punto, { ...datos, envios }, HOY).resurtido).toMatchObject({ pedidos: { semana: 2, anterior: 1 }, piezas: { semana: 18, anterior: 20 } });
  });

  it("resurtido dictado: un punto sin POS cuenta los pedidos que se le dicen al asistente por su nombre", () => {
    const [sinPos] = leerPuntos([{ nombre: "Wiebe Healthcare" }]);
    const dictados = [
      { fecha: "2026-12-16T18:00:00.000Z", punto: "Wiebe", piezas: 40, monto: 9800 },
      { fecha: "2026-12-08T18:00:00.000Z", punto: "farmacia de wiebe", piezas: 30, monto: 7000 },
      { fecha: "2026-12-16T18:00:00.000Z", punto: "Farmacia Lymbika", piezas: 5, monto: 100 },
    ];
    const r = resumenPunto(sinPos, { ...datos, dictados }, HOY);
    expect(r.resurtido).toEqual({ pedidos: { semana: 1, anterior: 1 }, piezas: { semana: 40, anterior: 30 }, montoDictado: { semana: 9800, anterior: 7000 }, ultimoPedido: "2026-12-16T18:00:00.000Z" });
    expect(resumenPunto(sinPos, datos, HOY).resurtido).toBeNull();
  });

  it("un punto sin farmacia no muestra dinero", () => {
    const [p] = leerPuntos([{ nombre: "Consultorio", doctores: ["d1"] }]);
    expect(resumenPunto(p, datos, HOY).dinero).toBeNull();
  });

  it("resolverNombres: exacto o único; ambiguo o inexistente no se adivina", () => {
    const regs = [{ n: "Farmacia Wiebe" }, { n: "Farmacia Lymbika" }, { n: "Farmacia Lymbika Centro" }];
    expect(resolverNombres(["wiebe"], regs, (r) => r.n).ok).toEqual([{ n: "Farmacia Wiebe" }]);
    expect(resolverNombres(["Farmacia Lymbika"], regs, (r) => r.n).ok).toEqual([{ n: "Farmacia Lymbika" }]);
    expect(resolverNombres(["farmacia"], regs, (r) => r.n).noEncontrados).toEqual(["farmacia (3 coinciden)"]);
    expect(resolverNombres(["Star"], regs, (r) => r.n).noEncontrados).toEqual(["Star (no existe)"]);
  });
});
