/**
 * Servidor HTTP del agente (complementa 6 y 8): identidad desde el JWT, error
 * claro si la IA no está disponible y vía manual (botón Aprobar) que funciona
 * sin IA. El servidor corre en este proceso, en un puerto libre.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { api, ctxDe, exigirStrapi, semilla, SECRETO, STRAPI_URL, type Semilla } from "../ayuda.ts";
import { crearServidor } from "../../src/servidor.ts";
import { proponerActualizacion } from "../../src/servicios/propuestas.ts";

let s: Semilla;
let servidor: Server;
let url: string;
const llaveOriginal = process.env.ANTHROPIC_API_KEY;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  delete process.env.ANTHROPIC_API_KEY; // "IA caída / no configurada"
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
});
afterAll(() => {
  servidor?.close();
  if (llaveOriginal) process.env.ANTHROPIC_API_KEY = llaveOriginal;
});

const post = (ruta: string, cuerpo: unknown, jwt?: string) =>
  fetch(`${url}${ruta}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
    body: JSON.stringify(cuerpo),
  });

describe("servidor HTTP del agente", () => {
  it("salud", async () => {
    expect((await fetch(`${url}/salud`)).status).toBe(200);
  });

  it("sin JWT o con JWT inválido: 401, sin llegar al modelo", async () => {
    expect((await post("/chat", { mensaje: "hola" })).status).toBe(401);
    expect((await post("/chat", { mensaje: "hola" }, "a.b.c")).status).toBe(401);
  });

  it("campos extra en la petición se rechazan (la identidad no viaja en el cuerpo)", async () => {
    const r = await post("/chat", { mensaje: "hola", usuario: 1, rol: "admin" }, s.usuarios.esp1.jwt);
    expect(r.status).toBe(400);
  });

  it("IA no disponible: error claro, sin falso éxito", async () => {
    const r = await post("/chat", { mensaje: "¿Cómo va LYM-TEST-M01?" }, s.usuarios.coord1.jwt);
    expect(r.status).toBe(503);
    const cuerpo: any = await r.json();
    expect(cuerpo.status).toBe("failed");
    expect(cuerpo.error.code).toBe("UNAVAILABLE");
  });

  it("botón Aprobar funciona sin IA y solo para quien generó la propuesta", async () => {
    const ctx = ctxDe(s, "coord2");
    await proponerActualizacion(ctx, { caso: "LYM-TEST-M04", nota: "cambia a llamada", cambios: { channel: "phone" } });
    const token = ctx.emitidas[0].token;
    expect((await post("/propuestas/aplicar", { token }, s.usuarios.coord1.jwt)).status).toBe(403);
    const r = await post("/propuestas/aplicar", { token }, s.usuarios.coord2.jwt);
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).status).toBe("executed");
    const caso = (await api(s.usuarios.coord2.jwt, "GET", `/cases/${s.casos.M04}`)).json.data;
    expect(caso.channel).toBe("phone");
  });
});
