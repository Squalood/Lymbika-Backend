/**
 * Prueba 59 — Entrada del asistente en una sola lectura (28-dic-2026, Dr. Parra: «lenta la entrada»).
 * `GET /operacion/mi-entorno` dice lo mismo que `GET /cases` (si entra y su doctor) y que
 * `/users/me` (nombre, nivel, áreas), para cada tipo de cuenta, sin datos de pacientes. Sintético.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

async function cliente() {
  const marca = Date.now();
  const r = await fetch(`${STRAPI_URL}/api/auth/local/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: `entorno${marca}`.slice(0, 30), email: `entorno.${marca}@prueba.invalid`, password: "Clave-sintetica-1" }),
  });
  expect(r.status).toBe(200);
  return ((await r.json()) as any).jwt as string;
}

describe("prueba 59: mi-entorno", () => {
  it("igual que /cases y /users/me para doctor, coordinación, dirección y cliente", async () => {
    const cuentas = [s.usuarios.esp1.jwt, s.usuarios.esp2.jwt, s.usuarios.coord1.jwt, s.fase2.equipo.direccion.jwt, s.fase2.equipo.control.jwt, await cliente()];
    for (const jwt of cuentas) {
      const [e, casos, yo] = await Promise.all([
        api(jwt, "GET", "/operacion/mi-entorno"),
        api(jwt, "GET", "/cases?pagination[pageSize]=1&fields[0]=caseNumber"),
        api(jwt, "GET", "/users/me?populate[doctor][fields][0]=documentId&populate[doctor][fields][1]=doctorName&populate[doctor][fields][2]=slug"),
      ]);
      expect(e.status).toBe(200);
      const d = e.json.data;
      expect(d.acceso).toBe(casos.status === 200 ? "ok" : "sin-permiso");
      expect([200, 403]).toContain(casos.status);
      expect(d.doctorAsignado?.documentId ?? null).toBe(casos.json?.meta?.doctorAsignado?.documentId ?? null);
      expect(d.vista?.actual ?? null).toBe(casos.json?.meta?.vista?.actual ?? null);
      // Su propia ficha: la que da /users/me si el rol puede poblarla; si no, la de /cases (no asiste a nadie aquí).
      if (yo.json?.doctor) {
        expect(d.doctor?.documentId).toBe(yo.json.doctor.documentId);
        expect(d.doctor?.slug ?? null).toBe(yo.json.doctor.slug ?? null);
      } else expect(d.doctor?.documentId ?? null).toBe(casos.json?.meta?.doctorAsignado?.documentId ?? null);
      expect(d.nivelEquipo ?? null).toBe(yo.json?.nivelEquipo ?? null);
      expect(d.username).toBe(yo.json.username);
      // Nada de pacientes: solo la cuenta.
      expect(Object.keys(d).sort()).toEqual(["acceso", "areasTrabajo", "doctor", "doctorAsignado", "firstName", "lastName", "nivelEquipo", "username", "vista"]);
      expect(e.json.data).not.toHaveProperty("data");
    }
  });

  it("sin sesión o con token falso: 401", async () => {
    expect((await fetch(`${STRAPI_URL}/api/operacion/mi-entorno`)).status).toBe(401);
    expect((await api("no-es-un-jwt", "GET", "/operacion/mi-entorno")).status).toBe(401);
  });
});
