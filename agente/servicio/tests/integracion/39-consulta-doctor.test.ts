/**
 * Prueba 39 — consulta del doctor contra Strapi local (semilla sintética):
 * crear con folio, editar, quién la ve, seguimiento (tarea + WhatsApp),
 * referencia, dictado simulado y que el POS no entra sin permiso de ventas.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: ReturnType<typeof semilla>;
let id = "";

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 39: consulta del doctor", () => {
  it("el doctor crea la consulta con folio y la edita", async () => {
    const r = await api(s.usuarios.esp1.jwt, "POST", "/consultas", { data: { pacienteNombre: "Paciente Prueba Uno", pacienteTelefono: "6560000199", motivo: "Tos", autor: 1 } });
    expect(r.status).toBe(200);
    expect(r.json.data.folio).toMatch(/^CON-\d{4}-\d{6}$/);
    expect(r.json.data.estado).toBe("borrador");
    id = r.json.data.documentId;
    const u = await api(s.usuarios.esp1.jwt, "PUT", `/consultas/${id}`, { data: { diagnostico: "Dx de prueba", receta: [{ nombre: "Paracetamol", cantidad: 2 }], signos: { temp: "38" } } });
    expect(u.status).toBe(200);
    expect(u.json.data.receta[0]).toMatchObject({ nombre: "Paracetamol", cantidad: 2 });
  });

  it("otro doctor no la ve y coordinación no entra", async () => {
    expect((await api(s.usuarios.esp2.jwt, "GET", `/consultas/${id}`)).status).toBe(404);
    expect((await api(s.usuarios.coord1.jwt, "GET", "/consultas")).status).toBe(403);
    const lista = await api(s.usuarios.esp1.jwt, "GET", "/consultas?q=Prueba%20Uno");
    expect(lista.json.data.some((c: any) => c.documentId === id)).toBe(true);
  });

  it("seguimiento: se guarda, deja tarea y da el WhatsApp para que lo mande el doctor", async () => {
    const r = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/seguimiento`, { data: { fecha: "2099-01-05", mensaje: "¿Cómo sigue de la tos?" } });
    expect(r.status).toBe(200);
    expect(r.json.whatsapp).toMatch(/^https:\/\/wa\.me\/526560000199\?text=/);
    expect(r.json.data.seguimientos).toHaveLength(1);
    expect(r.json.data.seguimientos[0].tarea).toBeTruthy();
    const otra = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/seguimiento`, { data: { fecha: "2020-01-01", mensaje: "x" } });
    expect(otra.status).toBe(400);
  });

  it("referir agrega la hoja de referencia", async () => {
    const r = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/referir`, { data: { especialidad: "Cardiología", motivo: "Soplo a valorar" } });
    expect(r.status).toBe(200);
    expect(r.json.data.documentos.at(-1)).toMatchObject({ tipo: "referencia", titulo: "Referencia a Cardiología" });
    expect(r.json.tarea).toBeTruthy();
  });

  it("datos del consultorio traen la farmacia por omisión (sin farmacias en la semilla: null)", async () => {
    const r = await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/membrete");
    expect(r.status).toBe(200);
    expect(r.json.data).toHaveProperty("farmaciaPorOmision", null);
  });

  it("dictado simulado acomoda los campos; pedido pide farmacia activa", async () => {
    const d = await api(s.usuarios.esp1.jwt, "POST", "/consultas/doctor/dictado", { data: { texto: "Paciente con dolor de garganta de tres días, temperatura 37.8", simular: "ok" } });
    expect(d.status).toBe(200);
    expect(d.json.data.campos.motivo).toBeTruthy();
    expect((await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/pedido`, { data: { farmacia: "noexiste000000000000000" } })).status).toBe(400);
  });

  it("agente simulado: ordena lo revuelto en un plan sin guardar nada; otro doctor no entra", async () => {
    const antes = (await api(s.usuarios.esp1.jwt, "GET", `/consultas/${id}`)).json.data.documentos?.length ?? 0;
    const r = await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/agente`, { data: { mensaje: "masculino 45 años garganta 3 días 38 de fiebre, paracetamol c/8 3 días, incapacidad 3 días, revisión en una semana", simular: "ok" } });
    expect(r.status).toBe(200);
    expect(r.json.data.respuesta).toBeTruthy();
    expect(r.json.data.recetaAgregar[0].nombre).toBe("Paracetamol");
    expect(r.json.data.documentos[0]).toMatchObject({ tipo: "incapacidad", dias: 3 });
    expect(r.json.data.seguimiento).toMatchObject({ dias: 7 });
    expect(r.json.data.productos).toHaveLength(1);
    const c = await api(s.usuarios.esp1.jwt, "GET", `/consultas/${id}`);
    expect(c.json.data.documentos?.length ?? 0).toBe(antes);
    expect((await api(s.usuarios.esp2.jwt, "POST", `/consultas/${id}/agente`, { data: { mensaje: "hola doctor", simular: "ok" } })).status).toBe(404);
    expect((await api(s.usuarios.esp1.jwt, "POST", `/consultas/${id}/agente`, { data: { mensaje: "garganta", simular: "falla" } })).status).toBeGreaterThanOrEqual(400);
  });

  it("el POS sin permiso de ventas no entra a los pedidos", async () => {
    expect((await api(s.usuarios.esp1.jwt, "GET", "/consultas/pos/pedidos?farmacia=abcdefghijklmnopqrstuvwx")).status).toBe(403);
  });
});
