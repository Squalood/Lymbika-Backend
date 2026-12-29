/**
 * Completa la cita aunque la cree o la edite el equipo en el admin: folio, token del paciente y
 * fechas de confirmación o cancelación según el estado. Nunca cambia el estado por su cuenta.
 */
import crypto from "node:crypto";
import { siguienteFolio } from "../../utils/agendador";
import { soltarCaso } from "../../utils/caso-ligado";

/** Token del pase de cita: 24 bytes en base64url = 32 caracteres (mismo formato que "Mi caso"). */
export function generarTokenCita() {
  return crypto.randomBytes(24).toString("base64url");
}

async function folioNuevo() {
  const anio = Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez", year: "numeric" }).format(new Date())
  );
  const ultimo = await strapi.db.query("api::cita.cita").findOne({
    where: { folio: { $startsWith: `CITA-${anio}-` } },
    orderBy: { folio: "desc" },
    select: ["folio"],
  });
  return siguienteFolio(ultimo?.folio ?? null, anio);
}

/** Marca cuándo se confirmó o canceló, si el equipo solo cambió el estado. */
function fechasPorEstado(data: any) {
  const ahora = new Date().toISOString();
  if (data.estado === "confirmada" && !data.confirmadaEn) data.confirmadaEn = ahora;
  if (data.estado === "cancelada") {
    if (!data.canceladaEn) data.canceladaEn = ahora;
    if (!data.canceladaPor) data.canceladaPor = "equipo";
  }
}

export default {
  async beforeCreate(event) {
    const data = event.params.data;
    if (!data.folio) data.folio = await folioNuevo();
    if (!data.token) data.token = generarTokenCita();
    if (!data.origen) data.origen = "panel";
    fechasPorEstado(data);
  },

  async beforeUpdate(event) {
    fechasPorEstado(event.params.data ?? {});
  },

  async afterUpdate(event) {
    if (event.params.data?.estado === "cancelada" && event.result?.documentId) await soltarCaso(strapi, event.result.documentId);
  },
};
