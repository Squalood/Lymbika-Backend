/**
 * Prueba 8 — Con el servicio del agente apagado, el CRUD de casos sigue
 * funcionando. Se confirma que nada escucha en el puerto del agente y se hace
 * alta, lectura, edición y listado de un caso directo contra Strapi, como lo
 * hace /dashboard/operations. De paso: el cambio de etapa queda en la bitácora.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla, type Semilla } from "../ayuda.ts";

let s: Semilla;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 8: CRUD de casos sin el agente", () => {
  it("el servicio del agente no está corriendo", async () => {
    const puerto = process.env.AGENTE_PUERTO ?? "8787";
    await expect(fetch(`http://127.0.0.1:${puerto}/salud`)).rejects.toThrow();
  });

  it("coordinación crea, lee, edita y lista un caso", async () => {
    const jwt = s.usuarios.coord1.jwt;
    const alta = await api(jwt, "POST", "/cases", {
      data: { fullName: "Nueva Sintética Ocho", phone: "656 000 8888", estado: "new", isTest: true, channel: "phone" },
    });
    expect(alta.status).toBe(201);
    const id = alta.json.data.documentId;
    expect(alta.json.data.caseNumber).toMatch(/^LYM-\d{4}-\d{6}$/);
    expect(alta.json.data.coordinator?.documentId).toBe(s.usuarios.coord1.documentId);

    const lectura = await api(jwt, "GET", `/cases/${id}`);
    expect(lectura.status).toBe(200);
    expect(lectura.json.data.fullName).toBe("Nueva Sintética Ocho");

    const edicion = await api(jwt, "PUT", `/cases/${id}`, {
      data: { estado: "in_coordination", nextAction: "Llamar", nextActionOwner: s.usuarios.coord2.documentId },
    });
    expect(edicion.status).toBe(200);
    expect(edicion.json.data.estado).toBe("in_coordination");
    expect(edicion.json.data.nextActionOwner.documentId).toBe(s.usuarios.coord2.documentId);

    const lista = await api(jwt, "GET", `/cases?filters[documentId][$eq]=${id}`);
    expect(lista.json.data).toHaveLength(1);

    // El cambio de etapa quedó registrado, con autor.
    const bitacora = (await api(jwt, "GET", `/actividades?caso=${id}&tipo=cambio_etapa`)).json.data;
    expect(bitacora).toHaveLength(1);
    expect(bitacora[0].cambios).toEqual({ estado: { de: "new", a: "in_coordination" } });
    expect(bitacora[0].autor.documentId).toBe(s.usuarios.coord1.documentId);

    // Editar sin tocar la etapa no agrega otra entrada.
    await api(jwt, "PUT", `/cases/${id}`, { data: { nextAction: "Llamar otra vez" } });
    expect((await api(jwt, "GET", `/actividades?caso=${id}&tipo=cambio_etapa`)).json.data).toHaveLength(1);
  });

  it("el especialista sigue limitado a sus casos en el CRUD", async () => {
    const r = await api(s.usuarios.esp1.jwt, "GET", `/cases/${s.casos.F04}`);
    expect(r.status).toBe(404);
    const propio = await api(s.usuarios.esp1.jwt, "PUT", `/cases/${s.casos.F13}`, { data: { nextAction: "Revisar herida" } });
    expect(propio.status).toBe(200);
  });

  it("un cliente no puede escribir actividades de tipo reservado", async () => {
    const r = await api(s.usuarios.coord1.jwt, "POST", "/actividades", {
      data: { caso: s.casos.F01, tipo: "cambio_etapa", texto: "falso", opKey: "prueba8:reservado:0001" },
    });
    expect(r.status).toBe(400);
  });
});
