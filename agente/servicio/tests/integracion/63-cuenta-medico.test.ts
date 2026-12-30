/**
 * Prueba 63 — cuenta personal del médico general (30-dic-2026). Datos sintéticos.
 * Lo de Lymbika sale del sistema y de la caja; contar no crea ventas, no se duplica y se deshace;
 * lo ajeno solo lo ve el médico: ni dirección ni el equipo.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any, g: any, jwt: string, rc: string;
const R = "/cuenta-medico";
const AJENO = "ajeno:prueba63aa";
const contar = (d: any, quien = jwt) => api(quien, "POST", `${R}/movimientos`, { data: d });
const ver = async (q = "") => (await api(jwt, "GET", R + q)).json.data;
const de = (d: any, clave: string) => d.renglones.find((r: any) => r.lugar === clave);

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  g = s.fase2.medicoGeneral;
  jwt = g.jwt;
  rc = `lymbika:${g.farmacia}`;
});

describe("prueba 63: cuenta del médico general", () => {
  it("su lugar de Lymbika sale solo, con precio de dirección, y le toca ahora", async () => {
    const d = await ver();
    const l = d.lugares.find((x: any) => x.clave === rc);
    expect(l).toMatchObject({ tipo: "lymbika", nombre: "R+C Farma Sintética", precio: 70, comision: null, gana: null });
    expect(l.procedimientos).toEqual(expect.arrayContaining([{ nombre: "Inyección", precio: 50 }, { nombre: "Certificado", precio: null }]));
    expect(d.tocaAhora).toBe(rc);
    expect(d.lugares.at(-1)).toMatchObject({ clave: "privada", tipo: "privada" });
  });

  it("la caja: 3 consultas y 1 inyección, sin la cancelada; sin acuerdo no hay neta", async () => {
    const r = de(await ver(), rc);
    expect(r).toMatchObject({ consultas: 0, efectivo: 190, tarjeta: 70, neta: null, caja: { consultas: 3, procedimientos: 1 } });
  });

  it("la consulta iniciada en R+C queda en su farmacia con su cobro; en blanco no cuenta", async () => {
    const c = (await api(jwt, "POST", "/consultas", { data: { lugar: g.farmacia, pantalla: "pantalla-uno" } })).json.data;
    expect(c).toMatchObject({ farmacia: { documentId: g.farmacia }, cobroConsulta: { documentId: g.tarifa }, pedidoEstado: "sin_pedido" });
    expect(de(await ver(), rc).consultas).toBe(0);
    // Doble toque: la misma hoja en blanco, no otra.
    expect((await api(jwt, "POST", "/consultas", { data: { lugar: g.farmacia, pantalla: "pantalla-uno" } })).json.data.documentId).toBe(c.documentId);
    // Otro aparato abierto a la vez recibe otra hoja: no se mezclan pacientes.
    expect((await api(jwt, "POST", "/consultas", { data: { lugar: g.farmacia, pantalla: "pantalla-dos" } })).json.data.documentId).not.toBe(c.documentId);
    await api(jwt, "PUT", `/consultas/${c.documentId}`, { data: { estado: "cerrada", pacienteNombre: "Paciente Sintético Uno" } });
    expect(de(await ver(), rc).consultas).toBe(1);
    expect((await api(jwt, "POST", "/consultas", { data: { lugar: g.farmacia, pantalla: "pantalla-uno" } })).json.data.documentId).not.toBe(c.documentId);
    // La hoja en blanco que espera al siguiente paciente no infla su resumen.
    expect((await api(jwt, "GET", "/consultas/doctor/resumen")).json.data.actual.consultas).toBe(1);
    // Una farmacia que no es suya no se liga.
    const x = (await api(jwt, "POST", "/consultas", { data: { lugar: s.fase2.pos.farmaciaId, pacienteNombre: "Paciente Sintético Sin Lugar" } })).json.data;
    expect(x.farmacia ?? null).toBeNull();
  });

  it("procedimiento en R+C: cuenta, no cambia el dinero ni crea ventas", async () => {
    const antes = de(await ver(), rc);
    expect((await contar({ opKey: "p63-inyeccion-1", tipo: "procedimiento", lugar: rc, nombre: "Inyección" })).status).toBe(200);
    const r = de(await ver(), rc);
    expect(r).toMatchObject({ procedimientos: antes.procedimientos + 1, efectivo: antes.efectivo, tarjeta: antes.tarjeta, caja: antes.caja });
    expect((await contar({ opKey: "p63-consulta-rc", tipo: "consulta", lugar: rc })).status).toBe(400);
    expect((await api(jwt, "PUT", `${R}/lugares/${rc}`, { data: { precio: 500 } })).status).toBe(400);
  });

  it("lugar ajeno: doble toque cuenta uno, deshacer lo quita y repetir deshacer no falla", async () => {
    const l = await api(jwt, "PUT", `${R}/lugares/${AJENO}`, { data: { nombre: "Farmacia ajena sintética", precio: 100, comisionTipo: "porcentaje", comisionValor: 30, horario: [], procedimientos: [{ nombre: "Certificado", precio: 80 }] } });
    expect(l.json.data.lugares.find((x: any) => x.clave === AJENO)).toMatchObject({ precio: 100, comision: 30, gana: 70 });
    const m = { opKey: "p63-ajena-1", tipo: "consulta", lugar: AJENO, metodo: "tarjeta", consulta: "x".repeat(24), pacienteNombre: "No debe guardarse" };
    const rs = await Promise.all([contar(m), contar(m), contar(m)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(JSON.stringify(rs[0].json)).not.toMatch(/No debe|xxxx/);
    await contar({ opKey: "p63-ajena-2", tipo: "procedimiento", lugar: AJENO, nombre: "certificado" });
    expect(de(await ver(), AJENO)).toMatchObject({ consultas: 1, procedimientos: 1, tarjeta: 100, efectivo: 80, neta: 126, caja: null });
    for (const _ of [1, 2]) expect((await api(jwt, "POST", `${R}/movimientos/anular`, { data: { opKey: "p63-ajena-1" } })).status).toBe(200);
    expect(de(await ver(), AJENO)).toMatchObject({ consultas: 0, tarjeta: 0, neta: 56 });
  });

  it("con su acuerdo capturado por dirección, la neta de R+C sale de la caja menos la cuota", async () => {
    const dir = s.fase2.equipo.direccion.jwt;
    const antes = (await api(dir, "GET", "/operacion/configuracion/acuerdos")).json.data.acuerdos;
    try {
      const r = await api(dir, "PUT", "/operacion/configuracion/acuerdos", { data: { ...antes, medicos: [...antes.medicos, { doctor: g.doctor, nombre: "Dr. General Sintético", cuotaConsulta: 20, cuotaProcedimiento: 10 }] } });
      expect(r.status).toBe(200);
      const d = await ver();
      expect(d.lugares.find((x: any) => x.clave === rc)).toMatchObject({ precio: 70, comision: 20, gana: 50 });
      // 3 consultas de $70 menos $20 y una inyección de $50 menos $10.
      expect(de(d, rc)).toMatchObject({ neta: 190 });
    } finally {
      await api(dir, "PUT", "/operacion/configuracion/acuerdos", { data: antes });
    }
  });

  it("consulta privada con precio libre", async () => {
    await contar({ opKey: "p63-privada-1", tipo: "consulta", lugar: "privada", precio: 650 });
    expect(de(await ver(), "privada")).toMatchObject({ consultas: 1, efectivo: 650, neta: 650 });
  });

  it("nadie más la ve: ni dirección, ni el equipo, ni otro médico, ni por la ruta genérica", async () => {
    for (const q of [s.fase2.equipo.direccion.jwt, s.fase2.equipo.direccionmedica.jwt, s.fase2.equipo.cotizaciones.jwt]) {
      const r = await api(q, "GET", R);
      expect(r.status).toBe(403);
    }
    const otro = await api(s.usuarios.esp1.jwt, "GET", R);
    expect(JSON.stringify(otro.json)).not.toMatch(/ajena sintética|p63/);
    expect((await api(s.usuarios.esp1.jwt, "POST", `${R}/movimientos/anular`, { data: { opKey: `${g.id}:p63-privada-1` } })).status).toBe(404);
    for (const ruta of ["/lugares-medico", "/movimientos-medico"]) expect((await api(s.fase2.equipo.direccion.jwt, "GET", ruta)).status).toBe(404);
  });
});
