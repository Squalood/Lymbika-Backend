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
    // De la semilla base solo F09; la fase 2 (folios G, doctor A) agrega G01 y G05, también del doctor A,
    // y P51 (caso del paquete de cirugía, prueba 51).
    const folios = p.prospectos.map((c: any) => c.folio);
    expect(folios.filter((f: string) => f.startsWith("LYM-TEST-F"))).toEqual(["LYM-TEST-F09"]);
    const deA = new Set(["LYM-TEST-F09", ...(s as any).fase2 ? ["LYM-TEST-G01", "LYM-TEST-G05", "LYM-TEST-P51"] : []]);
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
  it("trae nombre completo, procedimiento y último movimiento solo de casos propios", async () => {
    const ctx = ctxDe(s, "esp1");
    await crearTarea(ctx, { titulo: "Bandeja: revisar cotización", caso: "LYM-TEST-F01" });
    const r = await api(s.usuarios.esp1.jwt, "GET", "/tareas?estado=abiertas&detalle=caso&pageSize=100");
    expect(r.status).toBe(200);
    const fila = r.json.data.find((t: any) => t.caso?.caseNumber === "LYM-TEST-F01");
    expect(fila?.detalleCaso).toBeTruthy();
    expect(typeof fila.detalleCaso.paciente).toBe("string");
    expect(fila.detalleCaso.paciente).toMatch(/^Paciente\S+ Prueba Sintética$/); // completo, sin abreviar
    // Clave del paciente para agrupar duplicados: un hash, nunca el teléfono.
    expect(fila.detalleCaso.pacienteClave).toMatch(/^[0-9a-f]{16}$/);
    // Nada de casos del doctor B en la bandeja del especialista.
    expect(r.json.data.some((t: any) => ["LYM-TEST-F04", "LYM-TEST-F07", "LYM-TEST-M04"].includes(t.caso?.caseNumber))).toBe(false);
    // Sin el parámetro, la respuesta no cambia.
    const sin = await api(s.usuarios.esp1.jwt, "GET", "/tareas?estado=abiertas&pageSize=1");
    expect(sin.json.data[0]).not.toHaveProperty("detalleCaso");
  });
});

describe("bandeja: asignar desde la fila (lo mismo que hace el frontend)", () => {
  it("asignar el caso guarda el responsable y deja la tarea en resueltas de hoy; delegar deja un traspaso", async () => {
    const jwt = s.usuarios.coord1.jwt;
    const otra = s.usuarios.coord2;
    const op = `prueba-bandeja-${Date.now()}`;
    const creada = await api(jwt, "POST", "/tareas", { data: { caso: s.casos.F02, titulo: "Asignar responsable a LYM-TEST-F02", opKey: `${op}-a` } });
    expect([200, 201]).toContain(creada.status);
    const id = creada.json.data.documentId;
    // "Asignar caso": responsable de todo el caso y cierre de la tarea.
    expect((await api(jwt, "PUT", `/cases/${s.casos.F02}`, { data: { nextActionOwner: otra.documentId } })).status).toBe(200);
    expect((await api(jwt, "PUT", `/tareas/${id}`, { data: { estado: "hecha", evidencia: "Responsable del caso: coord2" } })).status).toBe(200);
    // La misma tarea abierta no se duplica aunque se pida con otra clave.
    const repetida1 = await api(jwt, "POST", "/tareas", { data: { caso: s.casos.F02, titulo: "Llamar para confirmar estudios", opKey: `${op}-r1` } });
    const repetida2 = await api(jwt, "POST", "/tareas", { data: { caso: s.casos.F02, titulo: "llamar para confirmar estudios", opKey: `${op}-r2` } });
    expect(repetida2.json.data.documentId).toBe(repetida1.json.data.documentId);
    expect(repetida2.json.meta?.duplicado).toBe(true);
    // Tras "recargar": sale en resueltas de hoy con el responsable del caso.
    const hoy = await api(jwt, "GET", "/tareas?estado=hecha&completadasHoy=true&detalle=caso&pageSize=100");
    const fila = hoy.json.data.find((t: any) => t.documentId === id);
    expect(fila?.evidencia).toBe("Responsable del caso: coord2");
    expect(fila?.detalleCaso?.responsableCaso?.documentId).toBe(otra.documentId);
    // "Asignar seguimiento": solo la tarea, como traspaso por aceptar.
    const otraTarea = await api(jwt, "POST", "/tareas", { data: { caso: s.casos.F02, titulo: "Pedir resultados de LYM-TEST-F02", opKey: `${op}-b` } });
    const id2 = otraTarea.json.data.documentId;
    expect((await api(jwt, "PUT", `/tareas/${id2}`, { data: { responsable: otra.documentId } })).status).toBe(200);
    const abiertas = await api(jwt, "GET", "/tareas?estado=abiertas&detalle=caso&pageSize=200");
    const t2 = abiertas.json.data.find((t: any) => t.documentId === id2);
    expect(t2?.responsable?.documentId).toBe(otra.documentId);
    expect(t2?.aceptacion).toBe("pendiente_aceptacion");

    // "Deshacer": el caso vuelve a no tener responsable, la tarea se reabre y
    // la tarea delegada regresa a nadie.
    expect((await api(jwt, "PUT", `/cases/${s.casos.F02}`, { data: { nextActionOwner: null } })).status).toBe(200);
    expect((await api(jwt, "PUT", `/tareas/${id}`, { data: { estado: "pendiente", evidencia: "" } })).status).toBe(200);
    expect((await api(jwt, "PUT", `/tareas/${id2}`, { data: { responsable: null } })).status).toBe(200);
    const otraVez = await api(jwt, "GET", "/tareas?estado=abiertas&detalle=caso&pageSize=200");
    const reabierta = otraVez.json.data.find((t: any) => t.documentId === id);
    expect(reabierta?.estado).toBe("pendiente");
    expect(reabierta?.evidencia ?? null).toBeNull();
    expect(reabierta?.detalleCaso?.responsableCaso ?? null).toBeNull();
    expect(otraVez.json.data.find((t: any) => t.documentId === id2)?.responsable ?? null).toBeNull();
    const hoy2 = await api(jwt, "GET", "/tareas?estado=hecha&completadasHoy=true&pageSize=100");
    expect(hoy2.json.data.some((t: any) => t.documentId === id)).toBe(false);
  });
});

describe("bandeja: repartir por mí (POST /tareas/reparto)", () => {
  it("sugiere a alguien de seguimiento para un caso sin responsable, no escribe y respeta el alcance", async () => {
    const jwt = s.usuarios.coord1.jwt;
    const op = `prueba-reparto-${Date.now()}`;
    const t = await api(jwt, "POST", "/tareas", { data: { caso: s.casos.F03, titulo: "Asignar responsable a LYM-TEST-F03", opKey: `${op}-a` } });
    const id = t.json.data.documentId;
    const antes = t.json.data.responsable?.documentId ?? null;
    const r = await api(jwt, "POST", "/tareas/reparto", { data: { tareas: [id] } });
    expect(r.status).toBe(200);
    const sug = r.json.data.find((x: any) => x.tarea === id);
    expect(sug?.persona?.documentId).toBeTruthy();
    expect(sug.motivo).toMatch(/seguimiento|ya la tiene/);
    // Solo sugiere: la tarea sigue igual.
    const despues = await api(jwt, "GET", `/tareas?estado=abiertas&pageSize=200`);
    expect(despues.json.data.find((x: any) => x.documentId === id)?.responsable?.documentId ?? null).toBe(antes);
    // Un especialista no recibe sugerencias de tareas que no ve.
    const ajena = await api(jwt, "POST", "/tareas", { data: { caso: s.casos.F04, titulo: "Tarea de B para reparto", opKey: `${op}-b` } });
    const e = await api(s.usuarios.esp1.jwt, "POST", "/tareas/reparto", { data: { tareas: [ajena.json.data.documentId] } });
    expect(e.status).toBe(200);
    expect(e.json.data).toEqual([]);
    expect((await api(jwt, "POST", "/tareas/reparto", { data: { tareas: [] } })).status).toBe(400);
  });
});
