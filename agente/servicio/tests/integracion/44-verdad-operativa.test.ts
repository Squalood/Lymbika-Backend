/**
 * Prueba 44 — verdad operativa del POS contra Strapi local (21-dic-2026, P0:
 * «¿cómo nos fue hoy?» daba el doble). La semilla crea 2 ventas válidas, 1
 * cancelada y una caja abierta, publicadas como lo hace el POS (Strapi 5 deja
 * dos filas por documento). El panorama y los cortes deben contarlas una vez.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!(semilla() as any).fase2?.pos)("prueba 44: verdad operativa", () => {
  it("la base sí guarda cada venta dos veces (borrador y publicada): es la causa", () => {
    expect(f.pos.filasVentas).toBe(6);
  });

  it("panorama: 2 ventas y $350 hoy, sin la cancelada, PROVISIONAL por la caja abierta", async () => {
    const r = await api(f.equipo.direccion.jwt, "GET", "/operacion/panorama");
    expect(r.status).toBe(200);
    const hoy = r.json.data.verdad.hoy;
    const suya = hoy.porFarmacia.find((x: any) => x.farmacia === f.pos.farmacia);
    expect(suya).toMatchObject({ operaciones: 2, ventaRegistrada: 350, ventaNeta: 350, estado: "PROVISIONAL" });
    expect(hoy.canceladas).toBeGreaterThanOrEqual(1);
    expect(hoy.registros.duplicadasDescartadas).toBeGreaterThan(0);
    expect(hoy.fuente).toMatch(/una fila por documento/);
    const fila = r.json.data.ventas.farmacias.find((x: any) => x.farmacia === f.pos.farmacia);
    expect(fila.hoy).toEqual({ ventas: 2, monto: 350 });
    // Fase 2: el panorama trae las contradicciones detectadas (lista, aunque esté vacía).
    expect(Array.isArray(r.json.data.contradicciones)).toBe(true);
  });

  it("supervisión ve estado y operaciones, sin montos", async () => {
    const r = await api(f.equipo.control.jwt, "GET", "/operacion/panorama");
    expect(r.status).toBe(200);
    const suya = r.json.data.verdad.hoy.porFarmacia.find((x: any) => x.farmacia === f.pos.farmacia);
    expect(suya).toEqual({ farmacia: f.pos.farmacia, operaciones: 2, estado: "PROVISIONAL", motivo: expect.any(String) });
  });

  it("cortes: una sola caja, abierta; un operativo no entra", async () => {
    const r = await api(f.equipo.direccion.jwt, "GET", `/operacion/cortes?dias=1&farmacia=${encodeURIComponent("Sintética Verdad")}`);
    expect(r.status).toBe(200);
    expect(r.json.data.farmacias[0].cajas).toHaveLength(1);
    expect(r.json.data.farmacias[0].cajas[0].abiertaAun).toBe(true);
    const no = await api(f.equipo.agenda.jwt, "GET", "/operacion/cortes");
    expect(no.status).toBe(403);
  });
});
