/**
 * Contradicciones entre lo que pasa y lo que el sistema cree (21-dic-2026,
 * programa Lymbika Intelligence, fase 2). Ejemplo real: RC Farma Delicias ya
 * vende y el asistente seguía preguntando a dirección cuándo decide su
 * apertura.
 *
 * Regla, sin IA: una farmacia con ventas reales en el POS (últimos 30 días,
 * una fila por documento, sin canceladas) contra cada tarea abierta o línea
 * del contexto de empresa que habla de abrirla («apertura», «abrir»,
 * «inaugurar», «arranque»…) y la nombra. Cada coincidencia es una
 * contradicción con su evidencia y una recomendación. **Nunca cierra nada**:
 * un requisito regulatorio o legal no se da por cumplido porque haya ventas;
 * se marca para que su responsable lo confirme.
 */
import type { TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";
import { leerVentasPOS, type VentaPOS } from "./metricas-pos";
import { diaLocal, sumarDias } from "../../case/utils/fechas";
import { contextoVigente, seccionesPara } from "../../contexto-empresa/utils/contexto";

export type Contradiccion = {
  tipo: "opera_con_apertura_pendiente";
  farmacia: string;
  evidencia: { ventas30: number; primeraVenta: string; ultimaVenta: string; fuente: string };
  item: { fuente: "tarea" | "contexto"; documentId: string | null; titulo: string; tipoTarea: string | null; regulatorio: boolean; responsableId: number | null };
  recomendacion: string;
};

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const APERTURA = /\b(apertura|aperturar|abrir|abre|abra|abrimos|inaugur\w*|arranque|arrancar|lanzamiento|lanzar|cuando abre|fecha de inicio|iniciar operaciones|inicio de operaciones)\b/;
const REGULATORIO = /\b(cofepris|licencia|aviso de funcionamiento|regulator\w*|sanitari\w*|permiso|responsable sanitario|uso de suelo|proteccion civil|alta en hacienda|sat)\b/;
/** Palabras que no distinguen a una farmacia de otra. */
const GENERICAS = new Set(["farmacia", "farma", "lymbika", "de", "del", "la", "el", "los", "las", "y", "sucursal", "punto", "consultorio", "clinica", "health"]);

/** Palabras con que se reconoce a la farmacia en un texto: las distintivas de su nombre (4+ letras), o el nombre completo. */
export function senasDe(nombre: string): string[] {
  const palabras = sinAcentos(nombre).split(/[^a-z0-9]+/).filter((p) => p && !GENERICAS.has(p));
  const largas = palabras.filter((p) => p.length >= 4);
  return largas.length ? largas : [sinAcentos(nombre).trim()];
}

const nombra = (texto: string, senas: string[]) => senas.some((s) => new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(texto));

export function detectarContradicciones(e: {
  ventas: VentaPOS[];
  tareas: TareaOp[];
  /** Líneas del contexto de empresa que la persona puede ver. */
  contexto?: string[];
  hoy: string;
}): Contradiccion[] {
  const validas = e.ventas.filter((v) => v.estado !== "cancelada" && v.farmacia && v.farmacia !== "Sin farmacia");
  const porFarmacia = new Map<string, VentaPOS[]>();
  for (const v of validas) porFarmacia.set(v.farmacia, [...(porFarmacia.get(v.farmacia) ?? []), v]);
  const abiertas = e.tareas.filter((t) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado));
  const out: Contradiccion[] = [];

  for (const [farmacia, vs] of porFarmacia) {
    const senas = senasDe(farmacia);
    const fechas = vs.map((v) => diaLocal(v.fecha)).sort();
    const evidencia = { ventas30: vs.length, primeraVenta: fechas[0], ultimaVenta: fechas[fechas.length - 1], fuente: "POS (venta-pos), últimos 30 días, sin canceladas" };
    const rec = (regulatorio: boolean) =>
      regulatorio
        ? `${farmacia} ya vende (${vs.length} ventas desde el ${fechas[0]}). Este requisito NO se da por cumplido por eso: que su responsable confirme si ya está y suba la evidencia.`
        : `${farmacia} ya vende (${vs.length} ventas desde el ${fechas[0]}). Confirmar que ya abrió y cerrar o actualizar esto; ya no es una decisión pendiente.`;

    for (const t of abiertas) {
      const texto = sinAcentos(t.titulo ?? "");
      if (!APERTURA.test(texto) || !nombra(texto, senas)) continue;
      const regulatorio = t.tipo === "regulatorio" || REGULATORIO.test(texto);
      out.push({
        tipo: "opera_con_apertura_pendiente",
        farmacia,
        evidencia,
        item: { fuente: "tarea", documentId: t.documentId, titulo: t.confidencial ? "(tarea confidencial)" : t.titulo, tipoTarea: t.tipo, regulatorio, responsableId: t.responsableId },
        recomendacion: rec(regulatorio),
      });
    }
    for (const linea of e.contexto ?? []) {
      const texto = sinAcentos(linea);
      if (!APERTURA.test(texto) || !nombra(texto, senas)) continue;
      const regulatorio = REGULATORIO.test(texto);
      out.push({
        tipo: "opera_con_apertura_pendiente",
        farmacia,
        evidencia,
        item: { fuente: "contexto", documentId: null, titulo: linea.trim().slice(0, 200), tipoTarea: null, regulatorio, responsableId: null },
        recomendacion: `${rec(regulatorio)} Esta línea está en el contexto de empresa: dirección la actualiza en Configuración › Contexto.`,
      });
    }
  }
  return out;
}

/** Hechos para el modelo (planeador, domingo): una línea por farmacia que ya opera, para que no pregunte por su apertura. */
export function hechosDeOperacion(cs: Contradiccion[]): string[] {
  const vistas = new Map<string, Contradiccion["evidencia"]>();
  for (const c of cs) vistas.set(c.farmacia, c.evidencia);
  return [...vistas].map(([f, ev]) => `${f} YA OPERA: ${ev.ventas30} ventas en el POS desde el ${ev.primeraVenta} (última ${ev.ultimaVenta}). No preguntes por su apertura como decisión pendiente; lo que siga abierto de su apertura está desactualizado (salvo requisitos regulatorios, que confirma su responsable).`);
}

/**
 * Lee ventas de 30 días y el contexto vigente que la persona puede ver.
 * `veConfidencial` = incluye secciones confidenciales del contexto. Nunca lanza:
 * sin datos, sin contradicciones.
 */
export async function cargarContradicciones(strapi: any, tareas: TareaOp[], hoy: string, veConfidencial: boolean): Promise<Contradiccion[]> {
  try {
    const [{ ventas }, contexto] = await Promise.all([leerVentasPOS(strapi, `${sumarDias(hoy, -30)}T00:00:00.000Z`), contextoVigente(strapi).catch(() => null)]);
    const lineas = contexto ? seccionesPara(contexto.secciones, veConfidencial).flatMap((s) => s.texto.split("\n")).filter((l) => l.trim().length > 3) : [];
    return detectarContradicciones({ ventas, tareas, contexto: lineas, hoy });
  } catch (error: any) {
    strapi.log?.warn?.(`[contradicciones] ${error.message}`);
    return [];
  }
}
