/**
 * Prueba 33 — Tablero del Dr. Parra contra Strapi local (semilla sintética):
 * disparo manual, entrega a dirección general y preguntas a supervisión.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 33: tablero", () => {
  it("a mano: entrega a dirección general y lo que falta va a supervisión (una vez por semana)", async () => {
    const r = await api(jwt("control"), "POST", "/operacion/rutinas/tablero", {});
    expect(r.status).toBe(200);
    const t = r.json.data.tablero;
    expect(t.entregas).toBe(1);
    expect(t.supervision).toMatch(/Rita/);
    expect(t.preguntas).toBeGreaterThan(0);
    expect(t.texto).toMatch(/ATENCIÓN Y COMERCIAL/);
    expect(t.texto).toMatch(/Prospectos a cirugía: \d+ abiertos/);

    const e = await api(jwt("direccion"), "GET", "/entregas?tipo=tablero");
    expect(e.json.data[0].titulo).toMatch(/^Tablero · semana/);

    const tareas = await api(jwt("control"), "GET", "/tareas?responsable=yo&tipo=control&estado=abiertas&pageSize=100");
    expect((tareas.json.data as any[]).some((x) => x.titulo.startsWith("Tablero: "))).toBe(true);

    const otra = await api(jwt("control"), "POST", "/operacion/rutinas/tablero", {});
    expect(otra.json.data.tablero.entregas).toBe(0);
    expect(otra.json.data.tablero.preguntas).toBe(0);
  });

  it("operativo no lo dispara", async () => {
    expect((await api(jwt("seguimiento"), "POST", "/operacion/rutinas/tablero", {})).status).toBe(403);
  });
});
