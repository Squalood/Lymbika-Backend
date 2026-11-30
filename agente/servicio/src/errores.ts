/**
 * Errores tipados del contrato común (agente/docs/MCP_TOOLS.md). El modelo y el
 * dashboard reciben siempre `{ status, data, error: { code, message } }`, nunca
 * una traza. NOT_FOUND cubre también "no autorizado a verlo": no se revela si
 * existe un caso ajeno.
 */

export type CodigoError =
  | "VALIDATION"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "AMBIGUOUS"
  | "CONFLICT"
  | "APPROVAL_REQUIRED"
  | "STALE_DATA"
  | "EXPIRED"
  | "UNAVAILABLE"
  | "UNKNOWN_EFFECT";

export class ErrorDeNegocio extends Error {
  constructor(
    public readonly code: CodigoError,
    message: string,
    public readonly detalle?: unknown,
  ) {
    super(message);
  }
}

export type Resultado<T> =
  | { status: "executed" | "proposed" | "found"; data: T; error: null }
  | { status: "failed"; data: null; error: { code: CodigoError; message: string; detalle?: unknown } };

export function exito<T>(data: T, status: "executed" | "proposed" | "found" = "found"): Resultado<T> {
  return { status, data, error: null };
}

export function fallo(error: unknown): Resultado<never> {
  if (error instanceof ErrorDeNegocio) {
    return { status: "failed", data: null, error: { code: error.code, message: error.message, detalle: error.detalle } };
  }
  return { status: "failed", data: null, error: { code: "UNAVAILABLE", message: "Error interno del servicio." } };
}
