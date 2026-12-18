/**
 * Prueba 40 — modo práctica del doctor contra Strapi local (semilla sintética):
 * en camino → llegó → cerró, una sola abierta por doctor, registro, panel del equipo,
 * página pública solo con estado y hora estimada, y quién no entra.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL as STRAPI, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: ReturnType<typeof semilla>;
const publico = async (q: string) => {
  const r = await fetch(`${STRAPI}/api/practicas/publico?doctores=${q}`);
  return { status: r.status, json: (await r.json().catch(() => null)) as any };
};

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  // Reintentos sobre la misma BD: cada doctor empieza sin práctica abierta.
  for (const u of [s.usuarios.esp1, s.usuarios.esp2]) await api(u.jwt, "POST", "/practicas/cerrar", {});
});

describe("prueba 40: modo práctica", () => {
  it("en camino con hora estimada; la página pública solo ve eso", async () => {
    const r = await api(s.usuarios.esp1.jwt, "POST", "/practicas/abrir", { data: { minutos: 30, doctor: "otro", estado: "cerrada" } });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ estado: "en_camino", modalidad: "consultorio", llegoEn: null });
    expect(r.json.data.llegadaEstimada).toBeTruthy();
    const p = await publico("dr-sintetico-a,dr-sintetico-b");
    expect(p.status).toBe(200);
    expect(p.json.data[0]).toEqual({ slug: "dr-sintetico-a", estado: "en_camino", modalidad: "consultorio", llegadaEstimada: r.json.data.llegadaEstimada });
    expect(p.json.data[1]).toEqual({ slug: "dr-sintetico-b", estado: "sin_practica", modalidad: null, llegadaEstimada: null });
  });

  it("abrir otra vez actualiza la misma; llegó y cerró quedan en el registro", async () => {
    const otra = await api(s.usuarios.esp1.jwt, "POST", "/practicas/abrir", { data: { minutos: 10 } });
    const llego = await api(s.usuarios.esp1.jwt, "POST", "/practicas/llegue", {});
    expect(llego.json.data.estado).toBe("activa");
    expect(llego.json.data.llegoEn).toBeTruthy();
    expect(llego.json.data.documentId).toBe(otra.json.data.documentId);
    expect((await publico("dr-sintetico-a")).json.data[0]).toMatchObject({ estado: "activa", llegadaEstimada: null });
    const cerro = await api(s.usuarios.esp1.jwt, "POST", "/practicas/cerrar", {});
    expect(cerro.json.data.estado).toBe("cerrada");
    expect(cerro.json.data.eventos.map((e: any) => e.tipo)).toEqual(["en_camino", "cambio", "llego", "cerro"]);
    const mia = await api(s.usuarios.esp1.jwt, "GET", "/practicas/mia");
    expect(mia.json.data.abierta).toBeNull();
    expect(mia.json.data.doctor).toMatchObject({ slug: "dr-sintetico-a", nombre: "Dr. Sintético A" });
    expect(mia.json.data.registro[0]).toMatchObject({ documentId: cerro.json.data.documentId, estado: "cerrada" });
    expect((await api(s.usuarios.esp1.jwt, "POST", "/practicas/cerrar", {})).status).toBe(400);
  });

  it("videollamada sin hora de llegada; minutos fuera de rango se rechazan", async () => {
    expect((await api(s.usuarios.esp2.jwt, "POST", "/practicas/abrir", { data: { minutos: 500 } })).status).toBe(400);
    const v = await api(s.usuarios.esp2.jwt, "POST", "/practicas/abrir", { data: { modalidad: "videollamada" } });
    expect(v.json.data).toMatchObject({ estado: "activa", modalidad: "videollamada", llegadaEstimada: null });
  });

  it("el equipo ve el panel, un doctor no; quien no es doctor no abre práctica", async () => {
    expect((await api(s.usuarios.esp1.jwt, "GET", "/practicas/equipo")).status).toBe(403);
    const panel = await api(s.usuarios.coord1.jwt, "GET", "/practicas/equipo");
    expect(panel.status).toBe(200);
    expect(panel.json.data.length).toBeGreaterThanOrEqual(2);
    expect(panel.json.data[0].doctor.nombre).toMatch(/Sintético/);
    expect((await api(s.usuarios.coord1.jwt, "POST", "/practicas/abrir", { data: {} })).status).toBe(403);
    expect((await publico("")).status).toBe(400);
  });
});
