/** Prueba 42 — precios por sucursal (GET /operacion/precios) contra Strapi local. Datos sintéticos. */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

let f: any;
beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 42: precios por sucursal", () => {
  it("encuentra el producto por nombre o sustancia, sin importar acentos, con su precio de mostrador", async () => {
    for (const buscar of ["paracetamol sintetico", "Paracetamol"]) {
      const r = await api(f.equipo.agenda.jwt, "GET", `/operacion/precios?buscar=${encodeURIComponent(buscar)}`);
      expect(r.status).toBe(200);
      const p = r.json.data.productos.find((x: any) => x.producto === "Paracetamol Sintético 500 mg");
      expect(p).toBeTruthy();
      expect(p.mostrador).toBe(35);
      expect(p.miembroProveedor).toBe(30);
      expect(Array.isArray(p.sucursales)).toBe(true);
    }
  });

  it("una sucursal que no existe avisa cuáles hay; sin término o sin sesión no entra", async () => {
    const r = await api(f.equipo.agenda.jwt, "GET", "/operacion/precios?buscar=paracetamol&farmacia=Inexistente");
    expect(r.status).toBe(200);
    expect(r.json.data.aviso).toMatch(/No hay farmacia activa/);
    expect((await api(f.equipo.agenda.jwt, "GET", "/operacion/precios?buscar=x")).status).toBe(400);
    expect((await api(null as any, "GET", "/operacion/precios?buscar=paracetamol")).status).toBeGreaterThanOrEqual(401);
  });
});
