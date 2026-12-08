/**
 * Prueba 10 — Operación (encargo LOS) contra Strapi local con la semilla de
 * fase 2 (equipo sintético): disparo manual de rutinas, 13:30 sin excepciones,
 * supervisión ≤10, confidencialidad (seguimiento y control no ven tareas
 * confidenciales), traspaso con aceptación, escalamiento, urgencia y
 * contar_cirugias. Si la BD no tiene la fase 2, se omite.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  f = s.fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 10: operación", () => {
  it("detección crea tareas y es idempotente", async () => {
    const a = await api(jwt("control"), "POST", "/operacion/rutinas/deteccion", {});
    expect(a.status).toBe(200);
    expect(a.json.data.deteccion.creadas).toBeGreaterThan(0);
    const b = await api(jwt("control"), "POST", "/operacion/rutinas/deteccion", {});
    expect(b.json.data.deteccion.creadas).toBe(0);
  });

  it("solo control, datos o dirección disparan rutinas", async () => {
    expect((await api(jwt("seguimiento"), "POST", "/operacion/rutinas/brief", {})).status).toBe(403);
  });

  it("brief: al menos 5 puntos para el equipo operativo y máximo 5 para datos", async () => {
    // A media mañana (hora de Juárez): de noche el brief ya no cuenta lo «de hoy» y la prueba dependía de la hora.
    const ahora = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez" }).format(new Date())}T17:00:00Z`).toISOString();
    const r = await api(jwt("control"), "POST", "/operacion/rutinas/brief", { ahora });
    const por = Object.fromEntries(r.json.data.resultados.map((x: any) => [x.persona.split(" ")[0], x]));
    for (const p of ["Mario", "Olga", "Vera", "Rita"]) expect(por[p].puntos).toBeGreaterThanOrEqual(5);
    expect(por.Ariel.puntos).toBeLessThanOrEqual(5);
  });

  it("13:30: a quien no tiene excepciones no se le manda nada; fuera de bloque tampoco", async () => {
    const r = await api(jwt("control"), "POST", "/operacion/rutinas/excepciones", {});
    const nombres = r.json.data.resultados.map((x: any) => x.persona.split(" ")[0]);
    const vera = r.json.data.resultados.find((x: any) => x.persona.startsWith("Vera"));
    expect(vera.entregada).toBe(false);
    expect(nombres).not.toContain("Rita");
    expect(nombres).not.toContain("Ariel");
  });

  it("supervisión para control: ≤10 puntos con pregunta sugerida y sin detalle confidencial", async () => {
    await api(jwt("control"), "POST", "/operacion/rutinas/pregunta_tarde", {});
    const r = await api(jwt("control"), "POST", "/operacion/rutinas/supervision", {});
    expect(r.json.data.resultados[0].entregada).toBe(true);
    const e = await api(jwt("control"), "GET", "/entregas?tipo=supervision");
    const items = e.json.data[0].contenido.items;
    expect(items.length).toBeLessThanOrEqual(10);
    expect(items.every((i: any) => i.pregunta)).toBe(true);
    const texto = JSON.stringify(e.json.data);
    expect(texto).not.toMatch(/Conciliar|honorarios/i);
    expect(texto).toMatch(/confidencial vencida/);
  });

  it("seguimiento y control no ven ni crean tareas confidenciales; dirección médica sí las ve", async () => {
    for (const u of ["seguimiento", "control"]) {
      const r = await api(jwt(u), "GET", "/tareas?pageSize=100");
      expect(r.json.data.some((t: any) => t.confidencial)).toBe(false);
      expect((await api(jwt(u), "PUT", `/tareas/${f.tareas.conciliacion}`, { data: { estado: "en_curso" } })).status).toBe(404);
    }
    const alta = await api(jwt("seguimiento"), "POST", "/tareas", { data: { titulo: "Conciliar", tipoTrabajo: "conciliacion", opKey: "prueba10:conf:1" } });
    expect(alta.status).toBe(403);
    const dm = await api(jwt("direccionmedica"), "GET", "/tareas?pageSize=100");
    expect(dm.json.data.filter((t: any) => t.confidencial).length).toBeGreaterThanOrEqual(2);
    const asignar = await api(jwt("direccionmedica"), "PUT", `/tareas/${f.tareas.conciliacion}`, { data: { responsable: f.equipo.seguimiento.documentId } });
    expect(asignar.status).toBe(400);
  });

  it("traspaso: queda pendiente de aceptación y solo la nueva persona la acepta", async () => {
    const t = await api(jwt("seguimiento"), "PUT", `/tareas/${f.tareas.llamarG04}`, { data: { responsable: f.equipo.cotizaciones.documentId } });
    expect(t.json.data.aceptacion).toBe("pendiente_aceptacion");
    expect((await api(jwt("seguimiento"), "PUT", `/tareas/${f.tareas.llamarG04}/aceptar`, {})).status).toBe(403);
    const ok = await api(jwt("cotizaciones"), "PUT", `/tareas/${f.tareas.llamarG04}/aceptar`, {});
    expect(ok.json.data.aceptacion).toBe("aceptada");
    expect(ok.json.data.responsableAnterior.documentId).toBe(f.equipo.seguimiento.documentId);
  });

  it("escalamiento: bloqueo a control; clínico (sin coordinación médica configurada) y precio a dirección médica; contrato a dirección", async () => {
    const op = await api(jwt("cotizaciones"), "POST", "/operacion/escalar", { data: { tipo: "operativo", tarea: f.tareas.cotizG06, motivo: "Hospital no responde", opKey: "prueba10:esc:op" } });
    expect(op.json.data.destino).toMatch(/^Rita/);
    const cl = await api(jwt("seguimiento"), "POST", "/operacion/escalar", { data: { tipo: "clinico", caso: f.casos.G01, motivo: "¿Se opera sin estudio?", opKey: "prueba10:esc:cl" } });
    expect(cl.json.data.destino).toMatch(/^Dra\. Delia/);
    const precio = await api(jwt("cotizaciones"), "POST", "/operacion/escalar", { data: { tipo: "precio", caso: f.casos.G04, motivo: "Descuento", opKey: "prueba10:esc:precio" } });
    expect(precio.json.data.destino).toMatch(/^Dra\. Delia/);
    const dir = await api(jwt("cotizaciones"), "POST", "/operacion/escalar", { data: { tipo: "direccion", caso: f.casos.G04, motivo: "Contrato con el hospital", opKey: "prueba10:esc:dir" } });
    expect(dir.json.data.destino).toMatch(/^Dr\. Darío/);
  });

  it("urgencia clínica: alerta inmediata a dirección médica, solo con folio", async () => {
    const r = await api(jwt("agenda"), "POST", "/operacion/alertas", { data: { caso: f.casos.G03, fuente: "whatsapp", opKey: "prueba10:urg:1" } });
    expect(r.json.data.notificados).toBe(1);
    const e = await api(jwt("direccionmedica"), "GET", "/entregas?tipo=alerta");
    expect(e.json.data[0].titulo).toMatch(/LYM-TEST-G03/);
    expect(JSON.stringify(e.json.data[0])).not.toMatch(/Paciente Sintético|\+52/);
  });

  it("contar_cirugias por especialista y hospital; el especialista solo cuenta las suyas", async () => {
    const r = await api(jwt("control"), "GET", `/reportes/cirugias?desde=${f.hoy.slice(0, 8)}01&hasta=2027-01-31`);
    expect(r.json.data.total).toBeGreaterThan(0);
    expect(Object.keys(r.json.data.porHospital)).toContain("Hospital Sintético Norte");
    const e = await api(s.usuarios.esp1.jwt, "GET", `/reportes/cirugias?desde=2026-01-01&hasta=2027-01-31`);
    expect(Object.keys(e.json.data.porEspecialista)).toEqual(["Dr. Sintético A"]);
  });

  it("la respuesta al seguimiento actualiza la tarea y va a la bitácora", async () => {
    const p = await api(jwt("seguimiento"), "GET", "/entregas?tipo=pregunta");
    const id = p.json.data[0].documentId;
    const r = await api(jwt("seguimiento"), "POST", `/entregas/${id}/respuesta`, {
      data: { texto: "Expedientes ordenados.", tareas: [{ documentId: f.tareas.apoyo, estado: "hecha", evidencia: "Estante 3" }] },
    });
    expect(r.json.data.tareasActualizadas).toEqual([f.tareas.apoyo]);
    expect((await api(jwt("control"), "POST", `/entregas/${id}/respuesta`, { data: { texto: "x" } })).status).toBe(404);
  });
});
