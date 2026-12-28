/**
 * Prueba 50 — Primera vez del médico y paciente de EJEMPLO (26-dic-2026, Dr. Parra: «prueba con
 * un paciente de ejemplo marcado como EJEMPLO, que no cuenta en reportes ni avisa al equipo»;
 * «guarda el avance por cuenta»). Strapi local, datos sintéticos. Usa al doctor B (esp2).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let doc: string;
let dir: string;
let ejemplo = "";
const consultasHoy = async () => (await api(dir, "GET", "/operacion/panorama")).json.data.pacientes.consultasHoy as number;
const tareasDe = async () => ((await api(dir, "GET", "/tareas?estado=abiertas&pageSize=500")).json.data as any[]).length;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  doc = s.usuarios.esp2.jwt;
  dir = s.fase2.equipo.direccion.jwt;
});

describe("prueba 50: primera vez del médico", () => {
  it("«Saltar» se guarda por cuenta y no afecta a otro médico", async () => {
    expect((await api(doc, "GET", "/consultas/doctor/primera-vez")).json.data).toMatchObject({ saltada: false, saltadaEn: null, ejemplo: null });
    expect((await api(doc, "PUT", "/consultas/doctor/primera-vez", { data: { saltada: "si" } })).status).toBe(400);
    const r = await api(doc, "PUT", "/consultas/doctor/primera-vez", { data: { saltada: true } });
    expect(r.status).toBe(200);
    expect(r.json.data.saltada).toBe(true);
    expect((await api(doc, "GET", "/consultas/doctor/primera-vez")).json.data.saltada).toBe(true);
    expect((await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/primera-vez")).json.data.saltada).toBe(false);
    // Volver a verla la reabre.
    expect((await api(doc, "PUT", "/consultas/doctor/primera-vez", { data: { saltada: false } })).json.data).toEqual({ saltada: false, saltadaEn: null });
    // Sin sesión o sin ser médico, no.
    expect((await api("no-es-un-jwt", "GET", "/consultas/doctor/primera-vez")).status).toBe(401);
    expect((await api(s.fase2.equipo.agenda.jwt, "GET", "/consultas/doctor/primera-vez")).status).toBe(403);
  });

  it("el paciente de EJEMPLO: marcado, sin caso ni teléfono, y uno solo por cuenta", async () => {
    const antes = await consultasHoy();
    const caso = s.casos.F11;
    const r = await api(doc, "POST", "/consultas", { data: { esEjemplo: true, pacienteNombre: "Juan Real", pacienteTelefono: "6560000123", caso } });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ esEjemplo: true, pacienteNombre: "EJEMPLO · Paciente de prueba", pacienteTelefono: null, caso: null });
    ejemplo = r.json.data.documentId;
    // Otra vez: el mismo, no uno nuevo.
    expect((await api(doc, "POST", "/consultas", { data: { esEjemplo: true } })).json.data.documentId).toBe(ejemplo);
    // Editarlo no le pone caso ni teléfono ni lo desmarca.
    const e = await api(doc, "PUT", `/consultas/${ejemplo}`, { data: { diagnostico: "Faringitis (ejemplo)", pacienteTelefono: "6560000123", caso, esEjemplo: false, pacienteNombre: "Ana" } });
    expect(e.status).toBe(200);
    expect(e.json.data).toMatchObject({ esEjemplo: true, pacienteNombre: "EJEMPLO · Ana", pacienteTelefono: null, caso: null, diagnostico: "Faringitis (ejemplo)" });
    // No cuenta en el panorama de dirección.
    expect(await consultasHoy()).toBe(antes);
    // La lista del médico lo trae marcado.
    const lista = (await api(doc, "GET", "/consultas")).json.data as any[];
    expect(lista.find((c) => c.documentId === ejemplo)?.esEjemplo).toBe(true);
    // Avance: ya lo probó.
    expect((await api(doc, "GET", "/consultas/doctor/primera-vez")).json.data.ejemplo).toEqual({ documentId: ejemplo, probado: true });
  });

  it("no sale a nadie: sin farmacia, seguimiento, referencia ni «Coordinar», y no crea tareas", async () => {
    const antes = await tareasDe();
    const farmacia = "x"; // el ejemplo se rechaza antes de buscar farmacia
    for (const [ruta, data] of [
      [`/consultas/${ejemplo}/pedido`, { farmacia }],
      [`/consultas/${ejemplo}/seguimiento`, { fecha: "2027-01-05", mensaje: "¿Cómo sigue?" }],
      [`/consultas/${ejemplo}/referir`, { especialidad: "Cardiología", motivo: "Prueba" }],
      [`/consultas/${ejemplo}/coordinar`, { opKey: "ejemplo-coordinar-1", necesidades: [{ tipo: "cotizacion" }] }],
    ] as const) {
      const r = await api(doc, "POST", ruta, { data });
      expect(r.status, ruta).toBe(400);
      expect(r.json.error.message).toMatch(/EJEMPLO/);
    }
    expect(await tareasDe()).toBe(antes);
  });

  it("una consulta normal sigue contando", async () => {
    const antes = await consultasHoy();
    const r = await api(doc, "POST", "/consultas", { data: { pacienteNombre: "Paciente Sintético Normal" } });
    expect(r.status).toBe(200);
    expect(r.json.data.esEjemplo).toBe(false);
    expect(await consultasHoy()).toBe(antes + 1);
  });
});
