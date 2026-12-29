/**
 * Prueba 58 — Inicio del médico en una sola lectura (28-dic-2026, Dr. Parra: «lenta»).
 * `GET /consultas/doctor/inicio` devuelve lo mismo que las lecturas separadas, con los mismos
 * permisos: nadie ve más por pedirlo junto. Datos sintéticos.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

const sinHora = (x: any) => JSON.parse(JSON.stringify(x, (k, v) => (["generadoEn", "ahora", "hoy"].includes(k) ? undefined : v)));

describe("prueba 58: Inicio en una sola lectura", () => {
  it("devuelve lo mismo que cada lectura por separado", async () => {
    const jwt = s.usuarios.esp1.jwt;
    const r = await api(jwt, "GET", "/consultas/doctor/inicio");
    expect(r.status).toBe(200);
    const d = r.json.data;
    for (const [parte, ruta] of [
      ["membrete", "/consultas/doctor/membrete"],
      ["consultas", "/consultas"],
      ["casos", "/consultas/doctor/casos"],
      ["resumen", "/consultas/doctor/resumen"],
      ["clinica", "/consultas/doctor/clinica"],
      ["primeraVez", "/consultas/doctor/primera-vez"],
      ["perfil", "/paquetes-cirugia/mi-perfil"],
      ["paquetes", "/paquetes-cirugia"],
      ["practica", "/practicas/mia"],
    ] as const) {
      const sola = await api(jwt, "GET", ruta);
      expect(d[parte].ok, parte).toBe(sola.status === 200);
      if (sola.status === 200) expect(sinHora(d[parte].data), parte).toEqual(sinHora(sola.json.data));
    }
    // Cirugías: la vista del paquete de los primeros casos, igual que pedirla caso por caso.
    expect(d.cirugias.ok).toBe(true);
    const primera = d.cirugias.data[0];
    const vista = await api(jwt, "GET", `/paquetes-cirugia/caso/${primera.caso}`);
    expect(sinHora(primera.vista)).toEqual(vista.status === 200 ? sinHora(vista.json.data) : null);
  });

  it("partes=hoy trae solo lo de arriba y partes=resto lo de abajo", async () => {
    const hoy = (await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/inicio?partes=hoy")).json.data;
    expect(Object.keys(hoy).sort()).toEqual(["avisos", "casos", "cirugias", "consultas", "membrete", "perfil", "practica"]);
    const resto = (await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/inicio?partes=resto")).json.data;
    expect(Object.keys(resto).sort()).toEqual(["clinica", "paquetes", "primeraVez", "resumen"]);
  });

  it("conserva los permisos: sin ficha de doctor, lo del médico sale negado; sin sesión, 401/403", async () => {
    const coord = await api(s.usuarios.coord1.jwt, "GET", "/consultas/doctor/inicio?partes=hoy");
    expect(coord.status).toBe(200);
    const sola = await api(s.usuarios.coord1.jwt, "GET", "/consultas/doctor/membrete");
    expect(coord.json.data.membrete.ok).toBe(sola.status === 200);
    expect(coord.json.data.consultas.ok).toBe((await api(s.usuarios.coord1.jwt, "GET", "/consultas")).status === 200);
    // Los casos del doctor B (salvo el que B refirió a A) no aparecen en los del doctor A, igual que por separado.
    const casosA = (await api(s.usuarios.esp1.jwt, "GET", "/consultas/doctor/inicio?partes=hoy")).json.data.casos.data.map((c: any) => c.caso);
    const casosB = (await api(s.usuarios.esp2.jwt, "GET", "/consultas/doctor/casos")).json.data.map((c: any) => c.caso);
    expect(casosB.length).toBeGreaterThan(0);
    expect(casosA.filter((c: string) => casosB.includes(c) && c !== s.fase2.proactivo.referidoB)).toEqual([]);
    expect([401, 403]).toContain((await api("", "GET", "/consultas/doctor/inicio")).status);
  });
});
