/**
 * Prueba 45 — «Asiste a» (23-dic-2026): una enfermera de farmacia asiste a un doctor.
 * Ve y captura solo las consultas y casos de ese doctor, no los de otros; sigue siendo del
 * equipo y no abre la práctica del doctor. Strapi local con datos sintéticos (fase 2).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

const RUTA = "/operacion/configuracion/asistentes";
const correo = `enfermera.${Date.now()}@prueba.invalid`;
let s: any;
let dir: string;

async function registrarse(email: string) {
  const r = await fetch(`${STRAPI_URL}/api/auth/local/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: email.split("@")[0], email, password: "Clave-sintetica-1" }),
  });
  expect(r.status).toBe(200);
  return ((await r.json()) as any).jwt as string;
}

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = (s as any).fase2.equipo.direccion.jwt;
});

describe("prueba 45: asiste a un doctor", () => {
  it("ve y captura solo lo de su doctor, sigue en el equipo y no abre su práctica", async () => {
    const jwt = await registrarse(correo);
    const config = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    const rolEquipo = config.roles.find((r: any) => r.nombre === "Coordinación (prueba)");
    expect(rolEquipo).toBeTruthy();
    const A = s.doctores.A.documentId;

    // Solo dirección; un doctor no asiste a otro.
    expect((await api(s.usuarios.coord1.jwt, "POST", RUTA, { data: { email: correo, doctor: A } })).status).toBe(403);
    expect((await api(dir, "POST", RUTA, { data: { email: "esp2@prueba.invalid", doctor: A } })).status).toBe(400);

    // Sin rol del equipo: queda ligada pero avisa que aún no ve casos.
    const sinRol = await api(dir, "POST", RUTA, { data: { email: correo, doctor: A } });
    expect(sinRol.status).toBe(200);
    expect(sinRol.json.data.aviso).toMatch(/no tiene acceso a casos/);

    const r = await api(dir, "POST", RUTA, { data: { email: correo, doctor: A, rol: rolEquipo.id } });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ asisteA: { documentId: A }, rol: "Coordinación (prueba)", aviso: null });
    expect((await api(dir, "GET", "/operacion/configuracion")).json.data.asistentes.find((x: any) => x.email === correo)).toMatchObject({ asisteA: { documentId: A } });

    // Casos: solo los del doctor A; uno del B no existe para ella.
    const casos = await api(jwt, "GET", "/cases?populate=selected_doctor&pagination[pageSize]=100");
    expect(casos.status).toBe(200);
    expect(casos.json.data.length).toBeGreaterThan(0);
    // Su rol de prueba no lee fichas de doctor (selected_doctor sale vacío): se compara contra lo que ve el doctor A.
    const deA = (await api(s.usuarios.esp1.jwt, "GET", "/cases?pagination[pageSize]=100")).json.data.map((c: any) => c.documentId).sort();
    expect(casos.json.data.map((c: any) => c.documentId).sort()).toEqual(deA);
    expect(casos.json.meta.doctorAsignado).toMatchObject({ documentId: A, asistente: true });
    const deB = (await api(s.usuarios.esp2.jwt, "GET", "/cases?pagination[pageSize]=1")).json.data[0];
    expect(deB).toBeTruthy();
    expect((await api(jwt, "GET", `/cases/${deB.documentId}`)).status).not.toBe(200);

    // Captura una consulta: queda del doctor A, con ella de autora; no la liga a un caso del B.
    const nueva = await api(jwt, "POST", "/consultas", { data: { motivo: "Control sintético", caso: deB.documentId } });
    expect(nueva.status).toBe(200);
    expect(nueva.json.data.doctor?.documentId).toBe(A);
    expect(nueva.json.data.caso ?? null).toBeNull();
    const lista = await api(jwt, "GET", "/consultas");
    expect(lista.status).toBe(200);
    // El doctor A la ve; el B no.
    expect((await api(s.usuarios.esp1.jwt, "GET", `/consultas/${nueva.json.data.documentId}`)).status).toBe(200);
    expect((await api(s.usuarios.esp2.jwt, "GET", `/consultas/${nueva.json.data.documentId}`)).status).toBe(404);

    // Práctica: ve el día del doctor, pero no la abre.
    expect((await api(jwt, "GET", "/practicas/mia")).status).toBe(200);
    expect((await api(jwt, "POST", "/practicas/abrir", { data: { modalidad: "consultorio", llegadaEstimada: 15 } })).status).toBe(403);

    // Sigue en el equipo: el directorio no se le cierra (a un doctor sí).
    expect((await api(jwt, "GET", "/operacion/equipo")).status).toBe(200);

    // Se desliga: vuelve a no tener alcance de doctor.
    const quitar = await api(dir, "POST", RUTA, { data: { email: correo, doctor: null } });
    expect(quitar.status).toBe(200);
    expect(quitar.json.data.asisteA).toBeNull();
    expect((await api(jwt, "GET", "/practicas/mia")).status).toBe(403);
  });
});
