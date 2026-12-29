/**
 * Prueba 60 — Perfil de cirujano con una ficha que solo dice la cédula (28-dic-2026, caso Guinto).
 * Su ficha trae «Cédula de especialidad …» en `credentials` y su servicio es Neurocirugía: sale
 * «cirujano», aunque sus datos de receta digan solo la cédula. La hoja por omisión pone la
 * especialidad del servicio y la cédula en su campo. Datos sintéticos (fase 2).
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let dir: string;
let jwt: string;
let id: string;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  const email = `neuro60.${Date.now()}@prueba.invalid`;
  const r = await fetch(`${STRAPI_URL}/api/auth/local/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: email.split("@")[0], email, password: "Clave-sintetica-1" }),
  });
  expect(r.status).toBe(200);
  const j = (await r.json()) as any;
  jwt = j.jwt;
  id = j.user.documentId;
  const rol = (await api(dir, "GET", "/operacion/configuracion")).json.data.roles.find((x: any) => x.nombre === "Coordinación (prueba)");
  expect((await api(dir, "POST", "/operacion/configuracion/doctores", { data: { email, doctor: s.fase2.perfilCedula.doctor, rol: rol.id, confirmarCorreo: true } })).status).toBe(200);
});

afterAll(async () => {
  if (id) await api(dir, "PUT", `/operacion/configuracion/equipo/${id}`, { data: { blocked: true } });
});

describe("prueba 60: ficha con solo la cédula y servicio de neurocirugía", () => {
  it("sale cirujano y la hoja por omisión no toma la cédula por especialidad", async () => {
    const p = await api(jwt, "GET", "/paquetes-cirugia/mi-perfil");
    expect(p.status).toBe(200);
    expect(p.json.data).toMatchObject({ perfil: "cirujano", especialidad: "Neurocirugía (prueba)", corregido: false });
    const m = await api(jwt, "GET", "/consultas/doctor/membrete");
    expect(m.status).toBe(200);
    expect(m.json.data.membrete).toMatchObject({ especialidad: "Neurocirugía (prueba)", cedulaEspecialidad: "1234567" });
  });

  it("sigue cirujano aunque sus datos de receta digan solo la cédula", async () => {
    expect((await api(jwt, "PUT", "/consultas/doctor/membrete", { data: { especialidad: "Cédula de especialidad 1234567" } })).status).toBe(200);
    expect((await api(jwt, "GET", "/paquetes-cirugia/mi-perfil")).json.data.perfil).toBe("cirujano");
  });
});
