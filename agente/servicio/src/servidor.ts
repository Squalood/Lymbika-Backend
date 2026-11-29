/**
 * Servidor HTTP del asistente (node:http, sin framework).
 *
 * Pensado para que lo llame el Server Action del dashboard, del lado servidor,
 * con el JWT del usuario en `Authorization: Bearer`. No expone CORS: el
 * navegador no habla directo con este servicio.
 *
 *   GET  /salud                 → { ok: true }
 *   POST /chat                  → { mensaje, sesionId?, aprobar?: string[] }
 *                                 ← { respuesta, sesionId, propuestas[], costoUsd }
 *   POST /propuestas/aplicar    → { token }   (botón Aprobar; funciona sin IA)
 *
 * La identidad sale del JWT (GET /users/me en Strapi). `aprobar` lo manda la
 * interfaz cuando el usuario pulsa el botón de una propuesta; el modelo no
 * puede producirlo.
 */

import http from "node:http";
import { z } from "zod";
import { conversar } from "./agente.ts";
import { leerConfig, type Config } from "./config.ts";
import { resolverUsuario, type Contexto } from "./contexto.ts";
import { ErrorDeNegocio, fallo } from "./errores.ts";
import { AlmacenPropuestas, aplicarPropuestaFirmada } from "./servicios/propuestas.ts";

const MAX_CUERPO = 32 * 1024;
const VENTANA_MS = 60_000;
const MAX_POR_VENTANA = 20;

const esquemaChat = z
  .object({
    mensaje: z.string().trim().min(1).max(4000),
    sesionId: z.string().uuid().optional(),
    aprobar: z.array(z.string().regex(/^P-[a-f0-9]{12}$/)).max(10).optional(),
  })
  .strict();
const esquemaAplicar = z.object({ token: z.string().min(10).max(20_000) }).strict();

const ESTADO_HTTP: Record<string, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  AMBIGUOUS: 409,
  CONFLICT: 409,
  STALE_DATA: 409,
  APPROVAL_REQUIRED: 409,
  EXPIRED: 410,
  UNAVAILABLE: 503,
  UNKNOWN_EFFECT: 502,
};

function responder(res: http.ServerResponse, estado: number, cuerpo: unknown) {
  res.writeHead(estado, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(cuerpo));
}

function leerCuerpo(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let tam = 0;
    const partes: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      tam += c.length;
      if (tam > MAX_CUERPO) {
        reject(new ErrorDeNegocio("VALIDATION", "Cuerpo demasiado grande."));
        req.destroy();
      } else partes.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"));
      } catch {
        reject(new ErrorDeNegocio("VALIDATION", "JSON inválido."));
      }
    });
    req.on("error", reject);
  });
}

export function crearServidor(config: Config = leerConfig()) {
  const almacen = new AlmacenPropuestas();
  // Una sesión del SDK solo la puede continuar quien la abrió.
  const duenoDeSesion = new Map<string, number>();
  const peticiones = new Map<number, number[]>();

  function limitar(usuarioId: number) {
    const ahora = Date.now();
    const recientes = (peticiones.get(usuarioId) ?? []).filter((t) => ahora - t < VENTANA_MS);
    recientes.push(ahora);
    peticiones.set(usuarioId, recientes);
    if (recientes.length > MAX_POR_VENTANA) throw new ErrorDeNegocio("UNAVAILABLE", "Demasiadas peticiones; espera un minuto.");
  }

  async function contexto(req: http.IncomingMessage, aprobadas: string[] = []): Promise<Contexto> {
    const auth = req.headers.authorization ?? "";
    const jwt = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
    const { usuario, strapi } = await resolverUsuario(config.strapiUrl, jwt);
    limitar(usuario.id);
    return {
      usuario,
      strapi,
      secretoPropuestas: config.secretoPropuestas,
      almacen,
      aprobadas: new Set(aprobadas),
      emitidas: [],
      ahora: () => new Date(),
    };
  }

  return http.createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/salud") return responder(res, 200, { ok: true });

      if (req.method === "POST" && req.url === "/chat") {
        const e = esquemaChat.parse(await leerCuerpo(req));
        const ctx = await contexto(req, e.aprobar);
        if (e.sesionId && duenoDeSesion.get(e.sesionId) !== ctx.usuario.id) {
          throw new ErrorDeNegocio("NOT_FOUND", "Sesión no encontrada; empieza una conversación nueva.");
        }
        const r = await conversar(ctx, config, e.mensaje, e.sesionId);
        if (r.sesionId) duenoDeSesion.set(r.sesionId, ctx.usuario.id);
        return responder(res, 200, {
          respuesta: r.texto,
          sesionId: r.sesionId,
          propuestas: ctx.emitidas,
          costoUsd: r.costoUsd,
        });
      }

      if (req.method === "POST" && req.url === "/propuestas/aplicar") {
        const e = esquemaAplicar.parse(await leerCuerpo(req));
        const ctx = await contexto(req);
        const data = await aplicarPropuestaFirmada(ctx, e.token);
        return responder(res, 200, { status: "executed", data, error: null });
      }

      return responder(res, 404, fallo(new ErrorDeNegocio("NOT_FOUND", "Ruta no encontrada.")));
    } catch (error) {
      const err =
        error instanceof z.ZodError
          ? new ErrorDeNegocio("VALIDATION", "Petición inválida.", { problemas: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) })
          : error;
      const cuerpo = fallo(err);
      if (!(err instanceof ErrorDeNegocio)) console.error("[agente] error no controlado", err);
      return responder(res, ESTADO_HTTP[cuerpo.error!.code] ?? 500, cuerpo);
    }
  });
}

// Arranque directo: `npm start`.
if (import.meta.url === `file://${process.argv[1]}`) {
  const config = leerConfig();
  crearServidor(config).listen(config.puerto, "127.0.0.1", () => {
    console.log(`[agente] escuchando en http://127.0.0.1:${config.puerto} (Strapi: ${config.strapiUrl}, modelo: ${config.modelo})`);
  });
}
