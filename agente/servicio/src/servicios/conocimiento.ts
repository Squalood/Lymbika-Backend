import { readFile } from "node:fs/promises";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";

const FUENTE = "LYMBIKA_Base_Conocimiento_Organizacional_V3.docx";
const ARCHIVO_RENDER = "/etc/secrets/lymbika-conocimiento-organizacional-v3.txt";

export async function conocimientoOrganizacional(ctx: Contexto) {
  const archivo = process.env.AGENTE_CONOCIMIENTO_ARCHIVO?.trim() || ARCHIVO_RENDER;
  const texto = await readFile(archivo, "utf8").catch(() => "");
  if (!texto.includes("LOS-KB-003") || texto.length > 50_000) {
    throw new ErrorDeNegocio("UNAVAILABLE", "El documento organizacional V3 no está disponible.");
  }
  return { usuarioAutenticado: ctx.usuario.nombre, fuente: FUENTE, texto: texto.trim() };
}
