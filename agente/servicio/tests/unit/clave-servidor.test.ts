/**
 * C3 (revisión de Adrián): cuándo la clave entre servidores es obligatoria.
 * Producción = NODE_ENV=production, Render (RENDER) o un host fuera de
 * loopback. Ante cualquiera de esas señales se exige; solo el local puro no.
 */
import { describe, expect, it } from "vitest";
import { esLoopback, esProduccion } from "../../src/config.ts";

describe("clave entre servidores: producción vs local", () => {
  it("loopback: 127.x, ::1 y localhost; lo demás no", () => {
    for (const h of ["127.0.0.1", "127.1.2.3", "::1", "localhost", " LOCALHOST "]) expect(esLoopback(h), h).toBe(true);
    for (const h of ["0.0.0.0", "::", "10.0.0.5", "192.168.1.20", "lymbika-agente.onrender.com", "127.0.0.1.evil.com"]) expect(esLoopback(h), h).toBe(false);
  });

  it("local puro (loopback, sin NODE_ENV=production ni RENDER): la clave es opcional", () => {
    expect(esProduccion("127.0.0.1", {})).toBe(false);
    expect(esProduccion("127.0.0.1", { NODE_ENV: "development" })).toBe(false);
    expect(esProduccion("localhost", { NODE_ENV: "test", RENDER: "" })).toBe(false);
  });

  it("cualquier señal de producción la vuelve obligatoria", () => {
    expect(esProduccion("0.0.0.0", {})).toBe(true); // así está en render.yaml (AGENTE_HOST)
    expect(esProduccion("127.0.0.1", { RENDER: "true" })).toBe(true);
    expect(esProduccion("127.0.0.1", { NODE_ENV: "production" })).toBe(true);
  });
});
