import { describe, expect, it } from "vitest";
import { comisionDe, ganaDe, limpiarHorario, limpiarProcedimientos, monto, renglones, tocaAhora, totales, type Lugar } from "../../../../src/api/cuenta-medico/utils/cuenta.ts";

const J = "America/Ciudad_Juarez";
const lugar = (x: Partial<Lugar>): Lugar => ({ clave: "ajeno:aaaaaaaa", tipo: "ajeno", nombre: "Lugar", zona: J, horario: [], precio: null, comision: null, comisionTipo: "porcentaje", comisionValor: null, gana: null, procedimientos: [], farmacia: null, tarifa: null, ...x });
const rc = lugar({ clave: "lymbika:f1", tipo: "lymbika", nombre: "R+C", farmacia: "f1" });

describe("cuenta del médico", () => {
  it("comisión y ganancia; lo que no se sabe es null, no cero", () => {
    expect(comisionDe(200, "porcentaje", 30)).toBe(60);
    expect(comisionDe(50, "fijo", 80)).toBe(50);
    expect(comisionDe(null, "porcentaje", 30)).toBeNull();
    expect(comisionDe(200, "porcentaje", null)).toBeNull();
    expect(ganaDe(200, null)).toBeNull();
    expect(monto(-1)).toBeUndefined();
    expect(monto("")).toBeNull();
  });
  it("te toca ahora: por horario, cruzando medianoche; si dos chocan no elige", () => {
    const noche = lugar({ clave: "ajeno:noche000", horario: [{ dia: "lunes", inicio: "20:00", fin: "02:00" }] });
    const martes1am = new Date("2027-01-05T08:00:00Z"); // 01:00 en Juárez
    expect(tocaAhora([noche], martes1am)).toBe("ajeno:noche000");
    expect(tocaAhora([noche], new Date("2027-01-05T10:00:00Z"))).toBeNull();
    expect(tocaAhora([noche, { ...noche, clave: "ajeno:otro0000" }], martes1am)).toBeNull();
  });
  it("limpia horarios y procedimientos", () => {
    expect(limpiarHorario([{ dia: "lunes", inicio: "09:00:00", fin: "14:00" }, { dia: "x", inicio: "09:00", fin: "10:00" }, { dia: "martes", inicio: "25:00", fin: "10:00" }])).toEqual([{ dia: "lunes", inicio: "09:00", fin: "14:00" }]);
    expect(limpiarProcedimientos([{ nombre: "Inyección", precio: 50 }, { nombre: "inyeccion", precio: 60 }], true)).toEqual([{ nombre: "Inyección", precio: 50 }]);
    expect(limpiarProcedimientos([{ nombre: "Sutura", precio: 300 }], false)).toEqual([{ nombre: "Sutura", precio: null }]);
  });
  it("Lymbika: el dinero sale de la caja y el contador no lo suma otra vez", () => {
    const rs = renglones({
      lugares: [rc],
      movimientos: [{ tipo: "procedimiento", lugar: "lymbika:f1", lugarNombre: "R+C", nombre: "Inyección", precio: 50, comision: 0, metodo: "efectivo", dia: "2027-01-05" }],
      consultas: [{ lugar: "f1", dia: "2027-01-05" }, { lugar: null, dia: "2027-01-05" }],
      cobros: [{ farmacia: "f1", dia: "2027-01-05", tipo: "consulta", cantidad: 1, total: 70, metodo: "tarjeta", cuota: 20 }],
    });
    expect(rs.find((r) => r.lugar === "lymbika:f1")).toMatchObject({ consultas: 1, procedimientos: 1, efectivo: 0, tarjeta: 70, neta: 50, caja: { consultas: 1, procedimientos: 0 } });
    // La que no dice farmacia no se le adjudica a ningún lugar.
    expect(rs.find((r) => r.lugar === "sin-lugar")).toMatchObject({ consultas: 1, caja: null });
  });
  it("ajeno: suma lo suyo; sin precio no inventa ganancia", () => {
    const m = { tipo: "consulta" as const, lugar: "ajeno:aaaaaaaa", lugarNombre: "Lugar", nombre: null, metodo: "efectivo" as const, dia: "2027-01-05" };
    const rs = renglones({ lugares: [], movimientos: [{ ...m, precio: 100, comision: 30 }], consultas: [], cobros: [] });
    expect(rs[0]).toMatchObject({ efectivo: 100, neta: 70, caja: null });
    expect(totales([...rs, ...renglones({ lugares: [], movimientos: [{ ...m, precio: null, comision: null }], consultas: [], cobros: [] })])).toMatchObject({ consultas: 2, efectivo: 100, neta: null, sinPrecio: 1 });
  });
});
