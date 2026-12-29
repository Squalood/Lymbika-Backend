/**
 * Prueba 55 — «Mis tratamientos» (28-dic-2026): el médico guarda una receta completa, la carga en una
 * consulta y no sale al POS sin revisarla y confirmarla. Otro médico no ve los suyos.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: ReturnType<typeof semilla>;
const RUTA = "/consultas/doctor/tratamientos";
const lineas = [
  { nombre: "Amoxicilina", presentacion: "500 mg cápsulas", dosis: "1 cápsula", via: "oral", frecuencia: "cada 8 horas", duracion: "7 días", cantidad: 2 },
  { nombre: "Paracetamol", presentacion: "500 mg tabletas", frecuencia: "cada 8 horas", duracion: "3 días", cantidad: 1, indicaciones: "Si hay fiebre" },
];

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 55: Mis tratamientos", () => {
  let tid = "";
  it("guarda, lista y reemplaza por nombre; otro médico no los ve", async () => {
    const g = await api(s.usuarios.esp1.jwt, "POST", RUTA, { data: { nombre: "Faringitis adulto (prueba)", diagnostico: "Faringitis", lineas } });
    expect(g.status).toBe(200);
    tid = g.json.data.id;
    expect(tid).toMatch(/^t[a-z0-9]+$/);
    const l = await api(s.usuarios.esp1.jwt, "GET", RUTA);
    expect(l.json.puedeGuardar).toBe(true);
    const t = l.json.data.find((x: any) => x.id === tid);
    expect(t.lineas).toHaveLength(2);
    expect(t.lineas[0]).toMatchObject({ nombre: "Amoxicilina", frecuencia: "cada 8 horas", duracion: "7 días", cantidad: 2 });
    const otra = await api(s.usuarios.esp1.jwt, "POST", RUTA, { data: { nombre: "faringitis adulto (PRUEBA)", lineas: [lineas[0]] } });
    expect(otra.json.data.id).toBe(tid);
    expect((await api(s.usuarios.esp2.jwt, "GET", RUTA)).json.data.some((x: any) => x.id === tid)).toBe(false);
    expect((await api(s.usuarios.coord1.jwt, "GET", RUTA)).status).toBe(403);
    expect((await api(s.usuarios.esp1.jwt, "POST", RUTA, { data: { nombre: "", lineas } })).status).toBe(400);
    // Vuelve a dejarlo completo para lo que sigue.
    await api(s.usuarios.esp1.jwt, "POST", RUTA, { data: { nombre: "Faringitis adulto (prueba)", diagnostico: "Faringitis", lineas } });
  });

  it("cargado en la consulta no sale al POS sin confirmar; al confirmar se quita la marca", async () => {
    const c = await api(s.usuarios.esp1.jwt, "POST", "/consultas", { data: { pacienteNombre: "Paciente Sintético Tratamiento", motivo: "Dolor de garganta" } });
    const id = c.json.data.documentId;
    const t = (await api(s.usuarios.esp1.jwt, "GET", RUTA)).json.data.find((x: any) => x.id === tid);
    // La pantalla carga las líneas con la marca del tratamiento.
    const u = await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { receta: t.lineas.map((l: any) => ({ ...l, tratamiento: tid })) } });
    expect(u.json.data.receta.every((l: any) => l.tratamiento === tid)).toBe(true);
    const farmacia = (await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/membrete")).json.data.farmacias?.[0]?.documentId;
    expect(farmacia).toBeTruthy();
    const sin = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia } });
    expect(sin.status).toBe(409);
    expect(sin.json.receta).toHaveLength(2);
    expect((await api(s.usuarios.esp1.jwt, "GET", `/consultas/${id}`)).json.data.pedidoEstado).toBe("sin_pedido");
    const ok = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia, confirmarReceta: true } });
    expect(ok.status).toBe(200);
    expect(ok.json.data.pedidoEstado).toBe("pendiente");
    expect(ok.json.data.receta.some((l: any) => l.tratamiento)).toBe(false);
    expect(ok.json.data.receta.map((l: any) => l.nombre)).toEqual(["Amoxicilina", "Paracetamol"]);
  });

  it("borra solo los suyos", async () => {
    expect((await api(s.usuarios.esp2.jwt, "DELETE", `${RUTA}/${tid}`)).status).toBe(404);
    expect((await api(s.usuarios.esp1.jwt, "DELETE", `${RUTA}/${tid}`)).status).toBe(200);
    expect((await api(s.usuarios.esp1.jwt, "GET", RUTA)).json.data.some((x: any) => x.id === tid)).toBe(false);
  });
});
