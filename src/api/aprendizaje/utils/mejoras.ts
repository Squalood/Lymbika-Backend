/**
 * Rutina «mejoras» (viernes 9:00, dirección y dirección médica): lo que el
 * equipo le enseñó o le pidió al asistente en la semana, para decidir rápido.
 *
 * - Sugerencias de la semana (botón «Sugerir mejora»).
 * - Propuestas rechazadas o editadas, agrupadas por tema.
 * - Preguntas que el agente no supo responder.
 * - Los 3 cambios que más ayudarían, separados en:
 *     «aprobar con un clic»: aprendizaje propuesto que se resuelve con una regla;
 *     «necesita código»: aprendizaje marcado requiereCodigo o sugerencia.
 *
 * Sin datos de pacientes: los aprendizajes ya se validan al guardarse; las
 * sugerencias son texto libre del equipo, así que en el correo (C10) solo van
 * su tipo y su tema, y el texto completo se ve en el panel.
 */

import { hoyLocal, sumarDias } from "../../case/utils/fechas";
import { CAMPOS_USUARIO, nombreDeUsuario } from "../../case/utils/alcance";
import { enCorreo } from "../../operacion/utils/modo-correo";
import type { Item, Reporte } from "../../operacion/utils/rutinas";
import { ETIQUETA_TEMA, TEMAS, type Origen, type Tema } from "./aprendizajes";

export type AprendizajeSemana = {
  documentId: string;
  texto: string;
  origen: Origen;
  tema: Tema;
  estado: "propuesta" | "aprobada" | "retirada";
  requiereCodigo: boolean;
  propuestoPor: string | null;
};
export type SugerenciaSemana = { documentId: string; texto: string; tipo: "idea" | "error" | "otro"; autor: string | null };
export type DatosMejoras = { desde: string; hasta: string; aprendizajes: AprendizajeSemana[]; sugerencias: SugerenciaSemana[] };

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Tema de una sugerencia (texto libre), por palabras clave; si nada cuadra, «otro». */
export function temaDe(texto: string): Tema {
  const t = sinAcentos(texto);
  const reglas: Array<[Tema, RegExp]> = [
    ["whatsapp", /whats|mensaje|wa\.me/],
    ["citas", /\bcita|agenda|horario|doctoralia/],
    ["cotizaciones", /cotiza|precio|paquete|tarifa/],
    ["estudios", /estudio|laboratorio|resultado/],
    ["reportes", /reporte|resumen|correo|grafica/],
    ["tareas", /tarea|pendiente|vencid/],
    ["casos", /\bcaso|paciente|expediente|folio/],
    ["equipo", /equipo|turno|jornada|rutina/],
  ];
  return reglas.find(([, r]) => r.test(t))?.[0] ?? "otro";
}

const corto = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Carga lo de los últimos 7 días (hasta hoy, hora de Ciudad Juárez). */
export async function cargarMejoras(strapi: any, ahora: Date): Promise<DatosMejoras> {
  const hasta = hoyLocal(ahora);
  const desde = sumarDias(hasta, -6);
  const desdeIso = new Date(ahora.getTime() - 7 * 24 * 3600 * 1000).toISOString();
  const [aprendizajes, sugerencias] = await Promise.all([
    strapi.db.query("api::aprendizaje.aprendizaje").findMany({
      where: { createdAt: { $gte: desdeIso } },
      select: ["documentId", "texto", "origen", "tema", "estado", "requiereCodigo"],
      populate: { propuestoPor: { select: CAMPOS_USUARIO } },
      orderBy: [{ createdAt: "desc" }],
      limit: 500,
    }),
    strapi.db.query("api::sugerencia.sugerencia").findMany({
      where: { createdAt: { $gte: desdeIso } },
      select: ["documentId", "texto", "tipo"],
      populate: { autor: { select: CAMPOS_USUARIO } },
      orderBy: [{ createdAt: "desc" }],
      limit: 500,
    }),
  ]);
  return {
    desde,
    hasta,
    aprendizajes: aprendizajes.map((a: any) => ({
      documentId: a.documentId,
      texto: String(a.texto ?? ""),
      origen: a.origen,
      tema: (TEMAS as readonly string[]).includes(a.tema) ? a.tema : "otro",
      estado: a.estado,
      requiereCodigo: Boolean(a.requiereCodigo),
      propuestoPor: a.propuestoPor ? nombreDeUsuario(a.propuestoPor) : null,
    })),
    sugerencias: sugerencias.map((s: any) => ({
      documentId: s.documentId,
      texto: String(s.texto ?? ""),
      tipo: s.tipo ?? "idea",
      autor: s.autor ? nombreDeUsuario(s.autor) : null,
    })),
  };
}

type Candidato = {
  tipo: "aprendizaje" | "codigo";
  texto: string;
  tema: Tema;
  impacto: number;
  documentId: string;
  fuente: "aprendizaje" | "sugerencia";
};

/**
 * El resumen. null si la semana no trajo nada (no se manda un correo vacío).
 * Ranking de los 3 cambios: cuántas señales de la semana caen en el mismo
 * tema (rechazos, correcciones, preguntas sin respuesta y sugerencias pesan
 * igual), más un extra a los errores reportados y a las preguntas sin
 * respuesta, que son trabajo que hoy no sale.
 */
export function resumenMejoras(d: DatosMejoras): Reporte | null {
  const vivos = d.aprendizajes.filter((a) => a.estado !== "retirada");
  if (!vivos.length && !d.sugerencias.length) return null;
  const correo = enCorreo();

  const senalesPorTema: Record<string, number> = {};
  const contar = (t: Tema) => (senalesPorTema[t] = (senalesPorTema[t] ?? 0) + 1);
  for (const a of vivos) contar(a.tema);
  const sugerencias = d.sugerencias.map((s) => ({ ...s, tema: temaDe(s.texto) }));
  for (const s of sugerencias) contar(s.tema);

  const rechazos = vivos.filter((a) => a.origen === "rechazo");
  const rechazosPorTema: Record<string, string[]> = {};
  for (const a of rechazos) (rechazosPorTema[ETIQUETA_TEMA[a.tema]] ??= []).push(a.texto);
  const preguntas = vivos.filter((a) => a.origen === "pregunta_sin_respuesta");

  const candidatos: Candidato[] = [
    ...vivos
      .filter((a) => a.estado === "propuesta")
      .map((a) => ({
        tipo: a.requiereCodigo ? ("codigo" as const) : ("aprendizaje" as const),
        texto: a.texto,
        tema: a.tema,
        impacto: 50 + 10 * (senalesPorTema[a.tema] ?? 1) + (a.origen === "pregunta_sin_respuesta" ? 5 : 0),
        documentId: a.documentId,
        fuente: "aprendizaje" as const,
      })),
    ...sugerencias.map((s) => ({
      tipo: "codigo" as const,
      texto: correo ? `${s.tipo === "error" ? "Falla reportada" : "Sugerencia"} sobre ${ETIQUETA_TEMA[s.tema].toLowerCase()}` : corto(s.texto),
      tema: s.tema,
      impacto: 50 + 10 * (senalesPorTema[s.tema] ?? 1) + (s.tipo === "error" ? 5 : 0),
      documentId: s.documentId,
      fuente: "sugerencia" as const,
    })),
  ].sort((a, b) => b.impacto - a.impacto);
  const top = candidatos.slice(0, 3);

  const items: Item[] = top.map((c) => ({
    texto: `${c.tipo === "aprendizaje" ? "Aprobar con un clic" : "Necesita código"} · ${ETIQUETA_TEMA[c.tema]}: ${corto(c.texto)}`,
    impacto: c.impacto,
    siguientePaso:
      c.tipo === "aprendizaje"
        ? "Apruébalo en Configuración › Aprendizajes."
        : c.fuente === "aprendizaje"
          ? "No se arregla con una regla: pásalo como mejora del sistema."
          : "Revisa la sugerencia y decide si entra como siguiente mejora.",
  }));

  const temas = Object.entries(rechazosPorTema).map(([t, l]) => `${t} (${l.length})`);
  const notas = [
    `Semana del ${d.desde} al ${d.hasta}.`,
    `Sugerencias de la semana: ${d.sugerencias.length}.`,
    `Propuestas rechazadas o editadas: ${rechazos.length}${temas.length ? ` · ${temas.join(", ")}` : ""}.`,
    `Preguntas que no supe responder: ${preguntas.length}.`,
  ];
  const resto = candidatos.length - top.length;
  if (resto > 0) notas.push(`Hay ${resto} cambio(s) más en Configuración › Aprendizajes.`);

  return {
    titulo: "Mejoras del asistente de la semana",
    items,
    notas,
    datos: {
      semana: { desde: d.desde, hasta: d.hasta },
      sugerencias: correo ? sugerencias.length : sugerencias.map((s) => ({ texto: corto(s.texto, 300), tipo: s.tipo, tema: s.tema, autor: s.autor })),
      rechazosPorTema: correo ? Object.fromEntries(Object.entries(rechazosPorTema).map(([t, l]) => [t, l.length])) : rechazosPorTema,
      preguntasSinRespuesta: preguntas.map((p) => p.texto),
      top3: top.map((c) => ({ tipo: c.tipo, tema: c.tema, texto: c.texto, documentId: c.documentId, fuente: c.fuente })),
      aprobarConUnClic: candidatos.filter((c) => c.tipo === "aprendizaje").map((c) => ({ documentId: c.documentId, texto: c.texto, tema: c.tema })),
      necesitanCodigo: candidatos.filter((c) => c.tipo === "codigo").map((c) => ({ documentId: c.documentId, texto: c.texto, tema: c.tema, fuente: c.fuente })),
    },
  };
}
