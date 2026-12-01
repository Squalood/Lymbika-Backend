/**
 * Prueba 2 — Un especialista no ve casos ajenos, ni por el agente ni por los
 * resúmenes. esp1 = doctor A; F04/F07/M04 son del doctor B.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, herramientaMcp, ctxDe, exigirStrapi, salidaHerramienta, semilla, type Semilla } from "../ayuda.ts";
import { buscarCasos, leerCaso, listarProspectos } from "../../src/servicios/casos.ts";
import { registrarActividad } from "../../src/servicios/actividades.ts";
import { crearTarea, listarTareas } from "../../src/servicios/tareas.ts";
import { proponerActualizacion } from "../../src/servicios/propuestas.ts";

let s: Semilla;
const CASOS_A = ["F01", "F02", "F03", "F06", "F09", "F11", "F13", "M01", "M02", "M03"];
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 2: por el agente", () => {
  it("leer un caso ajeno responde NOT_FOUND (igual que uno inexistente)", async () => {
    const ctx = ctxDe(s, "esp1");
    await expect(leerCaso(ctx, { caso: "LYM-TEST-F04" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(leerCaso(ctx, { caso: s.casos.F04 })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const herramienta = herramientaMcp(ctx, "leer_caso");
    const r = salidaHerramienta(await herramienta.handler({ caso: "LYM-TEST-F07" }, {}));
    expect(r.status).toBe("failed");
    expect(r.error.code).toBe("NOT_FOUND");
  });

  it("buscar por nombre o teléfono solo devuelve casos propios", async () => {
    const ctx = ctxDe(s, "esp1");
    const porNombre = await buscarCasos(ctx, { nombre: "Prueba" });
    expect(porNombre.resultados.every((c: any) => CASOS_A.includes(c.folio!.replace("LYM-TEST-", "")))).toBe(true);
    expect(porNombre.total).toBe(7); // F01 F02 F03 F06 F09 F11 F13
    const porTelefono = await buscarCasos(ctx, { telefono: "656 000 0004" }); // F04, doctor B
    expect(porTelefono.total).toBe(0);
    const coord = await buscarCasos(ctxDe(s, "coord1"), { telefono: "6560000004" });
    expect(coord.resultados.map((c: any) => c.folio)).toEqual(["LYM-TEST-F04"]);
  });

  it("prospectos, tareas y bitácora: solo casos propios", async () => {
    const ctx = ctxDe(s, "esp1");
    const p = await listarProspectos(ctx);
    // De la semilla base solo F09; la fase 2 (folios G, doctor A) agrega G01 y G05, también del doctor A.
    const folios = p.prospectos.map((c: any) => c.folio);
    expect(folios.filter((f: string) => f.startsWith("LYM-TEST-F"))).toEqual(["LYM-TEST-F09"]);
    const deA = new Set(["LYM-TEST-F09", ...(s as any).fase2 ? ["LYM-TEST-G01", "LYM-TEST-G05"] : []]);
    expect(folios.every((f: string) => deA.has(f))).toBe(true);

    await expect(registrarActividad(ctx, { caso: "LYM-TEST-M04", texto: "nota" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(crearTarea(ctx, { caso: "LYM-TEST-M04", titulo: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      proponerActualizacion(ctx, { caso: "LYM-TEST-M04", nota: "x", cambios: { nextAction: "y" } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Una tarea en un caso del doctor B, creada por coordinación, no la ve esp1.
    await crearTarea(ctxDe(s, "coord1"), { caso: "LYM-TEST-M04", titulo: "Tarea solo de B" });
    const visibles = await listarTareas(ctx, {});
    expect(visibles.tareas.some((t: any) => t.folio === "LYM-TEST-M04")).toBe(false);

    // Directo a Strapi con un documentId ajeno, saltándose el servicio: tampoco.
    const directo = await api(s.usuarios.esp1.jwt, "POST", "/actividades", {
      data: { caso: s.casos.M04, tipo: "nota", texto: "x", opKey: "prueba2:directo:0001" },
    });
    expect(directo.status).toBe(404);
    const bitacora = await api(s.usuarios.esp1.jwt, "GET", `/actividades?caso=${s.casos.F11}`); // F11 (A) sí
    expect(bitacora.status).toBe(200);
    const ajena = await api(s.usuarios.esp1.jwt, "GET", `/actividades?caso=${s.casos.F12}`); // F12 (B) no
    expect(ajena.json.data).toEqual([]);
  });
});

describe("prueba 2: por los resúmenes", () => {
  it("diario, semanal y origen del especialista no contienen casos ajenos", async () => {
    const ajenos = ["F04", "F05", "F07", "F08", "F10", "F12", "F14", "F15", "M04"].map((f) => `LYM-TEST-${f}`);
    for (const ruta of [
      `/resumenes/diario?fecha=${s.referencia}`,
      `/resumenes/semanal?fecha=${s.referencia}`,
    ]) {
      const r = await api(s.usuarios.esp1.jwt, "GET", ruta);
      expect(r.status).toBe(200);
      const texto = JSON.stringify(r.json);
      for (const folio of ajenos) expect(texto).not.toContain(folio);
    }
    const esp2 = await api(s.usuarios.esp2.jwt, "GET", `/resumenes/diario?fecha=${s.referencia}`);
    const texto2 = JSON.stringify(esp2.json);
    for (const folio of CASOS_A) expect(texto2).not.toContain(`LYM-TEST-${folio}"`);
  });

  it("sin JWT o con JWT inválido no hay resúmenes", async () => {
    const r = await fetch(`${process.env.STRAPI_URL ?? "http://127.0.0.1:1337"}/api/resumenes/diario`);
    expect([401, 403]).toContain(r.status);
    const r2 = await api("x.y.z", "GET", "/resumenes/diario");
    expect([401, 403]).toContain(r2.status);
  });
});

describe("bandeja: GET /tareas?detalle=caso", () => {
  it("trae nombre corto, procedimiento y último movimiento solo de casos propios", async () => {
    const ctx = ctxDe(s, "esp1");
    await crearTarea(ctx, { titulo: "Bandeja: revisar cotización", caso: "LYM-TEST-F01" });
    const r = await api(s.usuarios.esp1.jwt, "GET", "/tareas?estado=abiertas&detalle=caso&pageSize=100");
    expect(r.status).toBe(200);
    const fila = r.json.data.find((t: any) => t.caso?.caseNumber === "LYM-TEST-F01");
    expect(fila?.detalleCaso).toBeTruthy();
    expect(typeof fila.detalleCaso.paciente).toBe("string");
    expect(fila.detalleCaso.paciente.split(" ").length).toBeLessThanOrEqual(2); // nombre + inicial, nunca completo
    // Nada de casos del doctor B en la bandeja del especialista.
    expect(r.json.data.some((t: any) => ["LYM-TEST-F04", "LYM-TEST-F07", "LYM-TEST-M04"].includes(t.caso?.caseNumber))).toBe(false);
    // Sin el parámetro, la respuesta no cambia.
    const sin = await api(s.usuarios.esp1.jwt, "GET", "/tareas?estado=abiertas&pageSize=1");
    expect(sin.json.data[0]).not.toHaveProperty("detalleCaso");
  });
});
