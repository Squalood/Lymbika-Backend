import {
  enlacePaciente,
  generarToken,
  siguienteNumeroDeCaso,
} from "../../utils/identidad-caso";
import { alertarUrgencia } from "../../../operacion/utils/alertas";
import { cancelarCitasDelCaso } from "../../../cita/utils/caso-ligado";
import { etapaPorCirugiaRealizada, hoyJuarez } from "../../utils/etapa-cirugia";

/**
 * Completa la identidad de un caso creado desde el panel de Strapi, donde el
 * coordinador no ve el token ni escribe el número. El intake del paciente ya
 * los manda resueltos y aquí no se tocan.
 *
 * Además registra en `actividad` cada cambio de etapa (`estado`) y de estado
 * del contacto (`estadoContacto`: agendado, esperando respuesta, declinó,
 * escalado), venga del dashboard, del panel o del agente: los avances de etapa
 * del resumen semanal se miden con esa bitácora. Nunca lanza: si la bitácora
 * falla, el cambio del caso ya quedó guardado y solo se registra el error.
 */
export default {
  async beforeCreate(event) {
    const data = event.params.data;
    if (!data.accessToken) data.accessToken = generarToken();
    if (!data.patientLink) data.patientLink = enlacePaciente(data.accessToken);
    if (!data.caseNumber) data.caseNumber = await siguienteNumeroDeCaso(strapi);
    if (!data.source) data.source = "coordinacion";
    if (data.quotePresented === true && !data.cotizacionPresentadaEn) data.cotizacionPresentadaEn = new Date().toISOString();
  },

  // ── Urgencia clínica (encargo LOS 8): alerta inmediata a dirección médica ──
  // Sin esperar el brief ni aprobación. Solo folio y fuente; nunca lanza.
  async afterCreate(event) {
    const caso = event.result;
    if (!caso?.emergencyFlag || !caso.documentId) return;
    try {
      await alertarUrgencia(strapi, { casoDocumentId: caso.documentId, fuente: caso.source ?? "alta de caso", marca: "alta" });
    } catch (error) {
      strapi.log.error(`[case.urgencia] ${caso.caseNumber}: no se pudo alertar: ${error.message}`);
    }
  },

  // ── Bitácora de cambios de etapa y de contacto ───────────────────────────
  // Solo si el update toca `estado` o `estadoContacto`: se guarda lo anterior
  // en `event.state` (Strapi la comparte entre before y after del mismo evento).
  async beforeUpdate(event) {
    const data = event.params?.data;
    await marcarCotizacionPresentada(event);
    await avanzarPorCirugiaRealizada(event);
    if (!data || !("estado" in data || "estadoContacto" in data)) return;
    try {
      const anterior = await strapi.db.query("api::case.case").findOne({
        where: event.params.where,
        select: ["id", "estado", "estadoContacto"],
      });
      event.state = {
        ...("estado" in data ? { estadoAnterior: anterior?.estado ?? null } : {}),
        ...("estadoContacto" in data ? { contactoAnterior: anterior?.estadoContacto ?? null } : {}),
      };
    } catch (error) {
      strapi.log.error(`[case.etapa] no se pudo leer el estado anterior: ${error.message}`);
    }
  },

  async afterUpdate(event) {
    await registrarCambioDeContacto(event);
    const cambio = event.params?.data ?? {};
    if (event.result?.documentId && (cambio.estadoContacto === "declino" || cambio.estado === "closed_lost")) {
      await cancelarCitasDelCaso(strapi, event.result.documentId, cambio.estadoContacto === "declino");
    }
    const de = event.state?.estadoAnterior;
    const caso = event.result;
    if (de === undefined || !caso?.documentId || !caso.estado || caso.estado === de) return;
    try {
      // El autor sale de la petición en curso (JWT del dashboard o del agente);
      // desde el panel de admin no hay usuario de users-permissions y queda null.
      const autorId = strapi.requestContext.get()?.state?.user?.id ?? null;
      const marca = new Date(caso.updatedAt ?? Date.now()).getTime();
      await strapi.service("api::actividad.actividad").registrar({
        casoDocumentId: caso.documentId,
        autorId,
        tipo: "cambio_etapa",
        texto: `Etapa: ${de ?? "sin etapa"} → ${caso.estado}`,
        cambios: { estado: { de, a: caso.estado } },
        opKey: `etapa:${caso.documentId}:${marca}:${caso.estado}`,
      });
    } catch (error) {
      strapi.log.error(`[case.etapa] ${caso.caseNumber}: no se registró el cambio de etapa: ${error.message}`);
    }
  },
};

const ESTADOS_CONTACTO: Record<string, string> = {
  agendado: "agendado",
  esperando_respuesta: "esperando respuesta",
  declino: "declinó",
  escalado: "escalado",
};

/** "Contacto: esperando respuesta → agendado" en la bitácora; nunca lanza. */
async function registrarCambioDeContacto(event) {
  const de = event.state?.contactoAnterior;
  const caso = event.result;
  if (de === undefined || !caso?.documentId || (caso.estadoContacto ?? null) === de) return;
  try {
    const autorId = strapi.requestContext.get()?.state?.user?.id ?? null;
    const marca = new Date(caso.updatedAt ?? Date.now()).getTime();
    const a = caso.estadoContacto ?? null;
    await strapi.service("api::actividad.actividad").registrar({
      casoDocumentId: caso.documentId,
      autorId,
      tipo: "sistema",
      texto: `Contacto: ${de ? ESTADOS_CONTACTO[de] ?? de : "sin estado"} → ${a ? ESTADOS_CONTACTO[a] ?? a : "sin estado"}`,
      cambios: { estadoContacto: { de, a } },
      opKey: `contacto:${caso.documentId}:${marca}:${a ?? "nulo"}`,
    });
  } catch (error) {
    strapi.log.error(`[case.contacto] ${caso.caseNumber}: no se registró el cambio de contacto: ${error.message}`);
  }
}

/**
 * `cotizacionPresentadaEn` (25-dic-2026): cuándo se le presentó la cotización al paciente.
 * De ahí cuenta el seguimiento automático (deteccion.ts). Solo se marca cuando
 * `quotePresented` pasa de no a sí: un formulario que vuelve a mandar `true` no la mueve,
 * y los casos que ya estaban presentados antes de este campo se quedan sin fecha (no
 * generan seguimientos atrasados). Si se desmarca, se borra. Nunca lanza.
 */
async function marcarCotizacionPresentada(event) {
  const data = event.params?.data;
  if (!data || !("quotePresented" in data) || "cotizacionPresentadaEn" in data) return;
  try {
    if (data.quotePresented !== true) {
      data.cotizacionPresentadaEn = null;
      return;
    }
    const anterior = await strapi.db.query("api::case.case").findOne({ where: event.params.where, select: ["quotePresented"] });
    if (anterior && !anterior.quotePresented) data.cotizacionPresentadaEn = new Date().toISOString();
  } catch (error) {
    strapi.log.error(`[case.cotizacion] no se pudo marcar la fecha de la cotización: ${error.message}`);
  }
}

/** Aplica `etapaPorCirugiaRealizada` en el update; nunca lanza. */
async function avanzarPorCirugiaRealizada(event) {
  const data = event.params?.data;
  if (!data || !data.cirugiaRealizadaEn || "estado" in data) return;
  try {
    const anterior = await strapi.db.query("api::case.case").findOne({ where: event.params.where, select: ["estado", "cirugiaRealizadaEn"] });
    const etapa = etapaPorCirugiaRealizada({
      nueva: String(data.cirugiaRealizadaEn),
      anterior: anterior?.cirugiaRealizadaEn ?? null,
      estado: anterior?.estado ?? null,
      trajoEstado: false,
      hoy: hoyJuarez(),
    });
    if (etapa) data.estado = etapa;
  } catch (error) {
    strapi.log.error(`[case.cirugia] no se pudo avanzar la etapa por cirugía realizada: ${error.message}`);
  }
}
