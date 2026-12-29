/**
 * Prueba 57 — Dirección que también atiende (28-dic-2026, Dr. Parra: «soy director y también
 * atiendo»). Con su ficha ligada, en dirección ve todo (como dirección sin ficha); con «Atender
 * como médico» (`PUT /operacion/mi-vista`) solo sus pacientes, y el límite lo aplica Strapi.
 * Médico, asistente, dirección con ficha y dirección sin ficha: nadie gana ni pierde acceso.
 * Datos sintéticos (fase 2).
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let v: any;
let dir: string;
let yo: string; // JWT de la cuenta que se vuelve «dirección que también atiende»
let yoId: string;
let yoCorreo: string;
let rolEquipo: any;

async function registrarse(email: string) {
  const r = await fetch(`${STRAPI_URL}/api/auth/local/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: email.split("@")[0], email, password: "Clave-sintetica-1" }),
  });
  expect(r.status).toBe(200);
  const j = (await r.json()) as any;
  return { jwt: j.jwt as string, documentId: j.user.documentId as string };
}

const casos = async (jwt: string) => {
  const r = await api(jwt, "GET", "/cases?pagination[pageSize]=200&fields[0]=caseNumber");
  expect(r.status).toBe(200);
  return { numeros: (r.json.data as any[]).map((c) => c.caseNumber as string), meta: r.json.meta };
};
const vista = (jwt: string, x: string) => api(jwt, "PUT", "/operacion/mi-vista", { data: { vista: x } });
/** `GET /operacion/mi-entorno` (la lectura única del layout) dice lo mismo que `/cases`: doctor y vista. */
async function mismoEntorno(jwt: string) {
  const [e, c] = await Promise.all([api(jwt, "GET", "/operacion/mi-entorno"), casos(jwt)]);
  expect(e.status).toBe(200);
  expect(e.json.data.doctorAsignado?.documentId ?? null).toBe(c.meta.doctorAsignado?.documentId ?? null);
  expect(e.json.data.vista ? { ficha: e.json.data.vista.ficha.documentId, actual: e.json.data.vista.actual } : null).toEqual(
    c.meta.vista ? { ficha: c.meta.vista.ficha.documentId, actual: c.meta.vista.actual } : null,
  );
  return e.json.data;
}

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  v = s.fase2.vistaMedico;
  dir = s.fase2.equipo.direccion.jwt;
  // Médico activado como cualquier doctor; luego dirección le da nivel de dirección.
  const correo = (yoCorreo = `director57.${Date.now()}@prueba.invalid`);
  const cuenta = await registrarse(correo);
  yo = cuenta.jwt;
  yoId = cuenta.documentId;
  const rol = (rolEquipo = (await api(dir, "GET", "/operacion/configuracion")).json.data.roles.find((r: any) => r.nombre === "Coordinación (prueba)"));
  const act = await api(dir, "POST", "/operacion/configuracion/doctores", { data: { email: correo, doctor: v.doctor, rol: rol.id } });
  expect(act.status).toBe(200);
});

afterAll(async () => {
  // Que no quede una persona de dirección de más para lo que corra después.
  if (yoId) await api(dir, "PUT", `/operacion/configuracion/equipo/${yoId}`, { data: { nivel: "operativo", blocked: true } });
});

describe("prueba 57: dirección con ficha y vista de médico", () => {
  it("en dirección ve lo mismo que dirección sin ficha; en vista de médico solo lo suyo", async () => {
    // Antes de ser dirección es un médico más: solo lo suyo y no cambia de vista.
    expect((await casos(yo)).numeros).toEqual(["LYM-TEST-D57"]);
    expect((await vista(yo, "direccion")).status).toBe(403);
    const sube = await api(dir, "PUT", `/operacion/configuracion/equipo/${yoId}`, { data: { nivel: "direccion" } });
    expect(sube.status).toBe(200);
    // «Activar» sobre una cuenta de dirección (el paso para el Dr. Parra) ya no se rechaza y no le cambia el rol.
    const otroRol = (await api(dir, "GET", "/operacion/configuracion")).json.data.roles.find((r: any) => r.id !== rolEquipo.id);
    const reactivar = await api(dir, "POST", "/operacion/configuracion/doctores", { data: { email: yoCorreo, doctor: v.doctor, ...(otroRol ? { rol: otroRol.id } : {}) } });
    expect(reactivar.status).toBe(200);
    expect(reactivar.json.data.rol).toBe(rolEquipo.nombre);

    const sinFicha = await casos(dir);
    const conFicha = await casos(yo);
    expect(conFicha.numeros.sort()).toEqual(sinFicha.numeros.sort());
    expect(conFicha.numeros).toContain("LYM-TEST-D57");
    expect(conFicha.meta.vista).toEqual({ ficha: expect.objectContaining({ documentId: v.doctor }), actual: "direccion" });
    expect(conFicha.meta.doctorAsignado).toBeUndefined();
    expect((await mismoEntorno(yo)).vista.actual).toBe("direccion");

    expect((await vista(yo, "medico")).status).toBe(200);
    const medico = await casos(yo);
    expect(medico.numeros).toEqual(["LYM-TEST-D57"]);
    expect(medico.meta.vista.actual).toBe("medico");
    expect(medico.meta.doctorAsignado.documentId).toBe(v.doctor);
    expect((await mismoEntorno(yo)).vista.actual).toBe("medico");
    // Un caso ajeno responde 404 en su vista de médico (el límite es del servidor, no de la pantalla).
    const ajeno = s.fase2.paquete.caso;
    expect((await api(yo, "GET", `/cases/${ajeno}`)).status).toBe(404);
    // Consultas y tareas siguen el mismo límite.
    expect((await api(yo, "GET", "/consultas")).status).toBe(200);

    // Se recuerda: otra petición (otro dispositivo) sigue en médico hasta que la cambie.
    expect((await casos(yo)).meta.vista.actual).toBe("medico");
    expect((await vista(yo, "direccion")).status).toBe(200);
    expect((await casos(yo)).numeros.length).toBe(sinFicha.numeros.length);
    expect((await api(yo, "GET", `/cases/${ajeno}`)).status).toBe(200);
    expect((await mismoEntorno(yo)).doctorAsignado).toBeNull();
  });

  it("médico, asistente y dirección sin ficha no cambian de vista ni de alcance", async () => {
    const antesMedico = await casos(s.usuarios.esp1.jwt);
    const antesDir = await casos(dir);
    for (const jwt of [s.usuarios.esp1.jwt, s.usuarios.coord1.jwt, dir]) {
      expect((await vista(jwt, "medico")).status).toBe(403);
      expect((await vista(jwt, "direccion")).status).toBe(403);
    }
    // El médico sigue viendo solo lo suyo (nada de «dirección» por pedirlo) y sin `vista`.
    const despuesMedico = await casos(s.usuarios.esp1.jwt);
    expect(despuesMedico.numeros.sort()).toEqual(antesMedico.numeros.sort());
    expect(despuesMedico.numeros).not.toContain("LYM-TEST-D57");
    expect(despuesMedico.meta.vista).toBeUndefined();
    expect(despuesMedico.meta.doctorAsignado.documentId).toBe(s.doctores.A.documentId);
    expect((await casos(dir)).numeros.length).toBe(antesDir.numeros.length);
    for (const jwt of [s.usuarios.esp1.jwt, s.usuarios.coord1.jwt, dir]) expect((await mismoEntorno(jwt)).vista).toBeNull();
    // Valor inválido o sin sesión.
    expect((await vista(yo, "todo")).status).toBe(400);
    expect((await api("", "PUT", "/operacion/mi-vista", { data: { vista: "medico" } })).status).toBe(401);
  });

  it("quien asiste a un doctor sigue en el alcance de ese doctor y no cambia de vista", async () => {
    const correo = `asiste57.${Date.now()}@prueba.invalid`;
    const { jwt } = await registrarse(correo);
    const cfg = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    const rol = cfg.roles.find((r: any) => r.nombre === "Coordinación (prueba)");
    expect((await api(dir, "POST", "/operacion/configuracion/asistentes", { data: { email: correo, doctor: s.doctores.A.documentId, rol: rol.id } })).status).toBe(200);
    const suyos = await casos(jwt);
    expect(suyos.numeros.sort()).toEqual((await casos(s.usuarios.esp1.jwt)).numeros.sort());
    expect((await vista(jwt, "direccion")).status).toBe(403);
    expect((await casos(jwt)).numeros.length).toBe(suyos.numeros.length);
  });
});
