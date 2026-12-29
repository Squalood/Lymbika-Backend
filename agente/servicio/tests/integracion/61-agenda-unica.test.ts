/**
 * Prueba 61 — agenda única: la cita que agenda el asistente se guarda en la colección `cita`, ligada
 * a su caso, y los dos quedan de acuerdo al moverla, cancelarla o si el contacto declina. Strapi
 * local con la semilla sintética (fase 2).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, SECRETO, api, exigirStrapi, semilla } from "../ayuda.ts";
import { AlmacenPropuestas } from "../../src/servicios/propuestas.ts";
import { marcarContacto } from "../../src/servicios/triage.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";
import type { Contexto } from "../../src/contexto.ts";

let s: any;
let equipo: any;
let ctx: Contexto;
// Dentro de 20 días, a horas que ninguna otra prueba usa.
const dia = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
const a = (hhmm: string) => `${dia}T${hhmm}:00.000Z`;
const agendar = (jwt: string, caso: string, inicio: string, duracion = 30) => api(jwt, "POST", "/citas/panel", { data: { caso, doctor: s.doctores.A.documentId, inicio, duracion } });
const apartadas = async () => (await api(equipo.jwt, "GET", `/operacion/citas/apartadas?doctor=${s.doctores.A.documentId}&desde=${a("00:00")}&hasta=${a("23:59")}`)).json.data;
const caso = async (id: string) => (await api(equipo.jwt, "GET", `/cases/${id}`)).json.data;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  equipo = s.fase2.equipo.agenda;
  ctx = { usuario: { id: equipo.id, documentId: equipo.documentId, nombre: "Vera Sintético" }, strapi: new ClienteStrapi(STRAPI_URL, equipo.jwt), secretoPropuestas: SECRETO, almacen: new AlmacenPropuestas(), aprobadas: new Set(), emitidas: [], ahora: () => new Date() };
});

describe("prueba 61: agenda única", () => {
  let folio = "";

  it("se guarda ligada al caso, repetirla no duplica y nadie más toma la hora", async () => {
    const r = await agendar(equipo.jwt, s.casos.F09, a("16:00"));
    expect(r.status).toBe(201);
    folio = r.json.data.folio;
    expect(r.json.data).toMatchObject({ estado: "confirmada", inicio: a("16:00"), duracion: 30 });
    expect((await agendar(equipo.jwt, s.casos.F09, a("16:00"))).json.data.folio).toBe(folio);
    expect((await apartadas()).filter((c: any) => c.caso === s.casos.F09)).toHaveLength(1);
    // Se encima 15 minutos, desde otro caso.
    const otra = await agendar(equipo.jwt, s.casos.F08, a("16:15"));
    expect(otra.status).toBe(409);
    expect(otra.json.error.message).toContain(folio);
    // Dos casos por la misma hora, a la vez: gana uno.
    const dos = await Promise.all([agendar(equipo.jwt, s.casos.F08, a("19:00")), agendar(equipo.jwt, s.casos.F10, a("19:00"))]);
    expect(dos.map((x) => x.status).sort()).toEqual([201, 409]);
  });

  it("reprogramar mueve la misma cita y libera la hora anterior", async () => {
    const r = await agendar(equipo.jwt, s.casos.F09, a("17:00"));
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ folio, inicio: a("17:00") });
    expect((await apartadas()).filter((c: any) => c.caso === s.casos.F09).map((c: any) => c.inicio)).toEqual([a("17:00")]);
  });

  it("cancelar la cita con su folio limpia el caso; confirmar una cancelada no procede", async () => {
    await api(equipo.jwt, "PUT", `/cases/${s.casos.F09}`, { data: { citaConsulta: a("17:00"), estadoContacto: "agendado" } });
    expect(await marcarContacto(ctx, { caso: folio, estado: "cita_confirmada" })).toMatchObject({ folio, cita: "confirmada" });
    expect(await marcarContacto(ctx, { caso: folio.toLowerCase(), estado: "declino" })).toMatchObject({ folio, cita: "cancelada" });
    expect(await caso(s.casos.F09)).toMatchObject({ citaConsulta: null, estadoContacto: null });
    expect((await apartadas()).some((c: any) => c.caso === s.casos.F09)).toBe(false);
    await expect(marcarContacto(ctx, { caso: folio, estado: "cita_confirmada" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(marcarContacto(ctx, { caso: "CITA-2020-000001", estado: "cita_confirmada" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("si el contacto declina, su cita se cancela y conserva el «declinó»", async () => {
    expect((await agendar(equipo.jwt, s.casos.F09, a("20:00"))).status).toBe(201);
    await api(equipo.jwt, "PUT", `/cases/${s.casos.F09}`, { data: { citaConsulta: a("20:00"), estadoContacto: "agendado" } });
    await marcarContacto(ctx, { caso: "LYM-TEST-F09", estado: "declino" });
    expect((await apartadas()).some((c: any) => c.caso === s.casos.F09)).toBe(false);
    expect((await caso(s.casos.F09)).estadoContacto).toBe("declino");
  });

  it("un médico no agenda en la agenda de otro y los datos inválidos se rechazan", async () => {
    expect((await agendar(s.usuarios.esp2.jwt, s.casos.F09, a("21:00"))).status).toBe(404);
    expect((await agendar(equipo.jwt, s.casos.F09, "2020-01-01T16:00:00.000Z")).status).toBe(400);
    expect((await agendar(equipo.jwt, s.casos.F09, a("21:00"), 5)).status).toBe(400);
    expect((await fetch(`${STRAPI_URL}/api/citas/panel`, { method: "POST" })).status).toBe(403);
  });
});
