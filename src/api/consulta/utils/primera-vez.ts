/**
 * Primera vez del médico y paciente de EJEMPLO (26-dic-2026, Dr. Parra: «prueba con un paciente
 * de ejemplo marcado como EJEMPLO, que no cuenta en reportes ni avisa al equipo»; «guarda el
 * avance por cuenta, no solo en el navegador»). Campos nuevos, autorizados por el Dr. Parra:
 * `user.primeraVezMedico` (json privado) y `consulta.esEjemplo` (booleano, por omisión falso).
 *
 * Reglas puras; el controller las aplica:
 * - Una consulta de ejemplo nunca lleva caso ni teléfono, y su paciente siempre dice EJEMPLO.
 * - No sale a nadie: sin pedido a farmacia, seguimiento, referencia ni «Coordinar».
 * - No cuenta: fuera de panorama, puntos, resumen de su práctica, su día y sus frecuentes.
 */

export const PACIENTE_EJEMPLO = "EJEMPLO · Paciente de prueba";
export const NO_SALE_DE_EJEMPLO = "Es una consulta de EJEMPLO: no se manda a la farmacia ni al equipo.";

/** Filtro de Strapi para dejar fuera las de ejemplo (las de antes de este campo quedan en null). */
export const SIN_EJEMPLO = { $or: [{ esEjemplo: false }, { esEjemplo: { $null: true } }] };

/** Lo que se guarda al abrir el ejemplo: nombre fijo, sin teléfono ni caso. */
export function datosDeEjemplo(): Record<string, unknown> {
  return { esEjemplo: true, pacienteNombre: PACIENTE_EJEMPLO, pacienteTelefono: null, caso: null };
}

/** Al editar un ejemplo se quitan caso y teléfono, y el nombre sigue diciendo EJEMPLO. */
export function limpiarEdicionDeEjemplo(datos: Record<string, unknown>): Record<string, unknown> {
  const out = { ...datos };
  delete out.caso;
  delete out.esEjemplo;
  if ("pacienteTelefono" in out) out.pacienteTelefono = null;
  if ("pacienteNombre" in out) {
    const n = typeof out.pacienteNombre === "string" ? out.pacienteNombre.trim() : "";
    out.pacienteNombre = /^EJEMPLO\b/i.test(n) ? n : n ? `EJEMPLO · ${n}`.slice(0, 120) : PACIENTE_EJEMPLO;
  }
  return out;
}

/** ¿Ya lo probó? Escribió algo clínico, una receta o un documento en el ejemplo. */
export function ejemploProbado(c: { motivo?: string | null; diagnostico?: string | null; plan?: string | null; receta?: unknown; documentos?: unknown } | null): boolean {
  if (!c) return false;
  const lleno = (v: unknown) => (typeof v === "string" ? v.trim().length > 0 : Array.isArray(v) && v.length > 0);
  return [c.motivo, c.diagnostico, c.plan, c.receta, c.documentos].some(lleno);
}

export type PrimeraVez = { saltada: boolean; saltadaEn: string | null };

/** Lo guardado en `user.primeraVezMedico`, tolerante a vacío o basura. */
export function leerPrimeraVez(v: unknown): PrimeraVez {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return { saltada: o.saltada === true, saltadaEn: typeof o.saltadaEn === "string" ? o.saltadaEn : null };
}

/** Solo `saltada` (sí/no) viene del médico; la fecha la pone el servidor. */
export function cambiarPrimeraVez(antes: unknown, body: unknown, ahora: Date): PrimeraVez | null {
  const b = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  if (typeof b.saltada !== "boolean") return null;
  const previo = leerPrimeraVez(antes);
  return { saltada: b.saltada, saltadaEn: b.saltada ? (previo.saltadaEn ?? ahora.toISOString()) : null };
}

/** Filtro: la hoja en blanco que espera al siguiente paciente (30-dic-2026) no es una consulta. */
export const NO_EN_BLANCO = {
  $or: [{ estado: "cerrada" }, { pacienteNombre: { $notNull: true } }, { motivo: { $notNull: true } }, { diagnostico: { $notNull: true } }, { pedidoEstado: { $ne: "sin_pedido" } }],
};
