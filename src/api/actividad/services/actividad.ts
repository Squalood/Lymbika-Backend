/**
 * actividad service
 *
 * `registrar` es la única puerta de escritura de la bitácora: la usan el
 * controller (equipo y servicio del agente, con el JWT del usuario) y el
 * lifecycle de `case` (cambios de etapa). Idempotente por `opKey`, igual que
 * `stock-operation`: repetir la misma operación devuelve el registro existente;
 * reusar la clave con otro contenido es un conflicto, no un segundo registro.
 */

import { factories } from "@strapi/strapi";
import { CAMPOS_USUARIO, miembro } from "../../case/utils/alcance";

const UID = "api::actividad.actividad";

export type DatosActividad = {
  /** null: registro del día sin caso (p. ej. mensajes de una campaña) o evento de configuración. */
  casoDocumentId: string | null;
  autorId: number | null;
  tipo: "nota" | "cambio_etapa" | "captura" | "resumen" | "sistema";
  texto?: string | null;
  cambios?: unknown;
  opKey: string;
  fecha?: Date;
  /** Registro diario del equipo (operacion/utils/registros.ts). */
  tipoRegistro?: string;
  datos?: Record<string, unknown>;
  cantidad?: number;
  dia?: string;
};

export class ConflictoOpKey extends Error {
  constructor() {
    super("La clave de operación ya se usó con otro contenido.");
  }
}

const POPULATE = {
  caso: { select: ["documentId", "caseNumber"] },
  autor: { select: CAMPOS_USUARIO },
};

export function dtoActividad(fila) {
  if (!fila) return null;
  return {
    documentId: fila.documentId,
    tipo: fila.tipo,
    texto: fila.texto ?? null,
    cambios: fila.cambios ?? null,
    fecha: fila.fecha,
    opKey: fila.opKey,
    caso: fila.caso ? { documentId: fila.caso.documentId, caseNumber: fila.caso.caseNumber } : null,
    autor: miembro(fila.autor),
  };
}

function mismoContenido(fila, datos: DatosActividad) {
  return (
    (fila.caso?.documentId ?? null) === (datos.casoDocumentId ?? null) &&
    fila.tipo === datos.tipo &&
    (fila.texto ?? null) === (datos.texto ?? null) &&
    (fila.autor?.id ?? null) === (datos.autorId ?? null)
  );
}

export default factories.createCoreService(UID, ({ strapi }) => ({
  async porOpKey(opKey: string) {
    return strapi.db.query(UID).findOne({ where: { opKey }, populate: POPULATE });
  },

  /** Devuelve `{ actividad, duplicado }`; lanza ConflictoOpKey si la clave ya existe con otro contenido. */
  async registrar(datos: DatosActividad) {
    const previa = await this.porOpKey(datos.opKey);
    if (previa) {
      if (!mismoContenido(previa, datos)) throw new ConflictoOpKey();
      return { actividad: dtoActividad(previa), duplicado: true };
    }

    try {
      const creada = await strapi.documents(UID).create({
        data: {
          caso: datos.casoDocumentId,
          autor: datos.autorId ?? null,
          tipo: datos.tipo,
          texto: datos.texto ?? null,
          cambios: (datos.cambios ?? null) as any,
          opKey: datos.opKey,
          fecha: (datos.fecha ?? new Date()).toISOString(),
          ...(datos.tipoRegistro
            ? { tipoRegistro: datos.tipoRegistro, datos: (datos.datos ?? {}) as any, cantidad: datos.cantidad ?? 1, dia: datos.dia ?? null }
            : {}),
        } as any,
      });
      const fila = await strapi.db.query(UID).findOne({ where: { id: creada.id }, populate: POPULATE });
      return { actividad: dtoActividad(fila), duplicado: false };
    } catch (error) {
      // Dos reintentos simultáneos: el índice único deja pasar a uno; el otro
      // relee y responde como duplicado.
      const ganadora = await this.porOpKey(datos.opKey);
      if (ganadora) {
        if (!mismoContenido(ganadora, datos)) throw new ConflictoOpKey();
        return { actividad: dtoActividad(ganadora), duplicado: true };
      }
      throw error;
    }
  },
}));
