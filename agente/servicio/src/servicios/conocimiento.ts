/**
 * conocimiento_organizacional: el documento organizacional V3 (personal,
 * horarios, delegaciones) como referencia para orientar al equipo.
 *
 * Revisión de Adrián, C6:
 * - Ruta fija: el archivo secreto de Render. No hay variable de entorno que la
 *   cambie (antes AGENTE_CONOCIMIENTO_ARCHIVO dejaba leer cualquier ruta cuyo
 *   contenido trajera LOS-KB-003).
 * - Quién lo ve lo decide Strapi con la sesión autenticada
 *   (POST /operacion/conocimiento/lectura): equipo con nivel asignado, no
 *   especialistas. Ese mismo llamado deja registrado quién y cuándo.
 * - Si Strapi niega, falla o no puede registrar, el documento no se entrega.
 */
import { readFile } from "node:fs/promises";
import type { Contexto } from "../contexto.ts";
import { ErrorDeNegocio } from "../errores.ts";

const FUENTE = "LYMBIKA_Base_Conocimiento_Organizacional_V3.docx";
export const ARCHIVO_CONOCIMIENTO = "/etc/secrets/lymbika-conocimiento-organizacional-v3.txt";
const MARCA = "LOS-KB-003";
const MAX_CARACTERES = 50_000;

export async function conocimientoOrganizacional(ctx: Contexto) {
  // Primero el archivo: así cada lectura registrada corresponde a un documento entregado.
  const texto = await readFile(ARCHIVO_CONOCIMIENTO, "utf8").catch(() => "");
  if (!texto.includes(MARCA) || texto.length > MAX_CARACTERES) {
    throw new ErrorDeNegocio("UNAVAILABLE", "El documento organizacional V3 no está disponible.");
  }
  // Autorización y registro de la lectura en Strapi, con el JWT de quien pregunta.
  // 403 → FORBIDDEN con el motivo de Strapi; caída o error → no se entrega.
  const r = await ctx.strapi.post("/operacion/conocimiento/lectura", {});
  if (r?.data?.permitido !== true) {
    throw new ErrorDeNegocio("UNAVAILABLE", "No se pudo registrar la consulta; el documento no se entrega.");
  }
  return { usuarioAutenticado: ctx.usuario.nombre, fuente: FUENTE, texto: texto.trim() };
}
