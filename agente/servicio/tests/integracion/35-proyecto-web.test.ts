/** Prueba 35 — proyecto «Web y plataforma»: sus requisitos con las fechas de dirección existen al arrancar, una sola vez. */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 35: proyecto web", () => {
  it("7 requisitos con su fecha, del área técnica", async () => {
    const r = await api(f.equipo.control.jwt, "GET", "/operacion/proyectos");
    const p = r.json.data.find((x: any) => x.clave === "web-plataforma");
    expect(p?.nombre).toBe("Web y plataforma");
    expect(p.tareas).toHaveLength(7);
    expect(p.tareas.filter((t: any) => t.vencimiento === "2026-11-30")).toHaveLength(2);
    expect(p.tareas.find((t: any) => /landing principal/i.test(t.titulo))?.vencimiento).toBe("2026-11-30");
  });
});
