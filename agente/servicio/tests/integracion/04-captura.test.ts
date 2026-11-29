/**
 * Prueba 4 — Una captura no escribe nada sin aprobación; un campo prohibido
 * nunca se propone. Al aplicar con aprobación se registra la actividad con la
 * nota original y los cambios.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, herramientaMcp, ctxDe, exigirStrapi, salidaHerramienta, semilla, type Semilla } from "../ayuda.ts";
import { aplicarPropuesta, proponerActualizacion, CAMPOS_PROHIBIDOS } from "../../src/servicios/propuestas.ts";

let s: Semilla;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

const leer = async (jwt: string, id: string) => (await api(jwt, "GET", `/cases/${id}`)).json.data;
const bitacora = async (jwt: string, id: string) => (await api(jwt, "GET", `/actividades?caso=${id}&pageSize=100`)).json.data;

describe("prueba 4: captura por texto libre", () => {
  it("proponer no escribe; aplicar sin aprobación tampoco", async () => {
    const jwt = s.usuarios.coord1.jwt;
    const antes = await leer(jwt, s.casos.M01);
    const actividadesAntes = (await bitacora(jwt, s.casos.M01)).length;
    const ctx = ctxDe(s, "coord1");

    const p = await proponerActualizacion(ctx, {
      caso: "LYM-TEST-M01",
      nota: "Habló la paciente: ya tiene estudios, pasar a valoración y agendar revisión el 10 de enero",
      cambios: { estado: "in_assessment", nextReviewDate: "2030-01-10", nextActionOwner: "Ciro" },
    });
    expect(p.estado).toBe("pendiente_de_aprobacion");
    expect(p.cambios).toEqual([
      { campo: "estado", actual: "in_coordination", propuesto: "in_assessment" },
      { campo: "nextActionOwner", actual: "Carla Sintético", propuesto: "Ciro Sintético" },
      { campo: "nextReviewDate", actual: null, propuesto: "2030-01-10" },
    ]);
    expect(ctx.emitidas).toHaveLength(1);

    const despues = await leer(jwt, s.casos.M01);
    expect(despues.updatedAt).toBe(antes.updatedAt);
    expect(despues.estado).toBe("in_coordination");

    await expect(aplicarPropuesta(ctx, { propuestaId: p.propuestaId })).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
    const herramienta = herramientaMcp(ctx, "aplicar_propuesta");
    const r = salidaHerramienta(await herramienta.handler({ propuestaId: p.propuestaId }, {}));
    expect(r.error.code).toBe("APPROVAL_REQUIRED");

    expect((await leer(jwt, s.casos.M01)).updatedAt).toBe(antes.updatedAt);
    expect((await bitacora(jwt, s.casos.M01)).length).toBe(actividadesAntes);
  });

  it("con aprobación de la interfaz se aplica, se verifica y queda en la bitácora una sola vez", async () => {
    const jwt = s.usuarios.coord1.jwt;
    const ctx = ctxDe(s, "coord1");
    const nota = "Se confirmó la cirugía para el 20 de enero; quitar bloqueo";
    const p = await proponerActualizacion(ctx, {
      caso: "LYM-TEST-M01",
      nota,
      cambios: { surgeryDate: "2030-01-20", surgeryDateConfirmed: true, nextAction: "Enviar indicaciones prequirúrgicas" },
    });
    const aprobado = ctxDe(s, "coord1", { aprobadas: [p.propuestaId] });
    const r = await aplicarPropuesta(aprobado, { propuestaId: p.propuestaId });
    expect(r.duplicado).toBe(false);

    const caso = await leer(jwt, s.casos.M01);
    expect(caso.surgeryDateConfirmed).toBe(true);
    expect(caso.nextAction).toBe("Enviar indicaciones prequirúrgicas");
    expect(caso.surgeryDate.slice(0, 10)).toBe("2030-01-20");

    const capturas = (await bitacora(jwt, s.casos.M01)).filter((a: any) => a.tipo === "captura");
    expect(capturas).toHaveLength(1);
    expect(capturas[0].texto).toBe(nota);
    expect(capturas[0].autor.documentId).toBe(s.usuarios.coord1.documentId);
    expect(Object.keys(capturas[0].cambios).sort()).toEqual(["nextAction", "surgeryDate", "surgeryDateConfirmed"]);

    // Reaplicar con el token de la interfaz no duplica nada.
    const token = ctx.emitidas[0].token;
    const { aplicarPropuestaFirmada } = await import("../../src/servicios/propuestas.ts");
    const otra = await aplicarPropuestaFirmada(ctxDe(s, "coord1"), token);
    expect(otra.duplicado).toBe(true);
    expect((await bitacora(jwt, s.casos.M01)).filter((a: any) => a.tipo === "captura")).toHaveLength(1);
  });

  it("un campo prohibido nunca se propone (servicio y herramienta MCP)", async () => {
    const ctx = ctxDe(s, "coord1");
    const jwt = s.usuarios.coord1.jwt;
    const antes = await leer(jwt, s.casos.M02);
    for (const campo of CAMPOS_PROHIBIDOS) {
      await expect(
        proponerActualizacion(ctx, { caso: "LYM-TEST-M02", nota: "cambiar", cambios: { [campo]: "x", nextAction: "ok" } }),
      ).rejects.toMatchObject({ code: "VALIDATION" });
    }
    const herramienta = herramientaMcp(ctx, "proponer_actualizacion_caso");
    const r = salidaHerramienta(
      await herramienta.handler({ caso: "LYM-TEST-M02", nota: "x", cambios: { quoteAmount: 0 } as any }, {}),
    );
    expect(r.status).toBe("failed");
    expect(r.error.code).toBe("VALIDATION");
    expect(ctx.emitidas).toHaveLength(0);
    expect((await leer(jwt, s.casos.M02)).updatedAt).toBe(antes.updatedAt);
  });
});
