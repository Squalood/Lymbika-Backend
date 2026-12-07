/**
 * Prueba 11 — Importación de un chat ficticio de WhatsApp por HTTP, sin IA
 * (encargo LOS 17), y las herramientas nuevas del asistente. Requiere la
 * semilla de fase 2.
 *
 * El chat (tests/fixtures/chat-ficticio.txt) trae: solicitud de estudios,
 * cotización, cita, fecha de cirugía, comprobante de pago y un síntoma.
 * Se comprueba: caso identificado por nombre, alerta inmediata a dirección
 * médica sin aprobación, propuestas (etapa, estudios, tareas) que solo se
 * aplican con Aprobar, responsables por área, pago confidencial invisible
 * para seguimiento y que el texto del chat no se guarda.
 */

import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { api, exigirStrapi, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { crearServidor } from "../../src/servidor.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";
import { AlmacenPropuestas } from "../../src/servicios/propuestas.ts";
import { contarCirugias, misPendientes, proponerEstudio } from "../../src/servicios/operacion.ts";

const CHAT = fs.readFileSync(path.join(import.meta.dirname, "../fixtures/chat-ficticio.txt"), "utf8");
let f: any;
let servidor: Server;
let url: string;
let casoLucia: string;
const jwt = (u: string) => f.equipo[u].jwt as string;

const post = async (ruta: string, cuerpo: unknown, quien: string) => {
  const r = await fetch(`${url}${ruta}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt(quien)}` },
    body: JSON.stringify(cuerpo),
  });
  return { status: r.status, json: (await r.json()) as any };
};

const conFase2 = Boolean((semilla() as any).fase2);

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
  if (!f) return;
  servidor = crearServidor({
    strapiUrl: STRAPI_URL,
    secretoPropuestas: SECRETO,
    host: "127.0.0.1",
    puerto: 0,
    modelo: "claude-opus-5-5",
    maxTurnos: 4,
    maxCostoUsd: 0.1,
    esfuerzo: "low" as const,
    dirDatos: ".datos-pruebas",
    origenesPermitidos: [],
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  // Caso ficticio con nombre único para que el chat lo identifique.
  const alta = await api(jwt("seguimiento"), "POST", "/cases", {
    data: { fullName: "Lucía Ficticia", phone: "+52 656 111 2233", estado: "in_coordination", isTest: true, channel: "phone", nextAction: "Llamar" },
  });
  casoLucia = alta.json.data.documentId;
});
afterAll(() => servidor?.close());

describe.skipIf(!conFase2)("prueba 11: importar chat de WhatsApp", () => {
  let respuesta: any;

  it("identifica el caso, alerta por síntomas sin aprobación y propone todo lo demás", async () => {
    const r = await post("/importar-whatsapp", { texto: CHAT, peticionId: "11111111-2222-4333-8444-555555555555" }, "seguimiento");
    expect(r.status).toBe(200);
    respuesta = r.json;
    expect(respuesta.caso.documentId).toBe(casoLucia);
    expect(respuesta.alerta.notificados).toBe(1);
    const alertas = await api(jwt("direccionmedica"), "GET", "/entregas?tipo=alerta");
    expect(alertas.json.data.some((e: any) => e.titulo.includes(respuesta.caso.folio))).toBe(true);
    const tipos = respuesta.propuestas.map((p: any) => p.tipo);
    expect(tipos.filter((t: string) => t === "caso")).toHaveLength(1);
    expect(tipos.filter((t: string) => t === "estudio")).toHaveLength(2);
    expect(tipos.filter((t: string) => t === "tarea")).toHaveLength(3); // cotización, cita, pago
    const caso = respuesta.propuestas.find((p: any) => p.tipo === "caso");
    const campos = Object.fromEntries(caso.cambios.map((c: any) => [c.campo, c.propuesto]));
    expect(campos.estado).toBe("scheduled");
    expect(campos.channel).toBe("whatsapp");
    expect(String(campos.surgeryDate)).toMatch(/^2026-12-09/);
  });

  it("nada se escribió antes de aprobar", async () => {
    const est = await api(jwt("cotizaciones"), "GET", `/estudios?caso=${casoLucia}`);
    expect(est.json.data).toHaveLength(0);
    const caso = await api(jwt("seguimiento"), "GET", `/cases/${casoLucia}`);
    expect(caso.json.data.estado).toBe("in_coordination");
  });

  it("al aprobar todas: estudios a cotizaciones, cotización a cotizaciones, cita a agenda, pago confidencial a administración", async () => {
    for (const p of respuesta.propuestas) {
      const r = await post("/propuestas/aplicar", { token: p.token }, "seguimiento");
      expect(r.status, JSON.stringify(r.json)).toBe(200);
    }
    const est = await api(jwt("cotizaciones"), "GET", `/estudios?caso=${casoLucia}`);
    expect(est.json.data.map((e: any) => e.tipo).sort()).toEqual(["Biometría hemática", "Electrocardiograma"]);
    expect(est.json.data.every((e: any) => e.responsable?.nombre?.startsWith("Olga"))).toBe(true);

    const visiblesMario = await api(jwt("seguimiento"), "GET", `/tareas?caso=${casoLucia}`);
    const porTipo = Object.fromEntries(visiblesMario.json.data.map((t: any) => [t.tipoTrabajo, t.responsable?.nombre ?? null]));
    expect(porTipo.cotizacion).toMatch(/^Olga/);
    // Agenda se reparte por carga entre quienes tienen el área (Vera, o Ramona si la prueba 19 ya la dio de alta).
    expect(porTipo.agenda).toMatch(/^(Vera|Ramona)/);
    expect(porTipo.pagos).toBeUndefined(); // seguimiento no ve el pago
    const control = await api(jwt("control"), "GET", `/tareas?caso=${casoLucia}`);
    expect(control.json.data.some((t: any) => t.confidencial)).toBe(false);
    const delia = await api(jwt("direccionmedica"), "GET", `/tareas?caso=${casoLucia}`);
    const pago = delia.json.data.find((t: any) => t.tipoTrabajo === "pagos");
    expect(pago.confidencial).toBe(true);
    expect(pago.responsable.nombre).toMatch(/^Dra\. Delia/);

    const caso = await api(jwt("seguimiento"), "GET", `/cases/${casoLucia}`);
    expect(caso.json.data.estado).toBe("scheduled");
  });

  it("el texto del chat no se guarda: solo el resumen", async () => {
    const act = await api(jwt("seguimiento"), "GET", `/actividades?caso=${casoLucia}&pageSize=100`);
    const todo = JSON.stringify(act.json.data);
    expect(todo).not.toMatch(/fiebre|mucho dolor|transferencia del anticipo|comprobante-ficticio/);
    expect(todo).toMatch(/Chat de WhatsApp importado/);
  });

  it("aplicar dos veces no duplica", async () => {
    const p = respuesta.propuestas.find((x: any) => x.tipo === "estudio");
    const r = await post("/propuestas/aplicar", { token: p.token }, "seguimiento");
    expect(r.status).toBe(200);
    const est = await api(jwt("cotizaciones"), "GET", `/estudios?caso=${casoLucia}`);
    expect(est.json.data).toHaveLength(2);
  });

  it("un chat de alguien que no existe propone el alta del caso", async () => {
    const r = await post("/importar-whatsapp", { texto: "[1/12/26, 9:00:00] Tomás Inventado: Hola, quiero informes de una cirugía de rodilla" }, "seguimiento");
    expect(r.json.caso).toBeNull();
    expect(r.json.propuestas.map((p: any) => p.tipo)).toEqual(["crear_caso"]);
  });

  it("otro usuario no puede aplicar la propuesta de seguimiento", async () => {
    const p = respuesta.propuestas[0];
    const r = await post("/propuestas/aplicar", { token: p.token }, "agenda");
    expect(r.status).toBe(403);
  });
});

describe.skipIf(!conFase2)("herramientas nuevas (sin modelo)", () => {
  const ctx = (u: string) => ({
    usuario: { id: f.equipo[u].id, documentId: f.equipo[u].documentId, nombre: f.equipo[u].nombre },
    strapi: new ClienteStrapi(STRAPI_URL, jwt(u)),
    secretoPropuestas: SECRETO,
    almacen: new AlmacenPropuestas(),
    aprobadas: new Set<string>(),
    emitidas: [],
    ahora: () => new Date(),
  });

  it("contar_cirugias devuelve totales por especialista y hospital con fuente", async () => {
    const r = await contarCirugias(ctx("control") as any, { desde: "2026-06-01", hasta: "2027-01-31" });
    expect(r.total).toBeGreaterThan(0);
    expect(r.fuente).toMatch(/surgeryDate/);
  });

  it("mis_pendientes no muestra confidenciales a seguimiento", async () => {
    const r = await misPendientes(ctx("seguimiento") as any);
    expect(JSON.stringify(r)).not.toMatch(/Conciliar|honorarios/i);
    // El avance viaja para que el asistente diga "llevas X de Y" (null si no hay meta o está fuera de jornada).
    expect(r).toHaveProperty("avance");
    if (r.avance) expect(r.avance).toEqual({ completadas: expect.any(Number), meta: expect.any(Number), faltan: expect.any(Number), porcentaje: expect.any(Number) });
  });

  it("proponer_estudio no escribe hasta aprobar", async () => {
    const c = ctx("seguimiento") as any;
    const r = await proponerEstudio(c, { caso: f.casos.G05, tipo: "Radiografía", nota: "Pidió radiografía de rodilla" });
    expect(r.estado).toBe("pendiente_de_aprobacion");
    const est = await api(jwt("cotizaciones"), "GET", `/estudios?caso=${f.casos.G05}`);
    expect(est.json.data).toHaveLength(0);
  });
});
