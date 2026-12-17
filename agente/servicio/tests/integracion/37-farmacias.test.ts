/** Prueba 37 — revisión de farmacias contra Strapi local: corre a mano y devuelve una revisión por farmacia activa. */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 37: farmacias", () => {
  it("a mano: una revisión por farmacia activa, con sus líneas", async () => {
    const r = await api(f.equipo.control.jwt, "POST", "/operacion/rutinas/farmacias", {});
    expect(r.status).toBe(200);
    const x = r.json.data.farmacias;
    expect(x.farmacias).toBe(x.revisiones.length);
    for (const rev of x.revisiones) expect(rev.lineas[0]).toMatch(/^Ventas 7 días: /);
  });
});
