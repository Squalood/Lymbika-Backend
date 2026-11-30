import { afterEach, expect, it, vi } from "vitest";
import { crearHerramientas } from "../../src/mcp/herramientas.ts";
import type { Contexto } from "../../src/contexto.ts";

const { leerArchivo } = vi.hoisted(() => ({ leerArchivo: vi.fn() }));
vi.mock("node:fs/promises", () => ({ readFile: leerArchivo }));

const ctx = { usuario: { id: 31, documentId: "usuario-sintetico", nombre: "Integrante de prueba" } } as Contexto;

async function consultar() {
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

it("entrega el documento configurado y la identidad del contexto autenticado", async () => {
  const texto = "LOS-KB-003\nHorario, rutina y funciones delegadas.";
  vi.stubEnv("AGENTE_CONOCIMIENTO_ARCHIVO", "/tmp/guia-sintetica.txt");
  leerArchivo.mockResolvedValue(texto);
  expect(await consultar()).toMatchObject({
    status: "found",
    data: { texto, usuarioAutenticado: ctx.usuario.nombre, fuente: "LYMBIKA_Base_Conocimiento_Organizacional_V3.docx" },
  });
  expect(leerArchivo).toHaveBeenCalledWith("/tmp/guia-sintetica.txt", "utf8");
});

it("informa que falta la fuente sin divulgar detalles del archivo", async () => {
  leerArchivo.mockRejectedValue(new Error("ENOENT: ruta interna"));
  expect(await consultar()).toMatchObject({
    status: "failed",
    error: { code: "UNAVAILABLE", message: "El documento organizacional V3 no está disponible." },
  });
});
