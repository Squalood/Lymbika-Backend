/**
 * Prueba 3 — Registrar dos veces con el mismo opKey crea un solo registro.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, ctxDe, exigirStrapi, semilla, type Semilla } from "../ayuda.ts";
import { registrarActividad } from "../../src/servicios/actividades.ts";
import { crearTarea } from "../../src/servicios/tareas.ts";

let s: Semilla;
beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

const cuantas = async (jwt: string, ruta: string) => (await api(jwt, "GET", ruta)).json.meta.pagination.total;

describe("prueba 3: opKey", () => {
  it("actividad: mismo opKey dos veces → un registro; otro contenido → 409", async () => {
    const jwt = s.usuarios.coord1.jwt;
    const cuerpo = { data: { caso: s.casos.M01, tipo: "nota", texto: "Llamó la paciente", opKey: "prueba3:actividad:0001" } };
    const a = await api(jwt, "POST", "/actividades", cuerpo);
    const b = await api(jwt, "POST", "/actividades", cuerpo);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.json.meta.duplicado).toBe(true);
    expect(b.json.data.documentId).toBe(a.json.data.documentId);
    expect(await cuantas(jwt, "/actividades?opKey=prueba3:actividad:0001")).toBe(1);

    const otra = await api(jwt, "POST", "/actividades", { data: { ...cuerpo.data, texto: "Otro texto" } });
    expect(otra.status).toBe(409);
    expect(await cuantas(jwt, "/actividades?opKey=prueba3:actividad:0001")).toBe(1);
  });

  it("actividad: dos peticiones simultáneas con el mismo opKey → un registro", async () => {
    const jwt = s.usuarios.coord1.jwt;
    const cuerpo = { data: { caso: s.casos.M01, tipo: "nota", texto: "Simultánea", opKey: "prueba3:actividad:0002" } };
    const rs = await Promise.all(Array.from({ length: 5 }, () => api(jwt, "POST", "/actividades", cuerpo)));
    expect(rs.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(new Set(rs.map((r) => r.json.data.documentId)).size).toBe(1);
    expect(await cuantas(jwt, "/actividades?opKey=prueba3:actividad:0002")).toBe(1);
  });

  it("servicio del agente: la misma nota el mismo día no se duplica", async () => {
    const ctx = ctxDe(s, "coord1");
    const a = await registrarActividad(ctx, { caso: "LYM-TEST-M01", texto: "Confirmó estudios" });
    const b = await registrarActividad(ctx, { caso: "LYM-TEST-M01", texto: "Confirmó estudios" });
    expect(a.duplicado).toBe(false);
    expect(b.duplicado).toBe(true);
    expect(b.actividad.documentId).toBe(a.actividad.documentId);
  });

  it("tarea: mismo opKey dos veces → una tarea", async () => {
    const ctx = ctxDe(s, "coord1");
    const entrada = { caso: "LYM-TEST-M01", titulo: "Pedir resultados", responsable: "Ciro", vencimiento: "2030-01-15" };
    const a = await crearTarea(ctx, entrada);
    const b = await crearTarea(ctx, entrada);
    expect(b.duplicado).toBe(true);
    expect(b.tarea.documentId).toBe(a.tarea.documentId);
    expect(a.tarea.responsable).toBe("Ciro Sintético");
    const jwt = s.usuarios.coord1.jwt;
    const lista = (await api(jwt, "GET", `/tareas?caso=${s.casos.M01}`)).json.data.filter((t: any) => t.titulo === "Pedir resultados");
    expect(lista).toHaveLength(1);
  });

  it("tarea para otra persona: tarjeta para avisarle por WhatsApp con el mensaje listo", async () => {
    const ctx = ctxDe(s, "coord1");
    // "Mario" (fase 2) tiene WhatsApp y jornada: aparece en el directorio.
    const r = await crearTarea(ctx, { titulo: "Revisar brochure sintético", responsable: "Mario", vencimiento: "2030-01-20" });
    const aviso = (ctx.tarjetas ?? []).find((t: any) => t.tipo === "aviso_tarea") as any;
    expect(aviso).toBeTruthy();
    expect(aviso.para).toMatch(/Mario/);
    expect(aviso.texto).toContain("Revisar brochure sintético");
    expect(aviso.texto).toContain("20/01/2030");
    expect(aviso.enlace).toMatch(/^https:\/\/wa\.me\/526560000102\?text=/);
    expect(r.tarea.responsable).toMatch(/Mario/);
    // Para uno mismo no hay aviso.
    const propio = ctxDe(s, "coord1");
    await crearTarea(propio, { titulo: "Nota para mí sintética", responsable: "yo" });
    expect((propio.tarjetas ?? []).some((t: any) => t.tipo === "aviso_tarea")).toBe(false);
  });

  it("tarea sin caso entre el equipo: se crea para otra persona, sin duplicar; lo confidencial solo quien lo ve", async () => {
    const ctx = ctxDe(s, "coord1");
    const entrada = { titulo: "Preparar brochure sintético para el jueves", responsable: "Ciro", vencimiento: "2030-01-16" };
    const a = await crearTarea(ctx, entrada);
    const b = await crearTarea(ctx, entrada);
    expect(a.duplicado).toBe(false);
    expect(b.duplicado).toBe(true);
    expect(b.tarea.documentId).toBe(a.tarea.documentId);
    expect(a.tarea.responsable).toBe("Ciro Sintético");
    // coord1 no ve lo confidencial: Strapi le niega crear una tarea de nómina.
    await expect(crearTarea(ctx, { ...entrada, tipo: "nomina" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
