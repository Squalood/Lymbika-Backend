/**
 * Prueba 14 — Expediente completo (decisión del Product Owner, 29-nov-2026).
 * El asistente ve lo mismo que el usuario ve en Operación, por Strapi y con su
 * JWT: coordinación lee el expediente; el especialista no lee casos ajenos; el
 * token y el enlace del portal del paciente nunca salen. Solo datos sintéticos.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, herramientaMcp, ctxDe, exigirStrapi, salidaHerramienta, semilla, type Semilla } from "../ayuda.ts";
import { leerExpediente } from "../../src/servicios/expediente.ts";

let s: Semilla;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 14: expediente completo", () => {
  it("coordinación lee relato, notas internas, teléfono y documentos del caso, igual que en Strapi", async () => {
    const relato = "Relato sintético: dolor de rodilla desde hace dos años; ya tiene resonancia.";
    const notas = "Nota interna sintética: prefiere llamadas por la tarde.";
    const put = await api(s.usuarios.coord1.jwt, "PUT", `/cases/${s.casos.F07}`, { data: { narrative: relato, internalNotes: notas } });
    expect(put.status).toBe(200);

    const ctx = ctxDe(s, "coord1");
    const r = salidaHerramienta(await herramientaMcp(ctx, "leer_expediente").handler({ caso: "LYM-TEST-F07" }, {}));
    expect(r.status).toBe("found");
    const e = r.data;
    const directo = (await api(s.usuarios.coord1.jwt, "GET", `/cases/${s.casos.F07}`)).json.data;

    expect(e.folio).toBe("LYM-TEST-F07");
    expect(e.relato).toBe(relato);
    expect(e.notasInternas).toBe(notas);
    expect(e.telefono).toBe(directo.phone);
    expect(e.nombreCompleto).toBe(directo.fullName);
    expect(Array.isArray(e.documentos)).toBe(true);
    expect(e).toHaveProperty("cotizacion");
    expect(e).toHaveProperty("cirugia");
  });

  it("nunca entrega el token de acceso ni el enlace del portal del paciente", async () => {
    const directo = (await api(s.usuarios.coord1.jwt, "GET", `/cases/${s.casos.F07}`)).json.data;
    const e = await leerExpediente(ctxDe(s, "coord1"), { caso: s.casos.F07 });
    const texto = JSON.stringify(e);
    expect(texto).not.toMatch(/accessToken|patientLink/);
    if (directo.accessToken) expect(texto).not.toContain(directo.accessToken);
    if (directo.patientLink) expect(texto).not.toContain(directo.patientLink);
  });

  it("condición de privacidad: con AGENTE_EXPEDIENTE_COMPLETO apagada (por defecto) un caso real no se entrega; prendida, sí", async () => {
    const alta = await api(s.usuarios.coord1.jwt, "POST", "/cases", {
      data: { fullName: "Caso Real Ficticio", phone: "+52 656 222 3344", estado: "new", isTest: false, channel: "phone" },
    });
    expect(alta.status).toBeLessThan(300);
    const real = alta.json.data.documentId;
    const ctx = ctxDe(s, "coord1");
    const antes = process.env.AGENTE_EXPEDIENTE_COMPLETO;
    try {
      delete process.env.AGENTE_EXPEDIENTE_COMPLETO;
      await expect(leerExpediente(ctx, { caso: real })).rejects.toMatchObject({ code: "FORBIDDEN" });
      const r = salidaHerramienta(await herramientaMcp(ctx, "leer_expediente").handler({ caso: real }, {}));
      expect(r.status).toBe("failed");
      expect(JSON.stringify(r)).not.toContain("Caso Real Ficticio");
      // Los casos de prueba siguen disponibles.
      expect((await leerExpediente(ctx, { caso: s.casos.F07 })).folio).toBe("LYM-TEST-F07");
      process.env.AGENTE_EXPEDIENTE_COMPLETO = "1";
      expect((await leerExpediente(ctx, { caso: real })).nombreCompleto).toBe("Caso Real Ficticio");
    } finally {
      if (antes === undefined) delete process.env.AGENTE_EXPEDIENTE_COMPLETO;
      else process.env.AGENTE_EXPEDIENTE_COMPLETO = antes;
    }
  });

  it("el especialista no lee el expediente de un caso ajeno (NOT_FOUND, igual que uno inexistente)", async () => {
    const ctx = ctxDe(s, "esp1");
    await expect(leerExpediente(ctx, { caso: "LYM-TEST-F04" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const r = salidaHerramienta(await herramientaMcp(ctx, "leer_expediente").handler({ caso: s.casos.F04 }, {}));
    expect(r.status).toBe("failed");
    expect(r.error.code).toBe("NOT_FOUND");
  });
});
