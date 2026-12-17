/**
 * Prueba 30 — Vigía contra Strapi local con la semilla de fase 2 (datos
 * sintéticos). El Strapi de pruebas corre sin VIGIA_MODO (apagado): el disparo
 * manual corre en sombra, es decir, lee los datos y deja el reporte solo a
 * dirección general, sin crear tareas. El modo activo (tareas) lo cubren las
 * unitarias de vigia.test.ts.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 30: vigía", () => {
  // 30 h después de ahora: los casos nuevos de la semilla ya llevan más de 2 h sin contacto.
  const ahora = new Date(Date.now() + 30 * 3_600_000).toISOString();

  it("apagado, a mano corre en sombra: reporte solo para dirección general y ninguna tarea", async () => {
    const r = await api(jwt("control"), "POST", "/operacion/rutinas/vigia", { ahora });
    expect(r.status).toBe(200);
    const v = r.json.data.vigia;
    expect(v.modo).toBe("sombra");
    expect(v.tareasCreadas).toBe(0);
    expect(v.hallazgos).toBeGreaterThan(0);
    expect(v.entregas).toBe(1);

    const e = await api(jwt("direccion"), "GET", "/entregas?tipo=vigia");
    expect(e.status).toBe(200);
    const reporte = e.json.data[0];
    expect(reporte.titulo).toMatch(/^Vigía /);
    expect(reporte.correo).toBe("solo_panel");
    expect(reporte.contenido.notas.join(" ")).toMatch(/Modo sombra/);
    // Sin teléfonos de pacientes (10 dígitos sueltos; los ids de la semilla tienen 13) en lo que se guarda.
    expect(JSON.stringify(reporte.contenido)).not.toMatch(/(?<!\d)\d{10}(?!\d)/);
  });

  it("nadie más recibe el reporte en sombra", async () => {
    for (const u of ["control", "seguimiento", "direccionmedica"]) {
      const e = await api(jwt(u), "GET", "/entregas?tipo=vigia");
      expect(e.json.data ?? []).toHaveLength(0);
    }
  });

  it("el mismo horario no se entrega dos veces", async () => {
    const r = await api(jwt("control"), "POST", "/operacion/rutinas/vigia", { ahora });
    expect(r.json.data.vigia.entregas).toBe(0);
  });

  it("solo control, datos o dirección lo disparan", async () => {
    expect((await api(jwt("seguimiento"), "POST", "/operacion/rutinas/vigia", { ahora })).status).toBe(403);
  });
});
