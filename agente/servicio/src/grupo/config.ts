/**
 * Configuración del agente en el grupo de WhatsApp del equipo ("Lymbika
 * Equipo"). Todo por variables de entorno y apagado por defecto: si falta
 * cualquiera de las obligatorias, `leerConfigGrupo` devuelve null y el
 * servicio no expone el webhook, no publica nada y no programa el resumen.
 *
 * Obligatorias (sin ellas no hace nada):
 *   WHATSAPP_TOKEN            token del sistema con whatsapp_business_messaging
 *   WHATSAPP_PHONE_NUMBER_ID  número del negocio en Cloud API
 *   WHATSAPP_APP_SECRET       secreto de la app de Meta (firma X-Hub-Signature-256)
 *   WHATSAPP_VERIFY_TOKEN     texto del handshake del webhook (lo eliges tú)
 *   GRUPO_WHATSAPP_CLAVE      clave con Strapi (≥ 32), la misma en ambos lados
 * Opcionales:
 *   WHATSAPP_GRUPO_ID         id del grupo (lo da `grupo-whatsapp.ts crear`); sin él solo
 *                             responde el handshake y el script de admin.
 *   WHATSAPP_PLANTILLA_INVITACION / WHATSAPP_PLANTILLA_IDIOMA  plantilla "group invite link" (es_MX)
 *   WHATSAPP_GRAPH_VERSION    v27.0
 *   GRUPO_ASUNTO              "Lymbika Equipo"
 *   GRUPO_NOMBRE_AGENTE       "asistente" (lo que hay que escribir para mencionarlo)
 *   GRUPO_RESUMEN_HORA        "09:00" (hora de Juárez); GRUPO_RESUMEN=0 lo apaga
 *   GRUPO_DIAS_HABILES        "1-5" (lunes a viernes; 1-6 incluye sábado)
 *   GRUPO_MODELO              modelo para leer fotos y PDF (por defecto AGENTE_MODELO)
 *   GRUPO_IA                  "1" deja que el modelo conteste cuando lo mencionan y lea fotos/PDF.
 *                             Apagado por defecto (pedido de dirección, dic-2026: en el grupo
 *                             contesta el equipo; el modelo se equivocaba). Sin él, el grupo
 *                             solo usa reglas: lista numerada, «1 hecho», «hoy: …», «confirmo N».
 *   GRUPO_PM                  "1" enciende el PM del grupo (pm.ts): pendientes numerados,
 *                             revisiones, respuestas «1 hecho» y marcador. Reemplaza al resumen.
 *   GRUPO_PM_HORAS            "09:00,12:30,16:30,18:00" (mañana, mediodía, tarde, cierre)
 */

import { leerHorasPm } from "./pm.ts";

export type ConfigGrupo = {
  token: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  claveStrapi: string;
  grupoId: string | null;
  plantilla: string | null;
  idiomaPlantilla: string;
  versionGraph: string;
  asunto: string;
  nombreAgente: string;
  resumen: { activo: boolean; hora: number; minuto: number; dias: number[] };
  modelo: string;
  /** GRUPO_IA=1: respuestas del modelo y lectura de fotos/PDF. Apagado = solo reglas. */
  ia: boolean;
  /** PM del grupo (pm.ts). Null = apagado. */
  pm: { activo: boolean; horas: Record<"manana" | "mediodia" | "tarde" | "cierre", number>; dias: number[] } | null;
};

const texto = (env: NodeJS.ProcessEnv, nombre: string) => env[nombre]?.trim() || null;

/** "1-5" → [1,2,3,4,5]; "1,3,5" → [1,3,5]. 0 = domingo. Inválido → lunes a viernes. */
export function leerDias(valor: string | null): number[] {
  if (!valor) return [1, 2, 3, 4, 5];
  const rango = /^([0-6])-([0-6])$/.exec(valor);
  if (rango) {
    const [a, b] = [Number(rango[1]), Number(rango[2])];
    return a <= b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [1, 2, 3, 4, 5];
  }
  const lista = valor.split(",").map((s) => Number(s.trim()));
  return lista.length && lista.every((n) => Number.isInteger(n) && n >= 0 && n <= 6) ? [...new Set(lista)] : [1, 2, 3, 4, 5];
}

export function leerConfigGrupo(env: NodeJS.ProcessEnv = process.env): ConfigGrupo | null {
  const token = texto(env, "WHATSAPP_TOKEN");
  const phoneNumberId = texto(env, "WHATSAPP_PHONE_NUMBER_ID");
  const appSecret = texto(env, "WHATSAPP_APP_SECRET");
  const verifyToken = texto(env, "WHATSAPP_VERIFY_TOKEN");
  const claveStrapi = texto(env, "GRUPO_WHATSAPP_CLAVE");
  if (!token || !phoneNumberId || !appSecret || !verifyToken || !claveStrapi) return null;
  if (claveStrapi.length < 32) throw new Error("[grupo] GRUPO_WHATSAPP_CLAVE debe tener al menos 32 caracteres.");
  if (!/^\d+$/.test(phoneNumberId)) throw new Error("[grupo] WHATSAPP_PHONE_NUMBER_ID debe ser numérico.");
  const hora = /^(\d{1,2}):(\d{2})$/.exec(texto(env, "GRUPO_RESUMEN_HORA") ?? "09:00");
  const h = hora ? Number(hora[1]) : 9;
  const m = hora ? Number(hora[2]) : 0;
  return {
    token,
    phoneNumberId,
    appSecret,
    verifyToken,
    claveStrapi,
    grupoId: texto(env, "WHATSAPP_GRUPO_ID"),
    plantilla: texto(env, "WHATSAPP_PLANTILLA_INVITACION"),
    idiomaPlantilla: texto(env, "WHATSAPP_PLANTILLA_IDIOMA") ?? "es_MX",
    versionGraph: texto(env, "WHATSAPP_GRAPH_VERSION") ?? "v27.0",
    asunto: (texto(env, "GRUPO_ASUNTO") ?? "Lymbika Equipo").slice(0, 128),
    nombreAgente: (texto(env, "GRUPO_NOMBRE_AGENTE") ?? "asistente").toLowerCase(),
    resumen: {
      activo: texto(env, "GRUPO_RESUMEN") !== "0",
      hora: h >= 0 && h < 24 ? h : 9,
      minuto: m >= 0 && m < 60 ? m : 0,
      dias: leerDias(texto(env, "GRUPO_DIAS_HABILES")),
    },
    modelo: texto(env, "GRUPO_MODELO") ?? texto(env, "AGENTE_MODELO") ?? "claude-opus-5-5",
    ia: texto(env, "GRUPO_IA") === "1",
    pm: texto(env, "GRUPO_PM") === "1" ? { activo: true, horas: leerHorasPm(texto(env, "GRUPO_PM_HORAS")), dias: leerDias(texto(env, "GRUPO_DIAS_HABILES")) } : null,
  };
}
