/**
 * Prueba 13 — Quién puede usar el servicio del agente:
 * - Solo el equipo: un cliente de la tienda (sesión válida, sin permiso de leer
 *   casos) recibe 403 en /chat, /importar-whatsapp, /propuestas/aplicar y
 *   /progreso, y el modelo no se ejecuta. El resultado se recuerda 5 minutos.
 * - Clave entre servidores: con AGENTE_CLAVE_SERVIDOR, todo salvo /salud exige
 *   X-Agente-Clave; sin ella o distinta, 401.
 *
 * `conversar` (el modelo) se reemplaza por un espía: si se llama, la prueba lo ve.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { exigirStrapi, semilla, SECRETO, STRAPI_URL, type Semilla } from "../ayuda.ts";

const conversar = vi.hoisted(() => vi.fn(async () => ({ texto: "ok", sesionId: null, costoUsd: 0 })));
vi.mock("../../src/agente.ts", async (original) => ({ ...(await original<typeof import("../../src/agente.ts")>()), conversar }));

const { crearServidor } = await import("../../src/servidor.ts");

const CLAVE = "clave-entre-servidores-de-prueba-0123456789";
const UUID = "00000000-0000-4000-8000-000000000000";

let s: Semilla;
let cliente: string;
const servidores: Server[] = [];

async function levantar(claveServidor: string | null, produccion?: boolean) {
  const servidor = crearServidor({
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
    claveServidor,
    ...(produccion === undefined ? {} : { produccion }),
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", () => r()));
  servidores.push(servidor);
  return `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
}

function pedir(url: string, ruta: string, opciones: { jwt?: string; clave?: string; cuerpo?: unknown } = {}) {
  return fetch(`${url}${ruta}`, {
    method: opciones.cuerpo === undefined ? "GET" : "POST",
    headers: {
      ...(opciones.cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
      ...(opciones.jwt ? { Authorization: `Bearer ${opciones.jwt}` } : {}),
      ...(opciones.clave ? { "X-Agente-Clave": opciones.clave } : {}),
    },
    body: opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo),
  });
}

/** Cliente de la tienda: se registra con el rol Authenticated (sin permisos de case). */
async function registrarCliente() {
  const u = `cliente${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const r = await fetch(`${STRAPI_URL}/api/auth/local/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: u, email: `${u}@prueba.invalid`, password: "Prueba-Sintetica-2026" }),
  });
  const j: any = await r.json();
  if (!j.jwt) throw new Error(`No se pudo registrar el cliente de prueba: ${r.status}`);
  return j.jwt as string;
}

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  cliente = await registrarCliente();
});
afterAll(() => {
  for (const sv of servidores) sv.close();
});

describe("prueba 13: solo el equipo usa el servicio", () => {
  let url: string;
  beforeAll(async () => {
    url = await levantar(null);
  });

  it("un cliente sin permisos de case recibe 403 en todas las rutas, sin llegar al modelo", async () => {
    conversar.mockClear();
    const rutas: Array<[string, unknown]> = [
      ["/chat", { mensaje: "¿Cómo va LYM-TEST-M01?" }],
      ["/importar-whatsapp", { texto: "[1/12/26, 10:00] Paciente: hola" }],
      ["/propuestas/aplicar", { token: "token-de-prueba-cualquiera" }],
      [`/progreso/${UUID}`, undefined],
    ];
    for (const [ruta, cuerpo] of rutas) {
      const r = await pedir(url, ruta, { jwt: cliente, cuerpo });
      expect(r.status, ruta).toBe(403);
      const j: any = await r.json();
      expect(j.error.code).toBe("FORBIDDEN");
      expect(j.error.message).toBe("Tu usuario no tiene acceso al asistente.");
    }
    expect(conversar).not.toHaveBeenCalled();
  });

  it("alguien del equipo sí llega al modelo, y la verificación se recuerda (un solo GET /cases)", async () => {
    conversar.mockClear();
    const espia = vi.spyOn(globalThis, "fetch");
    try {
      for (let i = 0; i < 3; i++) {
        const r = await pedir(url, "/chat", { jwt: s.usuarios.coord1.jwt, cuerpo: { mensaje: `hola ${i}` } });
        expect(r.status).toBe(200);
      }
      const consultasDeCasos = espia.mock.calls.filter(([u]) => String(u).startsWith(`${STRAPI_URL}/api/cases?`));
      expect(consultasDeCasos.length).toBe(1);
    } finally {
      espia.mockRestore();
    }
    expect(conversar).toHaveBeenCalledTimes(3);
  });
});

describe("prueba 13: clave entre servidores", () => {
  let url: string;
  beforeAll(async () => {
    url = await levantar(CLAVE);
  });

  it("/salud no la pide y solo dice el estado del modelo (sin razón ni clave)", async () => {
    const r = await pedir(url, "/salud");
    expect(r.status).toBe(200);
    const cuerpo = (await r.json()) as Record<string, unknown>;
    expect(cuerpo.ok).toBe(true);
    expect(["ok", "falla", "sin_clave", "sin_verificar"]).toContain(String(cuerpo.modelo));
    expect(Object.keys(cuerpo).every((k) => ["ok", "modelo", "motivo"].includes(k))).toBe(true);
  });

  it("sin clave o con una distinta: 401 en todas las rutas, sin llegar al modelo", async () => {
    conversar.mockClear();
    for (const clave of [undefined, "otra-clave-que-no-es-0123456789-abcdefghij", CLAVE.slice(0, -1)]) {
      for (const [ruta, cuerpo] of [
        ["/chat", { mensaje: "hola" }],
        ["/importar-whatsapp", { texto: "hola" }],
        ["/propuestas/aplicar", { token: "token-de-prueba-cualquiera" }],
        [`/progreso/${UUID}`, undefined],
        ["/no-existe", undefined],
      ] as Array<[string, unknown]>) {
        const r = await pedir(url, ruta, { jwt: s.usuarios.coord1.jwt, clave, cuerpo });
        expect(r.status, `${ruta} con clave ${clave ? "distinta" : "ausente"}`).toBe(401);
        expect(((await r.json()) as any).error.detalle?.motivo).toBe("clave_servidor");
      }
    }
    expect(conversar).not.toHaveBeenCalled();
  });

  it("con la clave correcta pasa (y sigue aplicando la regla del equipo)", async () => {
    expect((await pedir(url, "/chat", { jwt: s.usuarios.coord1.jwt, clave: CLAVE, cuerpo: { mensaje: "hola" } })).status).toBe(200);
    expect((await pedir(url, "/chat", { jwt: cliente, clave: CLAVE, cuerpo: { mensaje: "hola" } })).status).toBe(403);
  });
});

describe("prueba 13: en producción sin clave configurada, falla cerrada (C3)", () => {
  let url: string;
  beforeAll(async () => {
    url = await levantar(null, true);
  });

  it("/salud responde; todo lo demás 401 con motivo clave_servidor, mande o no clave, y sin llegar al modelo", async () => {
    expect((await pedir(url, "/salud")).status).toBe(200);
    conversar.mockClear();
    for (const clave of [undefined, CLAVE]) {
      for (const [ruta, cuerpo] of [
        ["/chat", { mensaje: "hola" }],
        ["/importar-whatsapp", { texto: "hola" }],
        ["/propuestas/aplicar", { token: "token-de-prueba-cualquiera" }],
        [`/progreso/${UUID}`, undefined],
        ["/no-existe", undefined],
      ] as Array<[string, unknown]>) {
        const r = await pedir(url, ruta, { jwt: s.usuarios.coord1.jwt, clave, cuerpo });
        expect(r.status, `${ruta} ${clave ? "con" : "sin"} clave`).toBe(401);
        expect(((await r.json()) as any).error.detalle?.motivo).toBe("clave_servidor");
      }
    }
    expect(conversar).not.toHaveBeenCalled();
  });

  it("en local (sin clave) sigue funcionando", async () => {
    const local = await levantar(null, false);
    expect((await pedir(local, "/chat", { jwt: s.usuarios.coord1.jwt, cuerpo: { mensaje: "hola" } })).status).toBe(200);
  });
});

describe("prueba 13: la sesión se revisa antes de leer el cuerpo (C3)", () => {
  it("sin JWT, un cuerpo inválido o enorme recibe 401 (no 400): no se leyó", async () => {
    const url = await levantar(null, false);
    const enorme = { texto: "x".repeat(900 * 1024) };
    for (const [ruta, cuerpo] of [
      ["/chat", { mensaje: "hola", campoExtra: 1 }],
      ["/importar-whatsapp", enorme],
      ["/propuestas/aplicar", { nada: true }],
    ] as Array<[string, unknown]>) {
      const r = await pedir(url, ruta, { cuerpo }).catch(() => null);
      // Si el servidor corta la conexión antes de terminar de subir el cuerpo enorme, también cuenta como rechazo.
      if (r) expect(r.status, ruta).toBe(401);
    }
  });
});
