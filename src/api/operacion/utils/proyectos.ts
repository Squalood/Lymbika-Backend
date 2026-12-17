/**
 * Proyectos sin caso que se siguen hasta cerrarse (dic-2026). El primero:
 * "Regulatorio Farma RC", a cargo de supervisión (Rosa).
 *
 * - Un proyecto es un nombre con estado (abierto/cerrado). Sus requisitos son
 *   tareas normales con `tarea.proyecto = <clave>`: cada una con fecha
 *   (obligatoria al crearla) y evidencia (obligatoria para cerrarla).
 * - Los requisitos los capturan supervisión o dirección. El asistente no
 *   inventa trámites: solo se precargan los que dictó dirección (REQUISITOS_INICIALES).
 * - Mientras esté abierto aparece arriba del panel de supervisión y en el
 *   brief de dirección. Se cierra a mano (supervisión o dirección) cuando no
 *   le quedan tareas abiertas.
 *
 * Dónde vive: el estado de cada proyecto en el single type
 * `ajuste-operacion.proyectos` (sin colección nueva); los iniciales están
 * aquí para que el proyecto exista desde el despliegue sin capturar nada en
 * el admin. Lo guardado gana sobre lo inicial (misma `clave`).
 */

import { diasAtraso } from "./vencidos";
import { esSupervision, type Miembro } from "./equipo";
import type { Item } from "./rutinas";
import type { Snapshot, TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS, type Area, type TipoTrabajo } from "./tipos";

export type Proyecto = {
  clave: string;
  nombre: string;
  /** Área y tipo de trabajo de sus tareas (quién lo lleva). */
  area: Area;
  tipo: TipoTrabajo;
  estado: "abierto" | "cerrado";
  cerradoEn?: string | null;
};

export const PROYECTOS_INICIALES: readonly Proyecto[] = [
  { clave: "regulatorio-farma-rc", nombre: "Regulatorio Farma RC", area: "regulatorio", tipo: "regulatorio", estado: "abierto" },
  // Pedido del Dr. Parra (17-dic-2026): pendientes de la web, a cargo del área técnica (datos).
  { clave: "web-plataforma", nombre: "Web y plataforma", area: "datos", tipo: "datos", estado: "abierto" },
];

/**
 * Requisitos que dictó dirección al abrir un proyecto (no los inventa el
 * asistente). Se crean una sola vez al arrancar (opKey fija); si alguien los
 * cierra o reprograma, no se vuelven a tocar. Las fechas son las que dio el
 * Dr. Parra: si ya pasaron, la tarea nace vencida y sigue el escalamiento.
 */
export const REQUISITOS_INICIALES: ReadonlyArray<{ proyecto: string; clave: string; titulo: string; vencimiento: string }> = [
  { proyecto: "web-plataforma", clave: "perfiles-clinica", titulo: "Perfil de clínica de cada médico en lymbika.com", vencimiento: "2026-12-04" },
  { proyecto: "web-plataforma", clave: "asistente-farmacia", titulo: "Arreglar el asistente de farmacia de la página (hoy no funciona)", vencimiento: "2026-12-04" },
  { proyecto: "web-plataforma", clave: "clinicas-virtuales", titulo: "Clínicas como clínicas virtuales, con los servicios del hospital en la página principal", vencimiento: "2026-12-04" },
  { proyecto: "web-plataforma", clave: "farmacia-agente", titulo: "Nueva versión de la farmacia en línea como agente", vencimiento: "2026-12-04" },
  { proyecto: "web-plataforma", clave: "landing-principal", titulo: "Landing principal más interactiva, como punto de venta: cirugías, hospitales y estudios con precio", vencimiento: "2026-11-30" },
  { proyecto: "web-plataforma", clave: "siguiente-version", titulo: "Siguiente versión de Lymbika", vencimiento: "2026-11-30" },
  { proyecto: "web-plataforma", clave: "sistema-fluido", titulo: "Sistema más fluido: que el panel y el asistente carguen rápido y se usen sin pasos de más", vencimiento: "2026-12-04" },
];

/** Crea los requisitos iniciales que falten (idempotente). Nunca lanza. */
export async function sembrarRequisitos(strapi: any) {
  try {
    const [{ cargarEquipo }, { crearTareaServidor, contextoDeAsignacion }] = await Promise.all([import("./equipo"), import("./tareas")]);
    const equipo = await cargarEquipo(strapi);
    const ctx = await contextoDeAsignacion(strapi);
    let creadas = 0;
    for (const r of REQUISITOS_INICIALES) {
      const p = PROYECTOS_INICIALES.find((x) => x.clave === r.proyecto)!;
      const resp = responsableDelProyecto(equipo, p);
      const x = await crearTareaServidor(
        strapi,
        { titulo: r.titulo, tipo: p.tipo, origen: "manual", prioridad: "alta", vencimiento: r.vencimiento, opKey: `proyecto:${r.proyecto}:${r.clave}`, responsableFijoId: resp?.id ?? null, motivo: `Proyecto ${p.nombre}: fecha que puso dirección.` },
        ctx,
      );
      // crearTareaServidor no conoce el proyecto: se marca aparte (solo al crearla).
      if (x.creada) {
        await strapi.documents("api::tarea.tarea").update({ documentId: x.documentId, data: { proyecto: r.proyecto } as any });
        creadas++;
      }
    }
    if (creadas) strapi.log.info(`[proyectos] ${creadas} requisito(s) inicial(es) creados`);
  } catch (error: any) {
    strapi.log.error(`[proyectos] no se sembraron los requisitos: ${error.message}`);
  }
}

const CLAVE = /^[a-z0-9-]{3,60}$/;

/** Iniciales + lo guardado en ajustes (por clave). Ignora entradas mal formadas. */
export function combinarProyectos(guardados: unknown): Proyecto[] {
  const porClave = new Map<string, Proyecto>(PROYECTOS_INICIALES.map((p) => [p.clave, { ...p }]));
  for (const g of Array.isArray(guardados) ? guardados : []) {
    if (!g || typeof g.clave !== "string" || !CLAVE.test(g.clave)) continue;
    const base = porClave.get(g.clave);
    if (!base) continue; // solo los proyectos conocidos: nadie crea uno escribiendo en el JSON
    porClave.set(g.clave, { ...base, estado: g.estado === "cerrado" ? "cerrado" : "abierto", cerradoEn: typeof g.cerradoEn === "string" ? g.cerradoEn : null });
  }
  return [...porClave.values()];
}

/** Quién captura requisitos y cierra el proyecto: supervisión o dirección. */
export const puedeCapturarProyecto = (m: Miembro | null | undefined) =>
  Boolean(m) && (esSupervision(m) || ["direccion", "direccion_medica"].includes(m!.nivel));

/** Responsable por defecto de las tareas del proyecto: supervisión con el área; si no, cualquiera del área. */
export function responsableDelProyecto(equipo: Miembro[], p: Proyecto): Miembro | null {
  const delArea = equipo.filter((m) => m.areas.includes(p.area));
  return delArea.find(esSupervision) ?? delArea[0] ?? null;
}

const abierta = (t: TareaOp) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);

export type EstadoProyecto = {
  clave: string;
  nombre: string;
  estado: "abierto" | "cerrado";
  total: number;
  hechas: number;
  abiertas: number;
  vencidas: number;
  sinEvidencia: number;
  /** Se puede cerrar: tiene requisitos y ninguno abierto. */
  cerrable: boolean;
  tareas: Array<{ documentId: string; titulo: string; estado: string; vencimiento: string | null; evidencia: string | null; diasAtraso: number; responsableId: number | null }>;
};

export function estadoProyecto(p: Proyecto, tareas: TareaOp[], hoy: string): EstadoProyecto {
  const suyas = tareas.filter((t) => t.proyecto === p.clave && t.estado !== "cancelada");
  const orden = (a: TareaOp, b: TareaOp) =>
    Number(!abierta(a)) - Number(!abierta(b)) || (a.vencimiento ?? "9999").localeCompare(b.vencimiento ?? "9999");
  const hechas = suyas.filter((t) => t.estado === "hecha");
  return {
    clave: p.clave,
    nombre: p.nombre,
    estado: p.estado,
    total: suyas.length,
    hechas: hechas.length,
    abiertas: suyas.filter(abierta).length,
    vencidas: suyas.filter((t) => diasAtraso(t, hoy) > 0).length,
    sinEvidencia: hechas.filter((t) => !t.evidencia).length,
    cerrable: suyas.length > 0 && !suyas.some(abierta),
    tareas: [...suyas].sort(orden).map((t) => ({
      documentId: t.documentId,
      titulo: t.titulo,
      estado: t.estado,
      vencimiento: t.vencimiento,
      evidencia: t.evidencia,
      diasAtraso: diasAtraso(t, hoy),
      responsableId: t.responsableId,
    })),
  };
}

/** Proyectos abiertos con su avance (para el panel y el brief). */
export function proyectosAbiertos(s: Snapshot, hoy: string): EstadoProyecto[] {
  return (s.proyectos ?? []).filter((p) => p.estado === "abierto").map((p) => estadoProyecto(p, s.tareas, hoy));
}

/** Un punto por proyecto abierto, arriba del brief (impacto alto). */
export function itemsProyectos(s: Snapshot, hoy: string): Item[] {
  return proyectosAbiertos(s, hoy).map((e) => {
    if (!e.total) {
      return {
        texto: `Proyecto ${e.nombre}: sin requisitos capturados`,
        impacto: 97,
        siguientePaso: "Supervisión o dirección capturan cada requisito con fecha (Proyecto › Agregar requisito)",
        pregunta: `¿Qué requisitos pide ${e.nombre} y para qué fecha cada uno?`,
      };
    }
    const sig = e.tareas.find((t) => !["hecha", "cancelada"].includes(t.estado));
    const partes = [`${e.hechas} de ${e.total} listos`];
    if (e.vencidas) partes.push(`${e.vencidas} vencido${e.vencidas === 1 ? "" : "s"}`);
    if (e.sinEvidencia) partes.push(`${e.sinEvidencia} sin evidencia`);
    return {
      texto: `Proyecto ${e.nombre}: ${partes.join(", ")}`,
      impacto: e.vencidas ? 99 : 97,
      siguientePaso: sig
        ? `${sig.titulo} (${sig.diasAtraso ? `${sig.diasAtraso} días de atraso` : `vence ${sig.vencimiento}`})`
        : "Todos los requisitos listos: cerrar el proyecto",
      pregunta: sig ? `¿Qué falta para cerrar "${sig.titulo}" y con qué evidencia?` : `¿Se cierra ${e.nombre}?`,
    };
  });
}
