/**
 * Prueba 15 — Guía operativa y directorio (especificación V4: "qué debo hacer,
 * dónde está la información, a quién acudir y cómo resolver un pendiente").
 * Sin modelo: las herramientas se llaman directo contra Strapi local con la
 * semilla de la fase 2 (procedimientos y equipo sintéticos).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, herramientaMcp, salidaHerramienta, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";
import { AlmacenPropuestas } from "../../src/servicios/propuestas.ts";
import { directorioEquipo, guiaOperativa } from "../../src/servicios/guia.ts";

const conFase2 = semilla().hasOwnProperty("fase2");
let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;
const ctx = (u: string) =>
  ({
    usuario: { id: f.equipo[u].id, documentId: f.equipo[u].documentId, nombre: f.equipo[u].nombre },
    strapi: new ClienteStrapi(STRAPI_URL, jwt(u)),
    secretoPropuestas: SECRETO,
    almacen: new AlmacenPropuestas(),
    aprobadas: new Set<string>(),
    emitidas: [],
    ahora: () => new Date(),
  }) as any;

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!conFase2)("prueba 15: guía operativa y directorio", () => {
  it("¿cómo hago una cotización? → pasos, fuente con enlace, quién lo hace y a quién acudir", async () => {
    const r = await guiaOperativa(ctx("seguimiento"), { pregunta: "¿Cómo hago una cotización de cirugía?" });
    expect(r.encontrados).toBeGreaterThan(0);
    const p = r.procedimientos[0];
    expect(p.titulo).toMatch(/cotizaci[oó]n/i);
    expect(p.pasos).toBeTruthy();
    expect(p.fuente).toBeTruthy();
    expect(p.enlace).toMatch(/^https:\/\//);
    // El directorio da el nombre completo (nombre y apellido del perfil).
    expect(p.responsable.nombre.startsWith(f.equipo.cotizaciones.nombre)).toBe(true);
    expect(p.respaldo.nombre.startsWith(f.equipo.direccion.nombre)).toBe(true);
    expect(p.responsable.horario).toMatch(/^\d{2}:\d{2}–\d{2}:\d{2}$/);
    expect(typeof p.responsable.disponibleAhora).toBe("boolean");
  });

  it("la búsqueda no depende de acentos ni mayúsculas y se puede acotar por área", async () => {
    const sin = await guiaOperativa(ctx("seguimiento"), { pregunta: "SINTOMAS urgencia" });
    expect(sin.procedimientos[0].titulo).toMatch(/síntomas/i);
    const agenda = await guiaOperativa(ctx("seguimiento"), { pregunta: "consulta", area: "agenda" });
    expect(agenda.procedimientos.every((p: any) => p.area === "agenda")).toBe(true);
  });

  it("lo confidencial solo lo ve quien tiene acceso a lo confidencial", async () => {
    const mario = await guiaOperativa(ctx("seguimiento"), { pregunta: "registrar pago comprobante" });
    expect(mario.procedimientos.some((p: any) => p.confidencial)).toBe(false);
    const delia = await guiaOperativa(ctx("direccionmedica"), { pregunta: "registrar pago comprobante" });
    expect(delia.procedimientos[0].confidencial).toBe(true);
  });

  it("sin procedimiento escrito, lo dice y sugiere el directorio", async () => {
    const r = await guiaOperativa(ctx("seguimiento"), { pregunta: "renovar la póliza del edificio" });
    expect(r.encontrados).toBe(0);
    expect(r.sugerencia).toMatch(/directorio_equipo/);
  });

  it("directorio: quién hace qué, horario y disponibilidad; filtra por área", async () => {
    const todos = await directorioEquipo(ctx("seguimiento"), {});
    expect(todos.equipo.length).toBeGreaterThanOrEqual(6);
    const coti = await directorioEquipo(ctx("seguimiento"), { area: "cotizaciones" });
    expect(coti.equipo).toHaveLength(1);
    expect(coti.equipo[0].nombre.startsWith(f.equipo.cotizaciones.nombre)).toBe(true);
    expect(Object.keys(coti.equipo[0]).sort()).toEqual(["areas", "disponibleAhora", "email", "horario", "nivel", "nombre", "whatsapp"]);
  });

  it("las herramientas MCP responden igual; con permiso de casos basta (sin jornada capturada)", async () => {
    const r = salidaHerramienta(await herramientaMcp(ctx("agenda"), "guia_operativa").handler({ pregunta: "agendar valoración" }, {}));
    expect(r.status).toBe("found");
    expect(r.data.procedimientos[0].area).toBe("agenda");
    // coord1 (semilla de la fase 1) tiene permiso de casos pero no jornada capturada:
    // consulta la guía (sin lo confidencial) y el directorio, igual que en producción.
    const coord = await api(semilla().usuarios.coord1.jwt, "GET", "/procedimientos?q=cotizacion");
    expect(coord.status).toBe(200);
    expect(coord.json.data.length).toBeGreaterThan(0);
    expect(coord.json.data.some((p: any) => p.confidencial)).toBe(false);
    expect((await api(semilla().usuarios.coord1.jwt, "GET", "/operacion/equipo")).status).toBe(200);
  });
});
