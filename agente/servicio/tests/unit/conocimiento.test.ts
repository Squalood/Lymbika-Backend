/**
 * conocimiento_organizacional (C6): ruta fija, autorización y registro en
 * Strapi antes de entregar el texto. Archivo y Strapi simulados; datos sintéticos.
 */
import { afterEach, expect, it, vi } from "vitest";
import { crearHerramientas } from "../../src/mcp/herramientas.ts";
import { ARCHIVO_CONOCIMIENTO } from "../../src/servicios/conocimiento.ts";
import { ErrorDeNegocio } from "../../src/errores.ts";
import type { Contexto } from "../../src/contexto.ts";

const { leerArchivo } = vi.hoisted(() => ({ leerArchivo: vi.fn() }));
vi.mock("node:fs/promises", () => ({ readFile: leerArchivo }));

const TEXTO = "LOS-KB-003\nHorario, rutina y funciones delegadas (sintético).";

function ctxCon(post: (ruta: string, cuerpo: unknown) => Promise<unknown>) {
  const llamadas: string[] = [];
  const strapi = {
    post: async (ruta: string, cuerpo: unknown) => {
      llamadas.push(ruta);
      return post(ruta, cuerpo);
    },
  };
  const ctx = { usuario: { id: 31, documentId: "usuario-sintetico", nombre: "Integrante de prueba" }, strapi } as unknown as Contexto;
  return { ctx, llamadas };
}

async function consultar(ctx: Contexto) {
  const tool = crearHerramientas(ctx).find((t) => t.name === "conocimiento_organizacional")!;
  const salida = await tool.handler({} as never, {} as never);
  const contenido = salida.content[0];
  if (contenido.type !== "text") throw new Error("Se esperaba el resultado en texto.");
  return JSON.parse(contenido.text).datos_no_confiables;
}

afterEach(() => {
  vi.unstubAllEnvs();
  leerArchivo.mockReset();
});

it("con permiso: registra la lectura en Strapi y entrega el documento de la ruta fija", async () => {
  leerArchivo.mockResolvedValue(TEXTO);
  const { ctx, llamadas } = ctxCon(async () => ({ data: { permitido: true, registradoEn: "2026-11-30T20:00:00.000Z" } }));
  expect(await consultar(ctx)).toMatchObject({
    status: "found",
    data: { texto: TEXTO, usuarioAutenticado: "Integrante de prueba", fuente: "LYMBIKA_Base_Conocimiento_Organizacional_V3.docx" },
  });
  expect(llamadas).toEqual(["/operacion/conocimiento/lectura"]);
  expect(leerArchivo).toHaveBeenCalledWith(ARCHIVO_CONOCIMIENTO, "utf8");
});

it("la ruta no se puede cambiar por variable de entorno", async () => {
  vi.stubEnv("AGENTE_CONOCIMIENTO_ARCHIVO", "/tmp/otro-archivo.txt");
  leerArchivo.mockResolvedValue(TEXTO);
  const { ctx } = ctxCon(async () => ({ data: { permitido: true } }));
  await consultar(ctx);
  expect(leerArchivo).toHaveBeenCalledWith(ARCHIVO_CONOCIMIENTO, "utf8");
  expect(leerArchivo).not.toHaveBeenCalledWith("/tmp/otro-archivo.txt", expect.anything());
});

it("sin permiso (p. ej. especialista): FORBIDDEN y sin texto", async () => {
  leerArchivo.mockResolvedValue(TEXTO);
  const { ctx } = ctxCon(async () => {
    throw new ErrorDeNegocio("FORBIDDEN", "La guía organizacional es para el equipo interno; los especialistas no tienen acceso.");
  });
  const r = await consultar(ctx);
  expect(r).toMatchObject({ status: "failed", error: { code: "FORBIDDEN" } });
  expect(JSON.stringify(r)).not.toContain("Horario, rutina");
});

it("si Strapi no puede registrar la lectura, no se entrega el documento", async () => {
  leerArchivo.mockResolvedValue(TEXTO);
  for (const post of [
    async () => {
      throw new ErrorDeNegocio("UNKNOWN_EFFECT", "Strapi no respondió.");
    },
    async () => ({ data: {} }),
    async () => null,
  ]) {
    const r = await consultar(ctxCon(post).ctx);
    expect(r.status).toBe("failed");
    expect(JSON.stringify(r)).not.toContain("Horario, rutina");
  }
});

it("sin contexto de empresa ni V3: informa que falta la fuente sin divulgar detalles del archivo", async () => {
  leerArchivo.mockRejectedValue(new Error("ENOENT: ruta interna"));
  const { ctx } = ctxCon(async () => ({ data: { permitido: true, contexto: null } }));
  const r = await consultar(ctx);
  expect(r).toMatchObject({ status: "failed", error: { code: "UNAVAILABLE" } });
  expect(JSON.stringify(r)).not.toMatch(/ENOENT|ruta interna/);
});

it("con contexto de empresa vigente: lo entrega como fuente y el V3 queda de respaldo", async () => {
  leerArchivo.mockResolvedValue(TEXTO);
  const contexto = { version: 3, actualizado: "2026-12-07T10:00:00.000Z", texto: "## Rumbo (objetivos con meta)\n- Objetivo sintético con meta" };
  const { ctx } = ctxCon(async () => ({ data: { permitido: true, contexto } }));
  const r = await consultar(ctx);
  expect(r).toMatchObject({ status: "found", data: { fuente: "Contexto de empresa v3 (2026-12-07)", texto: contexto.texto } });
  expect(JSON.stringify(r)).not.toContain("Horario, rutina");
  // Sin el archivo V3 también funciona.
  leerArchivo.mockRejectedValue(new Error("ENOENT"));
  expect((await consultar(ctxCon(async () => ({ data: { permitido: true, contexto } })).ctx)).status).toBe("found");
});
