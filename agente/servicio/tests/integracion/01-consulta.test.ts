/**
 * Prueba 1 — Consultar un caso de prueba devuelve los mismos datos que Strapi.
 * Se compara el servicio (y la herramienta MCP, sin modelo) contra GET /cases/:id
 * hecho directo a Strapi con el mismo JWT.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, herramientaMcp, ctxDe, exigirStrapi, salidaHerramienta, semilla, type Semilla } from "../ayuda.ts";
import { buscarCasos, leerCaso } from "../../src/servicios/casos.ts";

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
    // En /asistente, el nombre completo (7-dic-2026: con solo el de pila se confundían pacientes).
    expect(r.data.nombre).toBe(directo.fullName.trim().replace(/\s+/g, " "));
    expect(texto).not.toMatch(/quoteAmount|85000|narrative|internalNotes/);
  });

  it("en el grupo de WhatsApp y con un mensaje entrante, solo el nombre de pila", async () => {
    const directo = (await api(s.usuarios.coord1.jwt, "GET", `/cases/${s.casos.F07}`)).json.data;
    const grupo = await leerCaso({ ...ctxDe(s, "coord1"), canal: "grupo" }, { caso: directo.caseNumber });
    expect(grupo.nombre).toBeUndefined();
    expect(JSON.stringify(grupo)).not.toContain(directo.fullName);
    const entrante = await buscarCasos({ ...ctxDe(s, "coord1"), entrante: {} as any }, { folio: directo.caseNumber });
    expect(JSON.stringify(entrante)).not.toContain(directo.fullName);
  });
});
