/**
 * Prueba 23 — Parte 1 (dic-2026) contra Strapi local con la semilla de fase 2
 * (Rita = supervisión, nivel control, áreas control + regulatorio; todo sintético):
 * - supervisión no recibe tareas operativas, ni al crearlas ni por traspaso;
 * - requisitos del proyecto Regulatorio Farma RC: solo supervisión o
 *   dirección, con fecha; se cierran con evidencia; el proyecto se cierra
 *   cuando no queda nada abierto y deja de salir en el panel;
 * - vencidos: días de atraso, aviso a la persona una sola vez, fecha de
 *   compromiso solo de la persona responsable.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;
const doc = (u: string) => f.equipo[u].documentId as string;
const marca = Date.now().toString(36);
const op = (x: string) => `prueba23:${marca}:${x}`;
const PROYECTO = "regulatorio-farma-rc";

function hace(dias: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - dias);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez" }).format(d);
}

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 23: Rosa, proyecto regulatorio y vencidos", () => {
  it("supervisión no recibe tareas operativas (alta ni traspaso), sí de control", async () => {
    const operativa = await api(jwt("seguimiento"), "POST", "/tareas", { data: { titulo: `Brochure ${marca}`, tipoTrabajo: "administracion_apoyo", responsable: doc("control"), opKey: op("a") } });
    expect(operativa.status).toBe(400);
    expect(operativa.json.error.message).toMatch(/Supervisión no recibe/);

    const mia = await api(jwt("seguimiento"), "POST", "/tareas", { data: { titulo: `Brochure propio ${marca}`, tipoTrabajo: "administracion_apoyo", responsable: "yo", opKey: op("b") } });
    expect(mia.status).toBe(201);
    const traspaso = await api(jwt("seguimiento"), "PUT", `/tareas/${mia.json.data.documentId}`, { data: { responsable: doc("control") } });
    expect(traspaso.status).toBe(400);

    const control = await api(jwt("seguimiento"), "POST", "/tareas", { data: { titulo: `Revisar bloqueo ${marca}`, tipoTrabajo: "control", responsable: doc("control"), opKey: op("c") } });
    expect(control.status).toBe(201);
    expect(control.json.data.responsable.documentId).toBe(doc("control"));
  });

  let requisito = "";
  it("requisitos del proyecto: solo supervisión o dirección, con fecha, a nombre de supervisión", async () => {
    const operativo = await api(jwt("seguimiento"), "POST", "/tareas", { data: { titulo: `Requisito ${marca}`, proyecto: PROYECTO, vencimiento: hace(-5), opKey: op("d") } });
    expect(operativo.status).toBe(403);
    const sinFecha = await api(jwt("control"), "POST", "/tareas", { data: { titulo: `Requisito ${marca}`, proyecto: PROYECTO, opKey: op("e") } });
    expect(sinFecha.status).toBe(400);
    const otroTipo = await api(jwt("control"), "POST", "/tareas", { data: { titulo: `Requisito ${marca}`, proyecto: PROYECTO, vencimiento: hace(-5), tipoTrabajo: "agenda", opKey: op("f") } });
    expect(otroTipo.status).toBe(400);

    const r = await api(jwt("direccion"), "POST", "/tareas", { data: { titulo: `Requisito capturado por dirección ${marca}`, proyecto: PROYECTO, vencimiento: hace(-5), opKey: op("g") } });
    expect(r.status).toBe(201);
    expect(r.json.data).toMatchObject({ proyecto: PROYECTO, tipoTrabajo: "regulatorio", responsable: { documentId: doc("control") } });
    requisito = r.json.data.documentId;
  });

  it("el proyecto va en el panel de supervisión y de dirección, no en el de los demás", async () => {
    const rita = await api(jwt("control"), "GET", "/operacion/hoy");
    const p = rita.json.data.proyectos.find((x: any) => x.clave === PROYECTO);
    expect(p).toMatchObject({ nombre: "Regulatorio Farma RC", estado: "abierto", puedeCapturar: true });
    expect(p.tareas.some((t: any) => t.documentId === requisito)).toBe(true);
    expect((await api(jwt("direccion"), "GET", "/operacion/hoy")).json.data.proyectos.some((x: any) => x.clave === PROYECTO)).toBe(true);
    expect((await api(jwt("seguimiento"), "GET", "/operacion/hoy")).json.data.proyectos).toEqual([]);
  });

  it("no se cierra un requisito sin evidencia ni el proyecto con requisitos abiertos", async () => {
    expect((await api(jwt("control"), "PUT", `/operacion/proyectos/${PROYECTO}`, { data: { estado: "cerrado" } })).status).toBe(409);
    expect((await api(jwt("seguimiento"), "PUT", `/operacion/proyectos/${PROYECTO}`, { data: { estado: "cerrado" } })).status).toBe(403);
    const sinEvidencia = await api(jwt("control"), "PUT", `/tareas/${requisito}`, { data: { estado: "hecha" } });
    expect(sinEvidencia.status).toBe(400);
    expect(sinEvidencia.json.error.message).toMatch(/evidencia/);
    expect((await api(jwt("control"), "PUT", `/tareas/${requisito}`, { data: { vencimiento: null } })).status).toBe(400);
  });

  it("con todo cerrado y con evidencia, el proyecto se cierra y sale del panel; se puede reabrir", async () => {
    // Puede haber requisitos de corridas anteriores en la misma BD: se cierran todos con evidencia.
    const lista = await api(jwt("control"), "GET", "/operacion/proyectos");
    const abiertos = lista.json.data.find((p: any) => p.clave === PROYECTO).tareas.filter((t: any) => !["hecha", "cancelada"].includes(t.estado));
    for (const t of abiertos) {
      expect((await api(jwt("control"), "PUT", `/tareas/${t.documentId}`, { data: { estado: "hecha", evidencia: "Oficio sintético 001" } })).status).toBe(200);
    }
    const cerrar = await api(jwt("control"), "PUT", `/operacion/proyectos/${PROYECTO}`, { data: { estado: "cerrado" } });
    expect(cerrar.status).toBe(200);
    expect(((await api(jwt("control"), "GET", "/operacion/hoy")).json.data.proyectos as any[]).filter((p) => p.clave === PROYECTO)).toEqual([]);
    expect((await api(jwt("control"), "POST", "/tareas", { data: { titulo: `Tarde ${marca}`, proyecto: PROYECTO, vencimiento: hace(-3), opKey: op("h") } })).status).toBe(409);
    expect((await api(jwt("direccion"), "PUT", `/operacion/proyectos/${PROYECTO}`, { data: { estado: "abierto" } })).status).toBe(200);
  });

  let vieja = "";
  it("vencidas: días de atraso y aviso a la persona una sola vez", async () => {
    const a = await api(jwt("seguimiento"), "POST", "/tareas", { data: { titulo: `Vencida de ayer ${marca}`, tipoTrabajo: "administracion_apoyo", responsable: "yo", vencimiento: hace(1), opKey: op("i") } });
    const b = await api(jwt("seguimiento"), "POST", "/tareas", { data: { titulo: `Vencida de 8 días ${marca}`, tipoTrabajo: "administracion_apoyo", responsable: "yo", vencimiento: hace(8), opKey: op("j") } });
    expect(a.json.data).toMatchObject({ diasAtraso: 1, pideCompromiso: false });
    expect(b.json.data).toMatchObject({ diasAtraso: 8, pideCompromiso: true });
    vieja = b.json.data.documentId;

    const r1 = await api(jwt("control"), "POST", "/operacion/rutinas/vencidos", { destinatario: doc("seguimiento") });
    expect(r1.status).toBe(200);
    expect(r1.json.data.resultados[0]).toMatchObject({ entregada: true });
    // Mismo día otra vez, aunque se fuerce con repetir: ya no hay avisos pendientes de esas tareas.
    const r2 = await api(jwt("control"), "POST", "/operacion/rutinas/vencidos", { destinatario: doc("seguimiento"), repetir: true });
    const mias = await api(jwt("seguimiento"), "GET", `/tareas?responsable=yo&vencidas=true`);
    expect(mias.json.data.find((t: any) => t.documentId === vieja)).toBeTruthy();
    const entregadas = r2.json.data.resultados.filter((x: any) => x.entregada);
    // Puede quedar otra vencida de la semilla sin avisar; las dos de esta prueba ya no vuelven.
    if (entregadas.length) {
      const e = await api(jwt("seguimiento"), "GET", "/entregas?tipo=vencidos");
      const ultima = e.json.data[0];
      expect(JSON.stringify(ultima)).not.toMatch(new RegExp(`Vencida de (ayer|8 días) ${marca}`));
    }
  });

  it("fecha de compromiso: solo la persona responsable, de hoy a 30 días", async () => {
    const ajena = await api(jwt("agenda"), "PUT", `/tareas/${vieja}/compromiso`, { data: { fecha: hace(-3) } });
    expect(ajena.status).toBe(403);
    expect((await api(jwt("seguimiento"), "PUT", `/tareas/${vieja}/compromiso`, { data: { fecha: hace(1) } })).status).toBe(400);
    expect((await api(jwt("seguimiento"), "PUT", `/tareas/${vieja}/compromiso`, { data: { fecha: hace(-31) } })).status).toBe(400);
    const ok = await api(jwt("seguimiento"), "PUT", `/tareas/${vieja}/compromiso`, { data: { fecha: hace(-3) } });
    expect(ok.status).toBe(200);
    expect(ok.json.data).toMatchObject({ fechaCompromiso: hace(-3), diasAtraso: 8, pideCompromiso: false });
    // Reprogramar el vencimiento reinicia el ciclo (fecha nueva acordada).
    const re = await api(jwt("seguimiento"), "PUT", `/tareas/${vieja}`, { data: { vencimiento: hace(-2) } });
    expect(re.json.data).toMatchObject({ fechaCompromiso: null, diasAtraso: 0 });
  });
});
