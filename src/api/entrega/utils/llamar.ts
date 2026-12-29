/**
 * Llama a una acción de otro controller como si la pidiera el usuario, con su sesión. Así el
 * agente proactivo reutiliza «Que Lymbika lo consiga», la vista del caso o el perfil sin copiar
 * su lógica ni sus permisos: el controller de destino decide qué ve y qué puede hacer ese usuario
 * (alcance del médico, solo el cirujano marca revisado, etc.).
 */

export type Respuesta = { status: number; body: any; mensaje: string | null };

export async function llamar(strapi: any, uid: string, accion: string, user: { id: number }, params: Record<string, string> = {}, data?: unknown, query: Record<string, string> = {}): Promise<Respuesta> {
  const controller = strapi.controller(uid);
  if (!controller || typeof controller[accion] !== "function") throw new Error(`[llamar] ${uid}.${accion} no existe`);
  const r: Respuesta = { status: 200, body: undefined, mensaje: null };
  const corta = (status: number) => (mensaje?: string) => {
    r.status = status;
    r.mensaje = typeof mensaje === "string" ? mensaje : null;
    r.body = { error: { status, message: r.mensaje } };
    return r.body;
  };
  const ctx: any = {
    state: { user },
    params,
    query,
    request: { body: data === undefined ? {} : { data }, query },
    get body() {
      return r.body;
    },
    set body(v) {
      r.body = v;
    },
    get status() {
      return r.status;
    },
    set status(v) {
      r.status = v;
    },
    // Cabeceras: la respuesta interna no sale a ningún navegador.
    set: () => {},
    unauthorized: corta(401),
    forbidden: corta(403),
    notFound: corta(404),
    badRequest: corta(400),
    conflict: corta(409),
    serviceUnavailable: corta(503),
    throw: (status: number, mensaje?: string) => {
      corta(status)(mensaje);
      throw Object.assign(new Error(mensaje ?? "error"), { status });
    },
  };
  await controller[accion](ctx);
  return r;
}
