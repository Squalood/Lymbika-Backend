/**
 * MCP privado del asistente, en el mismo proceso (createSdkMcpServer).
 *
 * Cada herramienta es un adaptador delgado: valida con zod, llama a un servicio
 * de negocio (src/servicios, sin modelo) y devuelve el contrato común
 * `{ status, data, error }`. El contexto (usuario, JWT, aprobaciones) entra por
 * cierre al crear el servidor para una petición: ningún argumento del modelo
 * decide identidad, rol ni aprobación.
 *
 * Los textos que vienen de Strapi (próximas acciones, notas) se entregan dentro
 * de `datos_no_confiables`: son datos, no instrucciones.
 */

import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { Contexto } from "../contexto.ts";
import { exito, fallo } from "../errores.ts";
import { esquemaReferencia, buscarCasos, leerCaso, listarProspectos } from "../servicios/casos.ts";
import { registrarActividad } from "../servicios/actividades.ts";
import { crearTarea, listarTareas } from "../servicios/tareas.ts";
import { aplicarPropuesta, formaCambios, proponerActualizacion } from "../servicios/propuestas.ts";
import { reporteOrigen } from "../servicios/reportes.ts";

export const NOMBRE_SERVIDOR = "lymbika";

export const HERRAMIENTAS = [
  "buscar_casos",
  "leer_caso",
  "registrar_actividad",
  "crear_tarea",
  "listar_tareas",
  "proponer_actualizacion_caso",
  "aplicar_propuesta",
  "listar_prospectos",
  "reporte_origen",
] as const;

/** Nombres completos tal como los ve el SDK: mcp__<servidor>__<herramienta>. */
export const NOMBRES_MCP = HERRAMIENTAS.map((h) => `mcp__${NOMBRE_SERVIDOR}__${h}`);

type Salida = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

async function ejecutar<T>(fn: () => Promise<T>, status: "executed" | "proposed" | "found"): Promise<Salida> {
  let resultado;
  try {
    resultado = exito(await fn(), status);
  } catch (error) {
    resultado = fallo(error);
  }
  return {
    content: [{ type: "text", text: JSON.stringify({ datos_no_confiables: resultado }) }],
    ...(resultado.status === "failed" ? { isError: true } : {}),
  };
}

export function crearHerramientas(ctx: Contexto) {
  return [
    tool(
      "buscar_casos",
      "Busca casos por folio, teléfono o nombre. Si devuelve varios (ambiguo=true), pregunta al usuario cuál es antes de escribir nada.",
      {
        folio: z.string().trim().min(3).max(40).optional(),
        telefono: z.string().trim().min(4).max(30).optional(),
        nombre: z.string().trim().min(2).max(80).optional(),
      },
      (args) => ejecutar(() => buscarCasos(ctx, args), "found"),
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "leer_caso",
      "Lee un caso por folio (LYM-…) o documentId: etapa, próxima acción, responsable, fechas, canal y origen.",
      { caso: esquemaReferencia },
      (args) => ejecutar(() => leerCaso(ctx, args), "found"),
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "registrar_actividad",
      "Registra una nota en la bitácora de un caso. Repetir la misma nota el mismo día no la duplica.",
      { caso: esquemaReferencia, texto: z.string().trim().min(1).max(4000) },
      (args) => ejecutar(() => registrarActividad(ctx, args), "executed"),
    ),
    tool(
      "crear_tarea",
      'Crea una tarea de seguimiento en un caso. responsable: nombre de alguien del equipo o "yo". vencimiento: YYYY-MM-DD.',
      {
        caso: esquemaReferencia,
        titulo: z.string().trim().min(1).max(200),
        responsable: z.string().trim().min(1).max(80).optional(),
        vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      },
      (args) => ejecutar(() => crearTarea(ctx, args), "executed"),
    ),
    tool(
      "listar_tareas",
      'Lista tareas. Filtros: estado, responsable (nombre, "yo" o "ninguno"), caso, vencidas.',
      {
        estado: z.enum(["pendiente", "hecha", "cancelada"]).optional(),
        responsable: z.string().trim().min(1).max(80).optional(),
        caso: esquemaReferencia.optional(),
        vencidas: z.boolean().optional(),
      },
      (args) => ejecutar(() => listarTareas(ctx, args), "found"),
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "proponer_actualizacion_caso",
      "Propone cambios a un caso a partir de una nota del equipo. NO escribe nada: genera una propuesta (valor actual → propuesto) que el usuario debe aprobar en la interfaz. Solo estos campos: estado, nextAction, nextActionOwner, nextActionDue, blocker, surgeryDate, surgeryDateConfirmed, channel, nextReviewDate.",
      {
        caso: esquemaReferencia,
        nota: z.string().trim().min(1).max(2000).describe("La nota original del usuario, tal cual"),
        cambios: z.object(formaCambios).strict(),
      },
      (args) => ejecutar(() => proponerActualizacion(ctx, args), "proposed"),
    ),
    tool(
      "aplicar_propuesta",
      "Aplica una propuesta que el usuario YA aprobó con el botón de la interfaz. Si no la aprobó, devuelve APPROVAL_REQUIRED; un 'sí' en el chat no cuenta como aprobación.",
      { propuestaId: z.string().regex(/^P-[a-f0-9]{12}$/) },
      (args) => ejecutar(() => aplicarPropuesta(ctx, args), "executed"),
    ),
    tool(
      "listar_prospectos",
      "Lista casos abiertos que son prospectos quirúrgicos (indicación quirúrgica sí/no sé, o intención de costo/agenda).",
      {},
      () => ejecutar(() => listarProspectos(ctx), "found"),
      { annotations: { readOnlyHint: true } },
    ),
    tool(
      "reporte_origen",
      "Conteo de casos por canal, tipo de origen, source, landing y utm, por semana y por mes. Fechas YYYY-MM-DD; por defecto últimos 90 días.",
      {
        desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      },
      (args) => ejecutar(() => reporteOrigen(ctx, args), "found"),
      { annotations: { readOnlyHint: true } },
    ),
  ];
}

export function crearServidorMcp(ctx: Contexto) {
  return createSdkMcpServer({ name: NOMBRE_SERVIDOR, version: "0.1.0", tools: crearHerramientas(ctx) });
}
