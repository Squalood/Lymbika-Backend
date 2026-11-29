/**
 * Prueba 1 — Consultar un caso de prueba devuelve los mismos datos que Strapi.
 * Se compara el servicio (y la herramienta MCP, sin modelo) contra GET /cases/:id
 * hecho directo a Strapi con el mismo JWT.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, herramientaMcp, ctxDe, exigirStrapi, salidaHerramienta, semilla, type Semilla } from "../ayuda.ts";
import { leerCaso } from "../../src/servicios/casos.ts";

let s: Semilla;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 1: leer_caso coincide con Strapi", () => {
  for (const folio of ["F01", "F06", "F12"]) {
    it(`caso ${folio}`, async () => {
      const directo = (await api(s.usuarios.coord1.jwt, "GET", `/cases/${s.casos[folio]}`)).json.data;
      const ctx = ctxDe(s, "coord1");
      for (const ref of [directo.caseNumber, directo.documentId]) {
        const caso = await leerCaso(ctx, { caso: ref });
        expect(caso).toMatchObject({
          documentId: directo.documentId,
          folio: directo.caseNumber,
          nombrePila: directo.fullName.split(" ")[0],
          etapa: directo.estado,
          proximaAccion: directo.nextAction ?? null,
          responsable: directo.nextActionOwner?.nombre ?? null,
          fechaProximaAccion: directo.nextActionDue ?? null,
          fechaRevision: directo.nextReviewDate ?? null,
          fechaCirugia: directo.surgeryDate ?? null,
          canal: directo.channel ?? null,
          origen: directo.originType ?? null,
          actualizado: directo.updatedAt,
        });
      }
    });
  }

  it("la herramienta MCP devuelve lo mismo y sin datos sensibles", async () => {
    const directo = (await api(s.usuarios.coord1.jwt, "GET", `/cases/${s.casos.F07}`)).json.data;
    const herramienta = herramientaMcp(ctxDe(s, "coord1"), "leer_caso");
    const r = salidaHerramienta(await herramienta.handler({ caso: directo.caseNumber }, {}));
    expect(r.status).toBe("found");
    expect(r.data.etapa).toBe(directo.estado);
    expect(r.data.fechaProximaAccion).toBe(directo.nextActionDue);
    const texto = JSON.stringify(r);
    expect(texto).not.toContain(directo.phone);
    expect(texto).not.toContain(directo.fullName);
    expect(texto).not.toMatch(/quoteAmount|85000|narrative|internalNotes/);
  });
});
