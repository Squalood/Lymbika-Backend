/**
 * Prueba 64 — El médico resuelve sus atrasados con un toque (1-ene-2027, Dr. Parra). Datos sintéticos.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";
import { hoyJuarez, sumarDias } from "../fixtures/casos-sinteticos.mjs";

let dir: string, coord: string, cirujano: string, otro: string;
const hoy = hoyJuarez();
const resolver = (jwt: string, casos: string[], que: string, opKey: string, fecha?: string) => api(jwt, "POST", "/consultas/doctor/atrasados", { data: { casos, que, opKey, ...(fecha ? { fecha } : {}) } });
const situacion = async (caso: string) => (await api(cirujano, "GET", "/consultas/doctor/casos")).json.data.find((c: any) => c.caso === caso);
const enCaso = async (caso: string) => Object.fromEntries((await api(dir, "GET", `/tareas?caso=${caso}&pageSize=100`)).json.data.map((t: any) => [t.titulo, t]));

async function alta(nombre: string, telefono: string) {
  const r = await api(cirujano, "POST", "/consultas/doctor/coordinar", { data: { opKey: `prueba64:${telefono}`, necesidades: [{ tipo: "seguimiento" }], pacienteNombre: nombre, pacienteTelefono: telefono, consentimiento: true } });
  expect(r.status).toBe(200);
  return r.json.data.caso as string;
}
async function tarea(caso: string, titulo: string, tipoTrabajo: string) {
  const r = await api(dir, "POST", "/tareas", { data: { caso, titulo, tipoTrabajo, vencimiento: sumarDias(hoy, -3), opKey: `prueba64:${caso}:${tipoTrabajo}` } });
  expect(r.status).toBeLessThan(300);
}

beforeAll(async () => {
  await exigirStrapi();
  const s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  coord = s.fase2.equipo.cotizaciones.jwt;
  cirujano = s.usuarios.esp1.jwt;
  otro = s.usuarios.esp2.jwt;
});

describe("prueba 64: atrasados del médico", () => {
  it("atendido: cierra su seguimiento, deja cotización al equipo y ya no le sale atrasado; repetir no duplica; deshacer regresa", async () => {
    const caso = await alta("Paciente Sintético Atrasado", "6560006401");
    await tarea(caso, "Dar seguimiento: revisión sintética", "seguimiento");
    await tarea(caso, "Preparar cotización sintética", "cotizacion");
    expect((await situacion(caso)).atrasado).toBeTruthy();
    for (let i = 0; i < 2; i++) expect((await resolver(cirujano, [caso], "atendido", "prueba64:uno-a")).json.data).toMatchObject({ listos: 1 });
    expect(await situacion(caso)).toMatchObject({ atrasado: null, atencion: false });
    let t = await enCaso(caso);
    expect(t["Dar seguimiento: revisión sintética"]?.estado ?? "cancelada").toBe("cancelada");
    expect(t["Preparar cotización sintética"].estado).toBe("pendiente");
    const bit = (await api(coord, "GET", `/actividades?caso=${caso}&pageSize=100`)).json.data.filter((x: any) => /ya atendido/.test(x.texto ?? ""));
    expect(bit).toHaveLength(1);
    expect((await resolver(cirujano, [caso], "deshacer", "prueba64:uno-b")).json.data.listos).toBe(1);
    expect((await situacion(caso)).atrasado).toBeTruthy();
    t = await enCaso(caso);
    expect(t["Dar seguimiento: revisión sintética"].estado).toBe("pendiente");
  });

  it("mover: lo vencido queda en la fecha nueva", async () => {
    const caso = await alta("Paciente Sintético Mover", "6560006402");
    await tarea(caso, "Dar seguimiento: revisión sintética", "seguimiento");
    expect((await resolver(cirujano, [caso], "mover", "prueba64:mv-00", sumarDias(hoy, -1))).status).toBe(400);
    const f = sumarDias(hoy, 7);
    expect((await resolver(cirujano, [caso], "mover", "prueba64:mv-01", f)).json.data.listos).toBe(1);
    expect((await enCaso(caso))["Dar seguimiento: revisión sintética"].vencimiento).toBe(f);
    expect((await situacion(caso)).atrasado).toBeNull();
  });

  it("operado: cirugía pasada se registra y pasa a seguimiento; deshacer la regresa", async () => {
    const caso = await alta("Paciente Sintético Operado", "6560006403");
    const dia = sumarDias(hoy, -5);
    expect((await api(coord, "PUT", `/cases/${caso}`, { data: { surgeryDate: `${dia}T18:00:00.000Z`, estado: "scheduled" } })).status).toBe(200);
    expect((await situacion(caso)).atrasado).toMatchObject({ desde: dia, cirugia: true });
    expect((await resolver(cirujano, [caso], "operado", "prueba64:op-00", sumarDias(hoy, 1))).status).toBe(400);
    expect((await resolver(cirujano, [caso], "operado", "prueba64:op-01", dia)).json.data.listos).toBe(1);
    expect(await situacion(caso)).toMatchObject({ atrasado: null, etapa: "En seguimiento" });
    expect((await resolver(cirujano, [caso], "deshacer", "prueba64:op-02")).json.data.listos).toBe(1);
    expect(await situacion(caso)).toMatchObject({ atrasado: { cirugia: true }, etapa: "Programado" });
    // «Cambiar fecha» de una cirugía avisa a Lymbika y deja de salir atrasada.
    expect((await resolver(cirujano, [caso], "mover", "prueba64:op-03", sumarDias(hoy, 10))).json.data.listos).toBe(1);
    expect((await situacion(caso)).atrasado?.cirugia ?? false).toBe(false);
  });

  it("solo el médico del caso: otro médico no, el equipo no, sin sesión no", async () => {
    const caso = await alta("Paciente Sintético Ajeno", "6560006404");
    expect((await resolver(otro, [caso], "atendido", "prueba64:aj-01")).json.data.listos).toBe(0);
    expect((await resolver(coord, [caso], "atendido", "prueba64:aj-02")).status).toBe(403);
    expect([401, 403]).toContain((await fetch(`${STRAPI_URL}/api/consultas/doctor/atrasados`, { method: "POST" })).status);
  });
});
