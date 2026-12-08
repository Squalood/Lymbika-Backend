/**
 * Prueba 21 — conocimiento_organizacional (revisión de Adrián, C6), contra
 * Strapi local con datos sintéticos:
 * - Lo recibe el equipo con nivel asignado; no los especialistas ni quien tiene
 *   permiso de casos sin nivel (como un cajero del POS).
 * - Cada consulta, permitida o negada, queda registrada con quién y cuándo, y
 *   solo dirección consulta ese registro.
 * El archivo secreto se simula (texto sintético); Strapi es real.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { STRAPI_URL, api, exigirStrapi, herramientaMcp, salidaHerramienta, semilla, SECRETO, almacenCompartido } from "../ayuda.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";
import { ARCHIVO_CONOCIMIENTO } from "../../src/servicios/conocimiento.ts";
import type { Contexto } from "../../src/contexto.ts";

const TEXTO = "LOS-KB-003\nGuía organizacional sintética: horarios y delegaciones de prueba.";
const { leerArchivo } = vi.hoisted(() => ({ leerArchivo: vi.fn() }));
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  // La misma ruta fija de src/servicios/conocimiento.ts (no se importa aquí: el mock se evalúa antes).
  const ARCHIVO = "/etc/secrets/lymbika-conocimiento-organizacional-v3.txt";
  leerArchivo.mockImplementation((ruta: string, ...resto: unknown[]) => (ruta === ARCHIVO ? Promise.resolve(TEXTO) : (real.readFile as any)(ruta, ...resto)));
  return { ...real, default: { ...real, readFile: leerArchivo }, readFile: leerArchivo };
});

let s: any;
const ctxDeUsuario = (u: { id: number; documentId: string; nombre?: string; username: string; jwt: string }): Contexto => ({
  usuario: { id: u.id, documentId: u.documentId, nombre: u.nombre ?? u.username },
  strapi: new ClienteStrapi(STRAPI_URL, u.jwt),
  secretoPropuestas: SECRETO,
  almacen: almacenCompartido,
  aprobadas: new Set(),
  emitidas: [],
  ahora: () => new Date(),
});
const consultar = async (u: any) => salidaHerramienta(await herramientaMcp(ctxDeUsuario(u), "conocimiento_organizacional").handler({}, {}));

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 21: conocimiento organizacional por nivel y con registro de lecturas", () => {
  const inicio = new Date(Date.now() - 1000).toISOString();

  it("equipo con nivel (operativo, control, dirección): lo recibe", async () => {
    expect(ARCHIVO_CONOCIMIENTO).toBe("/etc/secrets/lymbika-conocimiento-organizacional-v3.txt"); // la que simula el mock
    for (const quien of ["seguimiento", "control", "direccion"]) {
      const r = await consultar(s.fase2.equipo[quien]);
      expect(r.status, quien).toBe("found");
      // La prueba 28 captura un contexto de empresa en paralelo: con él, es la fuente y el V3 queda de respaldo.
      if (String(r.data.fuente).startsWith("Contexto de empresa")) expect(r.data.texto).toContain("Rumbo");
      else expect(r.data.texto).toContain("Guía organizacional sintética");
    }
  });

  it("especialista y usuario con permiso de casos pero sin nivel: FORBIDDEN, sin texto", async () => {
    for (const u of [s.usuarios.esp1, s.usuarios.coord1]) {
      const r = await consultar(u);
      expect(r, u.username).toMatchObject({ status: "failed", error: { code: "FORBIDDEN" } });
      expect(JSON.stringify(r)).not.toContain("Guía organizacional sintética");
    }
    // Directo a Strapi, igual.
    expect((await api(s.usuarios.esp1.jwt, "POST", "/operacion/conocimiento/lectura", {})).status).toBe(403);
  });

  it("cada consulta queda registrada (quién, cuándo, resultado) y solo dirección ve el registro", async () => {
    const r = await api(s.fase2.equipo.direccion.jwt, "GET", "/operacion/conocimiento/lecturas?limit=200");
    expect(r.status).toBe(200);
    const recientes = r.json.data.filter((x: any) => x.cuando >= inicio);
    const de = (u: any) => recientes.filter((x: any) => x.quienId === u.documentId);
    for (const quien of ["seguimiento", "control", "direccion"]) {
      expect(de(s.fase2.equipo[quien]).some((x: any) => x.resultado === "permitida"), quien).toBe(true);
    }
    expect(de(s.usuarios.esp1).every((x: any) => x.resultado === "denegada" && x.motivo === "especialista")).toBe(true);
    expect(de(s.usuarios.esp1).length).toBeGreaterThanOrEqual(2);
    expect(de(s.usuarios.coord1).some((x: any) => x.resultado === "denegada" && x.motivo === "sin_nivel")).toBe(true);
    expect(recientes.every((x: any) => typeof x.quien === "string" && x.quien && !Number.isNaN(Date.parse(x.cuando)))).toBe(true);

    for (const jwt of [s.fase2.equipo.control.jwt, s.fase2.equipo.seguimiento.jwt, s.usuarios.esp1.jwt]) {
      expect((await api(jwt, "GET", "/operacion/conocimiento/lecturas")).status).toBe(403);
    }
  });

  it("el registro no aparece en la bitácora de otros ni en la de ningún caso", async () => {
    const bitacora = await api(s.fase2.equipo.control.jwt, "GET", "/actividades?tipo=sistema&pageSize=100");
    expect(bitacora.json.data.every((a: any) => !a.opKey?.startsWith("conocimiento:") || a.autor?.documentId === s.fase2.equipo.control.documentId)).toBe(true);
    expect(bitacora.json.data.every((a: any) => !a.opKey?.startsWith("conocimiento:") || a.caso === null)).toBe(true);
  });
});
