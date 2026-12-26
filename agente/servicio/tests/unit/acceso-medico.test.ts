/**
 * ¿Puede entrar este médico? (punto 1, 26-dic-2026). La regla pura que usan «Activar doctor»,
 * «Doctores con cuenta» y la pantalla de entrada.
 */
import { describe, expect, it } from "vitest";
import { evaluarAcceso } from "../../../../src/api/operacion/utils/acceso-medico.ts";

const rolEquipo = { nombre: "Especialista", tieneCasos: true, tieneMe: true };
const ficha = { nombre: "Dr. Sintético", publicada: true };
const claves = (x: ReturnType<typeof evaluarAcceso>) => x.map((f) => f.clave);

describe("evaluarAcceso", () => {
  it("todo en orden: no falta nada", () => {
    expect(evaluarAcceso({ confirmed: true, blocked: false, rol: rolEquipo, ficha })).toEqual([]);
  });
  it("rol de cliente (sin case.find): falta el rol y se arregla con «Terminar de activar»", () => {
    const f = evaluarAcceso({ confirmed: true, blocked: false, rol: { nombre: "Authenticated", tieneCasos: false, tieneMe: true }, ficha });
    expect(claves(f)).toEqual(["rol"]);
    expect(f[0].texto).toContain("Terminar de activar");
  });
  it("rol del equipo sin `me`: dice dónde marcarlo en el admin, sin tocar permisos", () => {
    const f = evaluarAcceso({ confirmed: true, blocked: false, rol: { nombre: "Especialista", tieneCasos: true, tieneMe: false }, ficha });
    expect(claves(f)).toEqual(["rol_sin_me"]);
    expect(f[0].texto).toContain("Users & Permissions");
  });
  it("sin ficha, ficha sin publicar, sin confirmar, bloqueada y sin rol: cada cosa por separado", () => {
    expect(claves(evaluarAcceso({ confirmed: true, blocked: false, rol: rolEquipo, ficha: null }))).toEqual(["ficha"]);
    expect(claves(evaluarAcceso({ confirmed: true, blocked: false, rol: rolEquipo, ficha: { nombre: "Dr. X", publicada: false } }))).toEqual(["ficha_sin_publicar"]);
    expect(claves(evaluarAcceso({ confirmed: false, blocked: true, rol: null, ficha: null }))).toEqual(["bloqueada", "confirmar", "ficha", "rol"]);
  });
});
