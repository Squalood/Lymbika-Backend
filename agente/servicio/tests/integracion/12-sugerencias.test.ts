/**
 * Prueba 12 — Sugerencias (botón "Sugerir mejora" del asistente) contra Strapi
 * local con la semilla de fase 2: el autor sale del JWT, se descartan campos
 * extra del body, se validan tipo/texto/página y solo técnico, dirección o
 * quien ve lo confidencial pueden leer la lista. Sin fase 2, se omite.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 12: sugerencias", () => {
  it("guarda con el autor del JWT y descarta estado, autor y campos extra", async () => {
    const r = await api(jwt("seguimiento"), "POST", "/sugerencias", {
      data: {
        texto: "  Que el panel Hoy muestre primero las urgentes.  ",
        tipo: "idea",
        pagina: "/dashboard/asistente?x=1",
        estado: "hecha",
        autor: f.equipo.direccion.id,
        isTest: true,
      },
    });
    expect(r.status).toBe(201);
    expect(r.json.data.texto).toBe("Que el panel Hoy muestre primero las urgentes.");
    expect(r.json.data.estado).toBe("nueva");
    expect(r.json.data.pagina).toBe("/dashboard/asistente");
    expect(r.json.data.autor.documentId).toBe(f.equipo.seguimiento.documentId);
  });

  it("valida texto, tipo y página", async () => {
    expect((await api(jwt("seguimiento"), "POST", "/sugerencias", { data: { texto: "   " } })).status).toBe(400);
    expect((await api(jwt("seguimiento"), "POST", "/sugerencias", { data: { texto: "x".repeat(2001) } })).status).toBe(400);
    expect((await api(jwt("seguimiento"), "POST", "/sugerencias", { data: { texto: "hola", tipo: "queja" } })).status).toBe(400);
    expect((await api(jwt("seguimiento"), "POST", "/sugerencias", { data: { texto: "hola", pagina: "https://otro.sitio" } })).status).toBe(400);
    const sinTipo = await api(jwt("seguimiento"), "POST", "/sugerencias", { data: { texto: "Algo falla al importar.", tipo: "error" } });
    expect(sinTipo.status).toBe(201);
    expect(sinTipo.json.data.tipo).toBe("error");
  });

  it("solo técnico, dirección o quien ve lo confidencial leen la lista", async () => {
    expect((await api(jwt("seguimiento"), "GET", "/sugerencias")).status).toBe(403);
    expect((await api(jwt("control"), "GET", "/sugerencias")).status).toBe(403);
    for (const u of ["datos", "direccion", "direccionmedica"]) {
      const r = await api(jwt(u), "GET", "/sugerencias");
      expect(r.status).toBe(200);
      expect(r.json.data.length).toBeGreaterThanOrEqual(2);
    }
    const nuevas = await api(jwt("datos"), "GET", "/sugerencias?estado=nueva");
    expect(nuevas.json.data.every((s: any) => s.estado === "nueva")).toBe(true);
    expect((await api(jwt("datos"), "GET", "/sugerencias?estado=otra")).status).toBe(400);
  });

  it("sin sesión no entra", async () => {
    const r = await fetch(`${process.env.STRAPI_URL ?? "http://127.0.0.1:1337"}/api/sugerencias`, { method: "POST" });
    expect([401, 403]).toContain(r.status);
  });
});
