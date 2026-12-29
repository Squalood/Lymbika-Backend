/**
 * Prueba 43 — Activar doctor (Configuración › Doctores): la cuenta que ya se
 * registró queda ligada a su ficha y con rol en una sola escritura, y ve solo
 * sus casos. Strapi local con datos sintéticos (fase 2).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

const RUTA = "/operacion/configuracion/doctores";
const marca = Date.now();
const correo = `dr.nuevo.${marca}@prueba.invalid`;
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
const configuracion = async () => (await api(dir, "GET", "/operacion/configuracion")).json.data;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
});

describe("prueba 43: activar doctor", () => {
  it("liga la cuenta ya registrada a su ficha, con el rol de los doctores, y solo ve lo suyo", async () => {
    const jwt = await registrarse(correo);
    expect((await api(jwt, "GET", "/practicas/mia")).status).toBe(403);

    const antes = await configuracion();
    expect(antes.cuentasDoctor.map((c: any) => c.doctor.documentId)).toContain(s.doctores.A.documentId);
    expect(antes.roles.find((r: any) => r.id === antes.rolDoctor)?.nombre).toBe("Especialista (prueba)");
    const usados = new Set(antes.cuentasDoctor.map((c: any) => c.doctor.documentId));
    // Las fichas de la prueba 49 (cuenta sin confirmar) y de la 57 (dirección que atiende) quedan para esas pruebas.
    const ficha = antes.doctores.find((d: any) => !usados.has(d.documentId) && d.documentId !== s.fase2.porActivar?.doctor && d.documentId !== s.fase2.vistaMedico?.doctor && d.documentId !== s.fase2.perfilCedula?.doctor);
    expect(ficha).toBeTruthy();

    // Solo dirección, y una cuenta por ficha.
    expect((await api(s.usuarios.coord1.jwt, "POST", RUTA, { data: { email: correo, doctor: ficha.documentId } })).status).toBe(403);
    expect((await api(dir, "POST", RUTA, { data: { email: correo, doctor: s.doctores.A.documentId } })).status).toBe(400);
    expect((await api(jwt, "GET", "/practicas/mia")).status).toBe(403);

    // Mayúsculas y espacios del correo no importan.
    const r = await api(dir, "POST", RUTA, { data: { email: ` ${correo.replace("dr.", "Dr.")} `, doctor: ficha.documentId } });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ email: correo, doctor: { documentId: ficha.documentId }, rol: "Especialista (prueba)" });

    // La misma sesión ya es de doctor, con sus casos y nada más.
    const mia = await api(jwt, "GET", "/practicas/mia");
    expect(mia.status).toBe(200);
    expect(mia.json.data.doctor.documentId).toBe(ficha.documentId);
    expect((await api(jwt, "GET", "/consultas/doctor/membrete")).status).toBe(200);
    const casos = await api(jwt, "GET", "/cases?populate=selected_doctor&pagination[pageSize]=100");
    expect(casos.status).toBe(200);
    expect(casos.json.data.every((c: any) => c.selected_doctor?.documentId === ficha.documentId)).toBe(true);
    expect((await api(jwt, "GET", `/cases/${Object.values(s.casos)[0]}`)).status).not.toBe(200);

    // El directorio del personal (correos y WhatsApp) no es para él; para el equipo sigue igual.
    expect((await api(jwt, "GET", "/operacion/equipo")).status).toBe(403);
    expect((await api(s.usuarios.coord1.jwt, "GET", "/operacion/equipo")).status).toBe(200);
    // «Mis pacientes»: solo lo suyo y nada del equipo.
    const trabajo = (await api(jwt, "GET", "/operacion/mi-trabajo")).json.data;
    expect(trabajo).toMatchObject({ perfil: "medico", nuevosEspecialistas: null, escalados: null });

    const despues = await configuracion();
    expect(despues.cuentasDoctor.find((c: any) => c.email === correo)).toMatchObject({ activo: true, doctor: { documentId: ficha.documentId } });
    expect(despues.bitacora.some((b: any) => b.texto.includes("Doctores") && b.texto.includes(correo))).toBe(true);
    // La contraseña sigue sirviendo (la escritura no la toca) y repetir no falla.
    const login = await fetch(`${STRAPI_URL}/api/auth/local`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: correo, password: "Clave-sintetica-1" }) });
    expect(login.status).toBe(200);
    expect((await api(dir, "POST", RUTA, { data: { email: correo, doctor: ficha.documentId } })).status).toBe(200);
  });

  // Desde el 28-dic-2026 dirección sí puede ligarse a su ficha (ve todo en dirección y solo lo suyo
  // en su vista de médico; prueba 57). Supervisión sigue rechazada: perdería la vista de los demás.
  it("no activa correos sin cuenta, fichas inexistentes ni cuentas de supervisión", async () => {
    const ficha = (await configuracion()).doctores[0].documentId;
    const sinCuenta = await api(dir, "POST", RUTA, { data: { email: `nadie.${marca}@prueba.invalid`, doctor: ficha } });
    expect(sinCuenta.status).toBe(400);
    expect(JSON.stringify(sinCuenta.json)).toContain("No hay ninguna cuenta");
    expect((await api(dir, "POST", RUTA, { data: { email: correo, doctor: "x" } })).status).toBe(400);
    const supervision = (await configuracion()).equipo.find((p: any) => p.nivel === "control");
    const r = await api(dir, "POST", RUTA, { data: { email: supervision.email, doctor: ficha } });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.json)).toContain("supervisión");
  });
});
