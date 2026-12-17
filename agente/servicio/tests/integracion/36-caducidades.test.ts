/** Prueba 36 — rutina de caducidades contra Strapi local: corre a mano y no falla sin lotes. */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 36: caducidades", () => {
  it("a mano devuelve el conteo y la línea del tablero", async () => {
    const r = await api(f.equipo.control.jwt, "POST", "/operacion/rutinas/caducidades", {});
    expect(r.status).toBe(200);
    expect(r.json.data.caducidades.linea).toMatch(/^Caducidades: /);
    expect(r.json.data.caducidades.tareas).toBeGreaterThanOrEqual(0);
  });
});
