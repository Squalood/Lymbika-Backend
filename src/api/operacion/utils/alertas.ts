/**
 * Escalamiento y alertas (encargo LOS, punto 8):
 * - bloqueo operativo → la tarea queda bloqueada y control recibe una tarea;
 * - decisión clínica → dirección médica;
 * - precio, contrato o gasto extraordinario → dirección;
 * - urgencia clínica → alerta inmediata a dirección médica, sin esperar
 *   aprobación ni horario;
 * - contacto de WhatsApp que el asistente no debe resolver solo (síntomas,
 *   queja, precio no autorizado, duda) → responsable del procedimiento con
 *   clave `triage-whatsapp` si está en su horario; si no, su respaldo.
 *
 * Las alertas solo llevan folio y la fuente; nunca síntomas ni texto del
 * paciente (regla 12). La valoración es de un humano.
 */

import { hoyLocal } from "../../case/utils/fechas";
import { entregar } from "./entregar";
import { CAMPOS_MIEMBRO, cargarEquipo, dentroDeHorario, elegirDisponible, type Miembro, coordinacionMedica } from "./equipo";
import { contextoDeAsignacion, crearTareaServidor } from "./tareas";

/**
 * precio (precio, descuento o plan de pago) va a dirección médica, que lleva el
 * modelo de costos con cotizaciones; si no hay nadie ahí, a dirección. direccion
 * queda para contratos y gastos extraordinarios (Dr. Parra, 2-dic-2026).
 */
export type TipoEscalamiento = "operativo" | "clinico" | "precio" | "direccion" | "urgencia" | "contacto";

/** Procedimiento que dice quién atiende los contactos de WhatsApp escalados (admin › Procedimiento › clave). */
export const CLAVE_TRIAGE = "triage-whatsapp";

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
  // La tarea es de quien coordina (delega y da seguimiento); el aviso, también a dirección médica por seguridad.
  const coordinan = coordinacionMedica(equipo);
  const destinos = [...coordinan, ...porNivel(equipo, "direccion_medica")].filter((m, i, l) => l.findIndex((x) => x.id === m.id) === i);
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
  if (coordinan[0]) {
    tarea = await crearTareaServidor(strapi, {
      casoDocumentId: datos.casoDocumentId ?? null,
      titulo: `Urgencia clínica: valorar ${folio}`,
      tipo: "decision_clinica",
      origen: "escalamiento",
      prioridad: "urgente",
      vencimiento: hoy,
      opKey: `urgencia:${datos.casoDocumentId ?? "sin_caso"}:${marca}`,
      responsableFijoId: coordinan[0].id,
      minutos: 15,
    });
  } else {
    strapi.log.error(`[operacion] urgencia en ${folio}: no hay nadie en coordinación ni dirección médica`);
  }
  return { folio, notificados: destinos.length, entregas, tarea };
}

/**
 * Contacto de WhatsApp que necesita a una persona. El destino sale del
 * procedimiento `triage-whatsapp` (responsable si está en su horario; si no,
 * respaldo). Sin procedimiento, quien tenga el área "agenda" y esté en horario.
 * Quien no tiene jornada capturada cuenta como disponible: mejor avisarle que
 * dejar el contacto sin nadie. Marca el caso como "escalado".
 *
 * El motivo es corto y sin texto clínico del paciente (regla 12): "pregunta por
 * síntomas", "queja", "precio no autorizado"…
 */
export async function escalarContacto(
  strapi: any,
  datos: { casoDocumentId?: string | null; motivo: string; autorId: number | null; opKey: string; ahora?: Date },
) {
  const ahora = datos.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  const ctx = await contextoDeAsignacion(strapi, hoy);
  const proc = await strapi.db.query("api::procedimiento.procedimiento").findOne({
    where: { clave: CLAVE_TRIAGE, activo: { $ne: false } },
    populate: { responsable: { select: CAMPOS_MIEMBRO }, respaldo: { select: CAMPOS_MIEMBRO } },
  });
  const delProcedimiento = [proc?.responsable, proc?.respaldo].filter(Boolean);
  const destino = delProcedimiento.length
    ? elegirDisponible(delProcedimiento, ahora)
    : (() => {
        const area = porArea(ctx.equipo, "agenda");
        const m = area.find((x) => dentroDeHorario(x, ahora)) ?? area[0];
        return m ? { id: m.id, nombre: m.nombre, whatsapp: m.whatsapp, disponible: dentroDeHorario(m, ahora) } : null;
      })();

  const folio = await folioDe(strapi, datos.casoDocumentId);
  const motivo = datos.motivo.slice(0, 200);
  const tarea = await crearTareaServidor(
    strapi,
    {
      casoDocumentId: datos.casoDocumentId ?? null,
      titulo: `WhatsApp: atender contacto${folio ? ` ${folio}` : ""}: ${motivo}`,
      tipo: "agenda",
      origen: "whatsapp",
      prioridad: "alta",
      vencimiento: hoy,
      opKey: datos.opKey,
      responsableFijoId: destino?.id ?? null,
      autorId: datos.autorId,
      minutos: 15,
    },
    ctx,
  );
  if (datos.casoDocumentId) {
    await strapi.documents("api::case.case").update({ documentId: datos.casoDocumentId, data: { estadoContacto: "escalado" } as any });
  }
  if (!destino) strapi.log.error(`[operacion] contacto escalado${folio ? ` ${folio}` : ""}: no hay responsable de ${CLAVE_TRIAGE} ni nadie con área agenda`);
  return { tarea, destino: destino ? { nombre: destino.nombre, whatsapp: destino.whatsapp, disponible: destino.disponible } : null, folio };
}

export async function escalar(
  strapi: any,
  datos: { tipo: TipoEscalamiento; tareaDocumentId?: string | null; casoDocumentId?: string | null; motivo: string; autorId: number | null; opKey: string },
) {
  if (datos.tipo === "urgencia") return { urgencia: await alertarUrgencia(strapi, { casoDocumentId: datos.casoDocumentId, fuente: "escalamiento", marca: datos.opKey }) };
  if (datos.tipo === "contacto") return { contacto: await escalarContacto(strapi, datos) };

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
        ? coordinacionMedica(ctx.equipo)[0]
        : datos.tipo === "precio"
          ? (porNivel(ctx.equipo, "direccion_medica")[0] ?? porNivel(ctx.equipo, "direccion")[0])
          : porNivel(ctx.equipo, "direccion")[0];
  const tipoTarea = datos.tipo === "operativo" ? "control" : datos.tipo === "clinico" ? "decision_clinica" : "decision_direccion";
  const titulo =
    datos.tipo === "operativo"
      ? `Bloqueo en ${folio}${tituloOrigen ? ` (${tituloOrigen})` : ""}: ${motivo}`
      : datos.tipo === "clinico"
        ? `Decisión clínica en ${folio}: ${motivo}`
        : datos.tipo === "precio"
          ? `Decisión de precio en ${folio}: ${motivo}`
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
