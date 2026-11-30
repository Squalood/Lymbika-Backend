/**
 * Escalamiento y alertas (encargo LOS, punto 8):
 * - bloqueo operativo → la tarea queda bloqueada y control recibe una tarea;
 * - decisión clínica → dirección médica;
 * - precio, contrato o gasto extraordinario → dirección;
 * - urgencia clínica → alerta inmediata a dirección médica, sin esperar
 *   aprobación ni horario.
 *
 * Las alertas solo llevan folio y la fuente; nunca síntomas ni texto del
 * paciente (regla 12). La valoración es de un humano.
 */

import { hoyLocal } from "../../case/utils/fechas";
import { entregar } from "./entregar";
import { cargarEquipo, type Miembro } from "./equipo";
import { contextoDeAsignacion, crearTareaServidor } from "./tareas";

export type TipoEscalamiento = "operativo" | "clinico" | "direccion" | "urgencia";

const porNivel = (equipo: Miembro[], nivel: string) => equipo.filter((m) => m.nivel === nivel);
const porArea = (equipo: Miembro[], area: string) => equipo.filter((m) => m.areas.includes(area as any));

async function folioDe(strapi: any, casoDocumentId: string | null | undefined) {
  if (!casoDocumentId) return null;
  const c = await strapi.db.query("api::case.case").findOne({ where: { documentId: casoDocumentId }, select: ["caseNumber"] });
  return c?.caseNumber ?? null;
}

export async function alertarUrgencia(strapi: any, datos: { casoDocumentId?: string | null; fuente: string; marca?: string }) {
  const ahora = new Date();
  const hoy = hoyLocal(ahora);
  const equipo = await cargarEquipo(strapi);
  const destinos = porNivel(equipo, "direccion_medica");
  const folio = (await folioDe(strapi, datos.casoDocumentId)) ?? "sin folio";
  const marca = datos.marca ?? String(ahora.getTime());
  const reporte = {
    titulo: `URGENCIA CLÍNICA: revisar ${folio} de inmediato`,
    items: [
      {
        texto: `Posible urgencia clínica en ${folio} (detectada en ${datos.fuente}). Revisar el caso y contactar al paciente.`,
        folio,
        caso: datos.casoDocumentId ?? null,
        impacto: 100,
      },
    ],
  };
  const entregas = [];
  for (const m of destinos) {
    entregas.push(await entregar(strapi, m, "alerta", hoy, reporte, `alerta:${datos.casoDocumentId ?? "sin_caso"}:${m.documentId}:${marca}`));
  }
  let tarea = null;
  if (destinos[0]) {
    tarea = await crearTareaServidor(strapi, {
      casoDocumentId: datos.casoDocumentId ?? null,
      titulo: `Urgencia clínica: valorar ${folio}`,
      tipo: "decision_clinica",
      origen: "escalamiento",
      prioridad: "urgente",
      vencimiento: hoy,
      opKey: `urgencia:${datos.casoDocumentId ?? "sin_caso"}:${marca}`,
      responsableFijoId: destinos[0].id,
      minutos: 15,
    });
  } else {
    strapi.log.error(`[operacion] urgencia en ${folio}: no hay nadie con nivel direccion_medica en el equipo`);
  }
  return { folio, notificados: destinos.length, entregas, tarea };
}

export async function escalar(
  strapi: any,
  datos: { tipo: TipoEscalamiento; tareaDocumentId?: string | null; casoDocumentId?: string | null; motivo: string; autorId: number | null; opKey: string },
) {
  if (datos.tipo === "urgencia") return { urgencia: await alertarUrgencia(strapi, { casoDocumentId: datos.casoDocumentId, fuente: "escalamiento", marca: datos.opKey }) };

  const hoy = hoyLocal();
  const ctx = await contextoDeAsignacion(strapi, hoy);
  let casoDocumentId = datos.casoDocumentId ?? null;
  let tituloOrigen = "";
  let responsableOrigen: number | null = null;

  if (datos.tareaDocumentId) {
    const t = await strapi.db.query("api::tarea.tarea").findOne({
      where: { documentId: datos.tareaDocumentId },
      populate: { caso: { select: ["documentId"] }, responsable: { select: ["id"] } },
    });
    if (!t) return { error: "TAREA_NO_ENCONTRADA" };
    casoDocumentId = casoDocumentId ?? t.caso?.documentId ?? null;
    tituloOrigen = t.titulo;
    responsableOrigen = t.responsable?.id ?? null;
    if (datos.tipo === "operativo" && t.estado !== "bloqueada") {
      await strapi.documents("api::tarea.tarea").update({
        documentId: t.documentId,
        data: { estado: "bloqueada", motivo: datos.motivo.slice(0, 2000), bloqueadaDesde: new Date().toISOString() } as any,
      });
    }
  }
  const folio = (await folioDe(strapi, casoDocumentId)) ?? "sin caso";
  const motivo = datos.motivo.slice(0, 300);
  const destino =
    datos.tipo === "operativo"
      ? porArea(ctx.equipo, "control")[0]
      : datos.tipo === "clinico"
        ? porNivel(ctx.equipo, "direccion_medica")[0]
        : porNivel(ctx.equipo, "direccion")[0];
  const tipoTarea = datos.tipo === "operativo" ? "control" : datos.tipo === "clinico" ? "decision_clinica" : "decision_direccion";
  const titulo =
    datos.tipo === "operativo"
      ? `Bloqueo en ${folio}${tituloOrigen ? ` (${tituloOrigen})` : ""}: ${motivo}`
      : datos.tipo === "clinico"
        ? `Decisión clínica en ${folio}: ${motivo}`
        : `Decisión de dirección en ${folio}: ${motivo}`;
  const nueva = await crearTareaServidor(
    strapi,
    {
      casoDocumentId,
      titulo,
      tipo: tipoTarea as any,
      origen: "escalamiento",
      prioridad: "alta",
      vencimiento: hoy,
      opKey: datos.opKey,
      responsableFijoId: destino?.id ?? null,
      autorId: datos.autorId,
      minutos: 15,
    },
    ctx,
  );
  return { tarea: nueva, destino: destino?.nombre ?? null, avisadoResponsable: datos.tipo === "operativo" ? responsableOrigen : null };
}
