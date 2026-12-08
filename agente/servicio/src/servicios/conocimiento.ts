/**
 * conocimiento_organizacional: el contexto de empresa vigente (rumbo con
 * objetivos, compromisos, quién hace qué y reglas de la casa; lo edita
 * dirección en Configuración). Si aún no hay contexto, el documento
 * organizacional V3 (personal, horarios, delegaciones) queda de respaldo.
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
  // El V3 es respaldo: solo se usa si dirección aún no captura el contexto de empresa.
  const v3 = await readFile(ARCHIVO_CONOCIMIENTO, "utf8").catch(() => "");
  const v3Valido = v3.includes(MARCA) && v3.length <= MAX_CARACTERES;
  // Autorización y registro de la lectura en Strapi, con el JWT de quien pregunta.
  // 403 → FORBIDDEN con el motivo de Strapi; caída o error → no se entrega.
  const r = await ctx.strapi.post("/operacion/conocimiento/lectura", {});
  if (r?.data?.permitido !== true) {
    throw new ErrorDeNegocio("UNAVAILABLE", "No se pudo registrar la consulta; el documento no se entrega.");
  }
  // Contexto de empresa vigente (Strapi ya quitó lo confidencial si esta persona no lo ve).
  const c = r.data.contexto;
  if (c && typeof c.texto === "string" && c.texto.trim()) {
    return { usuarioAutenticado: ctx.usuario.nombre, fuente: `Contexto de empresa v${c.version}${c.actualizado ? ` (${String(c.actualizado).slice(0, 10)})` : ""}`, texto: c.texto.trim().slice(0, MAX_CARACTERES) };
  }
  if (!v3Valido) throw new ErrorDeNegocio("UNAVAILABLE", "Dirección aún no captura el contexto de empresa y el documento V3 no está disponible.");
  return { usuarioAutenticado: ctx.usuario.nombre, fuente: FUENTE, texto: v3.trim() };
}
