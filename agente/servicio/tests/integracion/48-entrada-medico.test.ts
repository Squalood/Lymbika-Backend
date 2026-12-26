/**
 * Prueba 48 — A dónde entra cada cuenta (punto 1, 26-dic-2026: «activo a un doctor y al entrar
 * ve el panel de paciente»). `GET /operacion/mi-acceso`, `POST /operacion/solicitud-medico` y
 * lo que responden «Activar doctor» y «Doctores con cuenta». Strapi local, datos sintéticos.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

const marca = Date.now();
let s: any;
let dir: string;

async function registrarse(nombre: string) {
  const email = `${nombre}.${marca}@prueba.invalid`;
  const r = await fetch(`${STRAPI_URL}/api/auth/local/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: `${nombre}${marca}`.slice(0, 30), email, password: "Clave-sintetica-1" }),
  });
  expect(r.status).toBe(200);
  const j = (await r.json()) as any;
  return { email, jwt: j.jwt as string, id: j.user.id as number };
}
const estado = async (jwt: string) => (await api(jwt, "GET", "/operacion/mi-acceso")).json?.data;
const configuracion = async () => (await api(dir, "GET", "/operacion/configuracion")).json.data;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
});

describe("prueba 48: entrada del médico", () => {
  it("sin sesión o con un token falso no responde nada", async () => {
    expect((await fetch(`${STRAPI_URL}/api/operacion/mi-acceso`)).status).toBe(401);
    expect((await api("no-es-un-jwt", "GET", "/operacion/mi-acceso")).status).toBe(401);
    expect((await api("no-es-un-jwt", "POST", "/operacion/solicitud-medico")).status).toBe(401);
  });

  it("paciente = cliente; equipo = equipo; doctor de la semilla = médico activo", async () => {
    const p = await registrarse("paciente48");
    expect(await estado(p.jwt)).toMatchObject({ estado: "cliente" });
    expect(await estado(dir)).toMatchObject({ estado: "equipo" });
    expect(await estado(s.usuarios.coord1.jwt)).toMatchObject({ estado: "equipo" });
    expect(await estado(s.usuarios.esp1.jwt)).toMatchObject({ estado: "medico_activo" });
  });

  it("la liga para médicos: queda en revisión, una tarea para dirección y ningún acceso a casos", async () => {
    const m = await registrarse("drliga48");
    const r1 = await api(m.jwt, "POST", "/operacion/solicitud-medico");
    expect(r1.status).toBe(200);
    expect(r1.json.data).toMatchObject({ estado: "en_revision" });
    // Repetir no crea otra tarea.
    expect((await api(m.jwt, "POST", "/operacion/solicitud-medico")).json.data).toMatchObject({ estado: "en_revision" });
    expect(await estado(m.jwt)).toMatchObject({ estado: "en_revision" });
    // Sigue sin rol ni casos.
    expect((await api(m.jwt, "GET", "/cases?pagination[pageSize]=1")).status).toBe(403);
    expect((await api(m.jwt, "GET", "/practicas/mia")).status).toBe(403);
    const tareas = await api(dir, "GET", "/tareas?tipo=administracion&estado=abiertas&pageSize=200");
    expect(tareas.status).toBe(200);
    expect(tareas.json.data.filter((t: any) => String(t.titulo).includes(m.email)).length).toBe(1);
  });

  it("activar: «listo» solo cuando el servidor comprueba que entra; la lista dice «Puede entrar»", async () => {
    // Cada ficha admite una cuenta y la semilla no deja fichas libres después de la prueba 43:
    // se vuelve a activar la cuenta del doctor A (misma ficha, mismo rol; no cambia nada).
    const antes = await configuracion();
    const filaA = antes.cuentasDoctor.find((c: any) => c.doctor.documentId === s.doctores.A.documentId);
    expect(filaA?.email).toBeTruthy();
    expect(filaA).toMatchObject({ puedeEntrar: true, faltan: [] });
    const r = await api(dir, "POST", "/operacion/configuracion/doctores", { data: { email: filaA.email, doctor: s.doctores.A.documentId } });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ listo: true, faltan: [] });
    // Todas las cuentas de doctor traen el diagnóstico.
    for (const c of antes.cuentasDoctor) {
      expect(typeof c.puedeEntrar).toBe("boolean");
      expect(Array.isArray(c.faltan)).toBe(true);
    }
  });

  it("el doctor A no ve los casos del doctor B (ni en la lista ni abriéndolos)", async () => {
    const deA = await api(s.usuarios.esp1.jwt, "GET", "/cases?pagination[pageSize]=200");
    const deB = await api(s.usuarios.esp2.jwt, "GET", "/cases?pagination[pageSize]=200");
    expect(deA.status).toBe(200);
    expect(deB.status).toBe(200);
    const idsA = new Set(deA.json.data.map((c: any) => c.documentId));
    const soloB = deB.json.data.map((c: any) => c.documentId).filter((id: string) => !idsA.has(id));
    expect(soloB.length).toBeGreaterThan(0);
    for (const id of soloB) expect((await api(s.usuarios.esp1.jwt, "GET", `/cases/${id}`)).status).not.toBe(200);
  });
});
