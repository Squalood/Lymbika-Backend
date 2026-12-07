/**
 * Prueba 27 — Aprendizajes (memoria con aprobación), lado Strapi:
 *
 * - una propuesta nace «propuesta» y, sin aprobación, no le llega a nadie;
 * - solo dirección (direccion / direccion_medica) la aprueba, edita o retira,
 *   y cada cambio queda en la bitácora de Configuración;
 * - aprobada, le llega a quien le toca según su alcance (equipo, persona, área);
 * - nunca se guardan datos de pacientes (nombre, teléfono, folio, clínico);
 * - idempotente por opKey.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;
// Marca en letras: un número largo parecería teléfono y la validación lo rechazaría.
const marca = Date.now().toString(36).replace(/\d/g, (d) => "abcdefghij"[Number(d)]);
const activos = async (u: string) => ((await api(jwt(u), "GET", "/aprendizajes/activos")).json.data as Array<{ texto: string }>).map((a) => a.texto);
const proponer = (u: string, data: Record<string, unknown>) => api(jwt(u), "POST", "/aprendizajes", { data: { origen: "correccion", tema: "citas", opKey: `p27:${marca}:${Math.random()}`, ...data } });

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  f = s.fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 27: aprendizajes", () => {
  const regla = `Confirma las citas de especialidad un día antes por la mañana (prueba ${marca}).`;
  let id = "";

  it("una corrección queda como aprendizaje propuesto y, sin aprobación, no cambia nada", async () => {
    const opKey = `p27:${marca}:equipo`;
    const r = await proponer("agenda", { texto: regla, alcance: "equipo", opKey });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.data).toMatchObject({ estado: "propuesta", origen: "correccion", alcance: "equipo", propuestoPor: expect.any(String), creado: true });
    id = r.json.data.documentId;
    // Mismo opKey: no se duplica.
    expect((await proponer("agenda", { texto: regla, alcance: "equipo", opKey })).json.data).toMatchObject({ documentId: id, creado: false });
    expect(await activos("agenda")).not.toContain(regla);
    expect(await activos("seguimiento")).not.toContain(regla);
  });

  it("solo dirección aprueba; aprobado, le llega a todo el equipo y queda en la bitácora", async () => {
    expect((await api(jwt("agenda"), "PUT", `/aprendizajes/${id}`, { data: { estado: "aprobada" } })).status).toBe(403);
    expect((await api(jwt("control"), "GET", "/aprendizajes")).status).toBe(403);
    const lista = await api(jwt("direccionmedica"), "GET", "/aprendizajes?estado=propuesta");
    expect(lista.status).toBe(200);
    expect(lista.json.data.some((a: any) => a.documentId === id)).toBe(true);
    const ok = await api(jwt("direccionmedica"), "PUT", `/aprendizajes/${id}`, { data: { estado: "aprobada" } });
    expect(ok.status).toBe(200);
    expect(ok.json.data).toMatchObject({ estado: "aprobada", aprobadoPor: expect.any(String) });
    expect(await activos("agenda")).toContain(regla);
    expect(await activos("seguimiento")).toContain(regla);
    const conf = (await api(jwt("direccion"), "GET", "/operacion/configuracion")).json.data;
    expect(conf.bitacora.some((b: any) => /aprendizajes: .* aprobó/.test(b.texto))).toBe(true);
  });

  it("alcance por persona y por área", async () => {
    const dePersona = `Vera prefiere los pendientes de agenda agrupados por hospital (prueba ${marca}).`;
    const deArea = `En cotizaciones, menciona siempre la vigencia del precio (prueba ${marca}).`;
    const p = await proponer("agenda", { texto: dePersona, alcance: "persona" });
    const a = await proponer("cotizaciones", { texto: deArea, alcance: "area", area: "cotizaciones", tema: "cotizaciones" });
    for (const r of [p, a]) expect((await api(jwt("direccion"), "PUT", `/aprendizajes/${r.json.data.documentId}`, { data: { estado: "aprobada" } })).status).toBe(200);
    expect(await activos("agenda")).toContain(dePersona);
    expect(await activos("seguimiento")).not.toContain(dePersona);
    expect(await activos("cotizaciones")).toContain(deArea);
    expect(await activos("agenda")).not.toContain(deArea);
  });

  it("editar y retirar: retirado deja de aplicarse", async () => {
    const nuevo = `${regla.replace("por la mañana", "antes de las 11")}`;
    expect((await api(jwt("direccion"), "PUT", `/aprendizajes/${id}`, { data: { texto: nuevo } })).status).toBe(200);
    expect(await activos("agenda")).toContain(nuevo);
    expect((await api(jwt("direccion"), "PUT", `/aprendizajes/${id}`, { data: { estado: "retirada" } })).status).toBe(200);
    expect(await activos("agenda")).not.toContain(nuevo);
  });

  it("nunca guarda datos de pacientes (al proponer ni al editar)", async () => {
    for (const texto of [
      "Con Paciente Sintético confirma siempre por llamada.",
      "Llama al 656 000 0000 antes de las 10 de la mañana.",
      "En LYM-TEST-F08 no ofrezcas descuento a nadie.",
      "Si el paciente tiene fiebre, no lo agendes hasta mañana.",
    ]) {
      const r = await proponer("agenda", { texto, alcance: "equipo" });
      expect(r.status, texto).toBe(400);
    }
    const otro = await proponer("agenda", { texto: `Agrupa los recordatorios por hospital (prueba ${marca}).`, alcance: "equipo" });
    expect((await api(jwt("direccion"), "PUT", `/aprendizajes/${otro.json.data.documentId}`, { data: { texto: "Llama al 656 000 0000 siempre primero." } })).status).toBe(400);
  });
});
