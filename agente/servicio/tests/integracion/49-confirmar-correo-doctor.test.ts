/**
 * Prueba 49 — «Activar» con un correo sin confirmar (26-dic-2026, Dr. Parra: «hoy "Activar"
 * rechaza la cuenta si el correo no está confirmado; que dirección lo confirme ahí mismo, con la
 * pregunta "¿Confirmas que este correo es del doctor?", y que quede en la bitácora»).
 * Strapi local, datos sintéticos de la semilla (fase2.porActivar).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let dir: string;
let p: { doctor: string; email: string };
const activar = (jwt: string, extra: Record<string, unknown> = {}) => api(jwt, "POST", "/operacion/configuracion/doctores", { data: { email: p.email, doctor: p.doctor, ...extra } });
const cuentaDe = async () => ((await api(dir, "GET", "/operacion/configuracion")).json.data.cuentasDoctor as any[]).find((c) => c.doctor.documentId === p.doctor);

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  p = s.fase2.porActivar;
});

describe("prueba 49: dirección confirma el correo del doctor al activarlo", () => {
  it("sin confirmar: pregunta y no escribe nada", async () => {
    const r = await activar(dir);
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ requiereConfirmarCorreo: true, pregunta: "¿Confirmas que este correo es del doctor?", listo: false, email: p.email });
    // Nada cambió: la ficha sigue sin cuenta.
    expect(await cuentaDe()).toBeUndefined();
    // Un «confirmarCorreo» que no es exactamente true no confirma.
    expect((await activar(dir, { confirmarCorreo: "si" })).json.data).toMatchObject({ requiereConfirmarCorreo: true });
    expect(await cuentaDe()).toBeUndefined();
  });

  it("alguien que no es dirección no puede confirmar ni activar", async () => {
    expect((await activar(s.usuarios.coord1.jwt, { confirmarCorreo: true })).status).toBe(403);
    expect((await activar(s.fase2.equipo.agenda.jwt, { confirmarCorreo: true })).status).toBe(403);
    expect(await cuentaDe()).toBeUndefined();
  });

  it("con la confirmación: confirma, liga, deja entrar y lo anota en la bitácora", async () => {
    const r = await activar(dir, { confirmarCorreo: true });
    expect(r.status).toBe(200);
    expect(r.json.data.requiereConfirmarCorreo).toBeUndefined();
    expect(r.json.data).toMatchObject({ listo: true, faltan: [] });
    expect(await cuentaDe()).toMatchObject({ email: p.email, puedeEntrar: true, faltan: [] });

    const bitacora = (await api(dir, "GET", "/operacion/configuracion")).json.data.bitacora as any[];
    const linea = bitacora.find((b) => String(b.texto).includes(`correo ${p.email} confirmado por dirección`));
    expect(linea).toBeTruthy();
    expect(linea.autor).toBeTruthy();

    // Ya confirmada, volver a activar no pregunta otra vez.
    expect((await activar(dir)).json.data).toMatchObject({ listo: true });
  });
});
