/**
 * Prueba 5 — Una propuesta caducada o sobre un caso modificado no se aplica.
 * También: token alterado o de otro usuario.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, ctxDe, exigirStrapi, semilla, type Semilla } from "../ayuda.ts";
import { aplicarPropuesta, aplicarPropuestaFirmada, proponerActualizacion } from "../../src/servicios/propuestas.ts";

let s: Semilla;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});
const leer = async (id: string) => (await api(s.usuarios.coord1.jwt, "GET", `/cases/${id}`)).json.data;

describe("prueba 5: caducidad y versión", () => {
  it("después de 24 h no se aplica", async () => {
    const ctx = ctxDe(s, "coord1");
    const p = await proponerActualizacion(ctx, { caso: "LYM-TEST-M02", nota: "bloqueado por pago", cambios: { blocker: "Pendiente de pago" } });
    const antes = await leer(s.casos.M02);
    const en25h = () => new Date(Date.now() + 25 * 3600_000);
    await expect(
      aplicarPropuesta(ctxDe(s, "coord1", { aprobadas: [p.propuestaId], ahora: en25h }), { propuestaId: p.propuestaId }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/EXPIRED|NOT_FOUND/) });
    await expect(aplicarPropuestaFirmada(ctxDe(s, "coord1", { ahora: en25h }), ctx.emitidas[0].token)).rejects.toMatchObject({
      code: "EXPIRED",
    });
    const despues = await leer(s.casos.M02);
    expect(despues.updatedAt).toBe(antes.updatedAt);
    expect(despues.blocker ?? null).toBeNull();
  });

  it("si el caso cambió desde la propuesta, no se aplica", async () => {
    const ctx = ctxDe(s, "coord1");
    const p = await proponerActualizacion(ctx, { caso: "LYM-TEST-M03", nota: "pasa a decisión", cambios: { estado: "in_decision" } });
    // Otra persona edita el caso desde el dashboard.
    const edicion = await api(s.usuarios.coord2.jwt, "PUT", `/cases/${s.casos.M03}`, { data: { nextAction: "Editado por Ciro" } });
    expect(edicion.status).toBe(200);
    await expect(
      aplicarPropuesta(ctxDe(s, "coord1", { aprobadas: [p.propuestaId] }), { propuestaId: p.propuestaId }),
    ).rejects.toMatchObject({ code: "STALE_DATA" });
    const caso = await leer(s.casos.M03);
    expect(caso.estado).toBe("in_coordination");
    expect(caso.nextAction).toBe("Editado por Ciro");
  });

  it("un token alterado o de otro usuario no se aplica", async () => {
    const ctx = ctxDe(s, "coord1");
    await proponerActualizacion(ctx, { caso: "LYM-TEST-M03", nota: "x", cambios: { channel: "phone" } });
    const token = ctx.emitidas[0].token;
    const [cuerpo, firma] = token.split(".");
    const carga = JSON.parse(Buffer.from(cuerpo, "base64url").toString());
    carga.datos = { channel: "web", quoteAmount: 1 };
    const alterado = `${Buffer.from(JSON.stringify(carga)).toString("base64url")}.${firma}`;
    await expect(aplicarPropuestaFirmada(ctxDe(s, "coord1"), alterado)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(aplicarPropuestaFirmada(ctxDe(s, "coord2"), token)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await leer(s.casos.M03)).channel).toBe("whatsapp");
  });
});
