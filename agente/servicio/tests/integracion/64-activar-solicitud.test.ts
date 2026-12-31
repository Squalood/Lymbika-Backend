/**
 * Prueba 64 — Activación del médico general en tres pasos (30-dic-2026): registro corto con su
 * cédula, dirección la verifica y lo activa con un botón, y atiende sin perfil público.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

const marca = Date.now();
const nombre = `Médica Sintética Prueba${String(marca).replace(/\d/g, (n) => "abcdefghij"[Number(n)])}`;
const email = `general64.${marca}@prueba.invalid`;
let s: any;
let dir: string;
let jwt: string;
let cuenta: string;

const solicitar = (token: string, cambios: Record<string, string> = {}, foto = true) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ nombre, cedula: "12345678", whatsapp: "6561234567", consentimiento: "true", ...cambios })) f.append(k, v);
  if (foto) f.append("cedulaFoto", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "cedula.png");
  return fetch(`${STRAPI_URL}/api/operacion/solicitud-medico`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: f });
};
const conf = async () => (await api(dir, "GET", "/operacion/configuracion")).json.data;
const activar = (token: string, data: unknown) => api(token, "POST", `/operacion/configuracion/solicitudes/${cuenta}`, { data });

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  const r = await fetch(`${STRAPI_URL}/api/auth/local/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: `g64${marca}`, email, password: "Clave-sintetica-1" }) });
  jwt = ((await r.json()) as any).jwt;
});

describe("prueba 64: registro corto y activación", () => {
  it("pide cédula y foto; al mandarlas queda en revisión, sin acceso a pacientes", async () => {
    expect((await solicitar("falso")).status).toBe(401);
    // Al entrar la primera vez aún no manda sus datos.
    expect((await api(jwt, "POST", "/operacion/solicitud-medico")).json.data).toMatchObject({ estado: "en_revision", datos: null });
    expect((await solicitar(jwt, { cedula: "1" })).status).toBe(400);
    expect((await solicitar(jwt, {}, false)).status).toBe(400);
    const r = await solicitar(jwt);
    expect(r.status).toBe(200);
    expect(((await r.json()) as any).data).toMatchObject({ estado: "en_revision", correo: false, datos: { nombre, cedula: "12345678" } });
    const tareas = (await api(dir, "GET", "/tareas?tipo=administracion&estado=abiertas&pageSize=200")).json.data.filter((t: any) => String(t.titulo).includes(email));
    expect(tareas).toHaveLength(1);
    expect(tareas[0].titulo).toContain(nombre);
    expect((await api(jwt, "GET", "/cases")).status).toBe(403);
    expect((await api(jwt, "GET", "/consultas")).status).toBe(403);
  });

  it("dirección la ve con su cédula; solo dirección activa y solo diciendo que la verificó", async () => {
    const sol = (await conf()).solicitudesMedico.find((x: any) => x.email === email);
    expect(sol).toMatchObject({ nombre, cedula: "12345678", whatsapp: "6561234567", especialidad: "Medicina general", ficha: null });
    cuenta = sol.documentId;
    expect((await activar(jwt, { verificada: true })).status).toBe(403);
    expect((await activar(s.usuarios.coord1.jwt, { verificada: true })).status).toBe(403);
    expect((await activar(dir, {})).status).toBe(400);
    // Cambió la cédula después de que dirección la revisó: no se activa con la anterior.
    expect((await activar(dir, { verificada: true, cedula: "99999999" })).status).toBe(400);
  });

  it("un botón: entra, su cédula ya está en la receta y atiende sin perfil público", async () => {
    const dos = await Promise.all([activar(dir, { verificada: true, cedula: "12345678" }), activar(dir, { verificada: true, cedula: "12345678" })]);
    expect(dos.map((r) => r.status).sort()).toEqual([200, 400]);
    const r = dos.find((x) => x.status === 200)!;
    expect(r.json.data).toMatchObject({ listo: true, faltan: [] });
    const ficha = r.json.data.doctor.documentId;

    expect((await api(jwt, "GET", "/operacion/mi-acceso")).json.data).toMatchObject({ estado: "medico_activo" });
    expect((await api(jwt, "GET", "/operacion/mi-entorno")).json.data).toMatchObject({ acceso: "ok", doctorAsignado: { documentId: ficha } });
    expect((await api(jwt, "GET", "/consultas/doctor/membrete")).json.data.membrete).toMatchObject({ nombre, cedula: "12345678", especialidad: "Medicina general" });
    expect((await api(jwt, "GET", "/consultas/doctor/inicio?partes=hoy")).status).toBe(200);
    expect((await api(jwt, "GET", "/practicas/mia")).status).toBe(200);

    const nueva = await api(jwt, "POST", "/consultas", { data: { pacienteNombre: "Paciente Sintético Uno", motivo: "tos" } });
    expect(nueva.status).toBe(200);
    expect(nueva.json.data.doctor?.documentId).toBe(ficha);
    expect((await api(jwt, "PUT", `/consultas/${nueva.json.data.documentId}`, { data: { diagnostico: "faringitis" } })).status).toBe(200);

    // Solo lo suyo: ningún caso de otros, ni otro médico ve esta consulta.
    expect((await api(jwt, "GET", "/cases?pagination[pageSize]=100")).json.data).toEqual([]);
    expect((await api(s.usuarios.esp1.jwt, "GET", `/consultas/${nueva.json.data.documentId}`)).status).toBe(404);

    // Sin perfil público: no sale en el directorio. Ya no está pendiente y su tarea quedó hecha.
    const c = await conf();
    expect(c.doctores.some((d: any) => d.documentId === ficha)).toBe(false);
    expect(c.solicitudesMedico.some((x: any) => x.email === email)).toBe(false);
    expect(c.cuentasDoctor.find((x: any) => x.email === email)).toMatchObject({ puedeEntrar: true, perfilPublico: false });
    const abiertas = await api(dir, "GET", "/tareas?tipo=administracion&estado=abiertas&pageSize=200");
    expect(abiertas.json.data.some((t: any) => String(t.titulo).includes(email))).toBe(false);
  });
});
