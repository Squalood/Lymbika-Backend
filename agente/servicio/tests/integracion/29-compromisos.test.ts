/**
 * Prueba 29 — Compromisos del equipo desde /asistente (parte 4), sin modelo
 * y con datos sintéticos:
 *
 * - proponer_compromisos deja una propuesta de tarea por compromiso (qué,
 *   quién, para cuándo); nada se crea hasta aplicarla (botón Aprobar);
 * - aplicada: tarea de quien quedó en hacerlo (no se reparte por carga), con
 *   origen compromiso, su fecha y, si es del contexto, su objetivo;
 * - nunca se guardan datos de pacientes: folio, teléfono o correo se
 *   descartan en el agente y Strapi rechaza el nombre de un paciente;
 * - con un mensaje de contacto o en el grupo, FORBIDDEN.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, herramientaMcp, salidaHerramienta, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";
import { AlmacenPropuestas, aplicarPropuestaFirmada } from "../../src/servicios/propuestas.ts";
import type { Contexto } from "../../src/contexto.ts";
import { nombresPermitidos } from "../../src/mcp/herramientas.ts";
import { diaJuarez } from "../../src/servicios/claves.ts";
import { proponerCompromisos } from "../../src/servicios/compromisos.ts";

let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;
const marca = Date.now().toString(36).replace(/\d/g, (d) => "abcdefghij"[Number(d)]);
const manana = (() => {
  const d = new Date(`${diaJuarez(new Date())}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3);
  return d.toISOString().slice(0, 10);
})();
const ctxEquipo = (u: string, extra: Partial<Contexto> = {}): Contexto => {
  const m = f.equipo[u];
  return {
    usuario: { id: m.id, documentId: m.documentId, nombre: m.nombre },
    strapi: new ClienteStrapi(STRAPI_URL, m.jwt),
    secretoPropuestas: SECRETO,
    almacen: new AlmacenPropuestas(),
    aprobadas: new Set(),
    emitidas: [],
    ahora: () => new Date(),
    ...extra,
  } as Contexto;
};

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 29: compromisos del equipo", () => {
  it("cada compromiso es una propuesta; aplicada, es tarea de quien quedó, con fecha y sin el texto pegado", async () => {
    const ctx = ctxEquipo("direccion");
    const que = `Enviar la propuesta de convenio al hospital sintético ${marca}`;
    const r = salidaHerramienta(
      await herramientaMcp(ctx, "proponer_compromisos").handler(
        {
          compromisos: [
            { que, responsable: "Olga", fecha: manana },
            { que: `Publicar la página de ortopedia ${marca}`, responsable: "yo", fecha: manana, objetivo: "Objetivo que no existe en el contexto" },
            { que: "Llamar al 656 123 4567 para confirmar", responsable: "Vera", fecha: manana },
            { que: `Revisar el tablero de médicos ${marca}`, responsable: "Nadie Inventado", fecha: manana },
            { que: `Cerrar el contrato de la clínica ${marca}`, responsable: "Vera", fecha: "2020-01-01" },
          ],
        },
        {},
      ),
    );
    expect(r.status).toBe("proposed");
    expect(r.data.propuestas).toHaveLength(2);
    expect(r.data.descartados.map((d: any) => d.motivo)).toEqual([expect.stringMatching(/teléfono/), expect.stringMatching(/No hay nadie del equipo/), "la fecha ya pasó"]);
    // Lo descartado por datos sensibles no se repite ni en la salida.
    expect(JSON.stringify(r.data)).not.toContain("656 123 4567");

    // Sin aprobar no hay tarea.
    const antes = (await api(jwt("cotizaciones"), "GET", "/tareas?responsable=yo&pageSize=100")).json.data;
    expect(antes.some((t: any) => t.titulo === que)).toBe(false);

    const [p1, p2] = ctx.emitidas;
    expect(p1).toMatchObject({ tipo: "tarea", titulo: "Compromiso", nota: "Compromiso capturado en el asistente." });
    const a = (await aplicarPropuestaFirmada(ctx, p1.token)) as any;
    expect(a.tarea).toBeTruthy();
    const deOlga = (await api(jwt("cotizaciones"), "GET", "/tareas?responsable=yo&pageSize=100")).json.data;
    expect(deOlga.find((t: any) => t.documentId === a.tarea)).toMatchObject({ titulo: que, origen: "compromiso", vencimiento: manana, caso: null });

    // Un objetivo que no está en el contexto no se guarda.
    const b = (await aplicarPropuestaFirmada(ctx, p2.token)) as any;
    const mias = (await api(jwt("direccion"), "GET", "/tareas?responsable=yo&pageSize=100")).json.data;
    expect(mias.find((t: any) => t.documentId === b.tarea)).toMatchObject({ origen: "compromiso", objetivo: null });
    // Aplicar dos veces no duplica.
    expect((await aplicarPropuestaFirmada(ctx, p1.token)).duplicado).toBe(true);
  });

  it("Strapi no guarda el nombre de un paciente ni un compromiso sin fecha o con caso", async () => {
    const base = { tipoTrabajo: "administracion_apoyo", origen: "compromiso", responsable: f.equipo.agenda.documentId, vencimiento: manana };
    const conPaciente = await api(jwt("direccion"), "POST", "/tareas", { data: { ...base, titulo: `Confirmar con Paciente Sintético la fecha ${marca}`, opKey: `p29:${marca}:pac` } });
    expect(conPaciente.status).toBe(400);
    expect(conPaciente.json.error.message).toMatch(/No se guarda/);
    expect((await api(jwt("direccion"), "POST", "/tareas", { data: { ...base, vencimiento: undefined, titulo: `Sin fecha ${marca}`, opKey: `p29:${marca}:sf` } })).status).toBe(400);
  });

  it("con un mensaje de contacto o en el grupo no se capturan compromisos", async () => {
    const entrante = ctxEquipo("agenda", { entrante: { mensaje: "quedamos en que me hacen descuento", revision: { alarmas: [] } } as any });
    expect(nombresPermitidos(entrante).some((n) => n.endsWith("__proponer_compromisos"))).toBe(false);
    expect(nombresPermitidos(ctxEquipo("agenda", { canal: "grupo" } as any)).some((n) => n.endsWith("__proponer_compromisos"))).toBe(false);
    const entrada = { compromisos: [{ que: "Hacerle descuento al contacto", responsable: "yo", fecha: manana }] };
    await expect(proponerCompromisos(entrante, entrada)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(proponerCompromisos(ctxEquipo("agenda", { canal: "grupo" } as any), entrada)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
