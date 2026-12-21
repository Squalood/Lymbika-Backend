/**
 * Prueba 31 — PM del grupo de WhatsApp contra Strapi local (semilla de fase 2,
 * todo sintético; Meta con un doble). Lista numerada de la mañana, respuestas
 * «N acción» desde el grupo sobre la lista de quien escribe, acuse corto y
 * marcador del cierre. probar.sh exporta GRUPO_WHATSAPP_CLAVE (sintética).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { leerConfigGrupo } from "../../src/grupo/config.ts";
import { AgenteGrupo } from "../../src/grupo/grupo.ts";
import { StrapiGrupo } from "../../src/grupo/strapi-grupo.ts";

const CLAVE = process.env.GRUPO_WHATSAPP_CLAVE ?? "";
const VERA = "5216560000101"; // agenda (perfil: 6560000101)
const marca = `pm-${Date.now().toString(36)}`;
let f: any;
/** Tarea propia de la prueba (para no cerrar las de la semilla que usan otras pruebas) y su número en la lista. */
let propia = "";
let num = 0;

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
  if (!f || CLAVE.length < 32) return;
  // Muy atrasada: queda primero en la lista de Vera.
  const r = await api(f.equipo.agenda.jwt, "POST", "/tareas", {
    data: { titulo: `Llamar al proveedor de material (${marca})`, tipoTrabajo: "administracion_apoyo", responsable: f.equipo.agenda.documentId, vencimiento: "2025-01-02", opKey: `prueba31:${marca}` },
  });
  if (!r.json?.data?.documentId) throw new Error(`No se creó la tarea de la prueba: ${r.status} ${JSON.stringify(r.json)}`);
  propia = r.json.data.documentId;
});

describe.skipIf(!semilla().hasOwnProperty("fase2") || CLAVE.length < 32)("prueba 31: PM del grupo", () => {
  const sg = () => new StrapiGrupo(STRAPI_URL, CLAVE);

  function agente(pm: boolean) {
    const publicados: string[] = [];
    const config = leerConfigGrupo({
      WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v",
      GRUPO_WHATSAPP_CLAVE: CLAVE, WHATSAPP_GRUPO_ID: "G", ...(pm ? { GRUPO_PM: "1" } : {}),
    })!;
    const a = new AgenteGrupo({
      config,
      servicio: { strapiUrl: STRAPI_URL, secretoPropuestas: SECRETO },
      graph: { enviarTextoAlGrupo: async (_g, t) => (publicados.push(t), `wamid.${publicados.length}`), descargarMedia: async () => null },
      strapi: sg(),
      lector: null,
      conversar: null,
      log: () => {},
    });
    let n = 0;
    const decir = (de: string, body: string) =>
      a.procesar({ entry: [{ changes: [{ field: "messages", value: { messages: [{ id: `${marca}-${++n}-${pm}`, group_id: "G", from: de, type: "text", text: { body } }] } }] }] });
    return { publicados, decir };
  }

  it("mañana: pendientes de cada quien numerados, sin teléfonos ni dirección general; se marca al enviarse", async () => {
    const r = await sg().pm("manana");
    expect(r?.yaEnviado).toBe(false);
    expect(r?.texto).toMatch(/^Buenos días, equipo\. Esto toca hoy:/);
    expect(r?.texto).toMatch(/\*Vera\*\n(_[^\n]+_\n)?1\) /); // con título de bloque si tiene más de uno
    expect(r?.texto).toMatch(/«1 hecho», «2 no contesta», «3 bloqueado porque…»/);
    expect(r?.texto).not.toMatch(/(?<!\d)\d{10}(?!\d)/);
    expect(r?.texto).not.toMatch(/Darío/); // dirección general recibe lo suyo aparte
    await sg().pmEnviado("manana");
    expect((await sg().pm("manana"))?.yaEnviado).toBe(true);

    // La lista también queda en su panel.
    const e = await api(f.equipo.agenda.jwt, "GET", "/entregas?tipo=grupo");
    expect(e.json.data[0].titulo).toBe("Tu lista del grupo");
    expect(e.json.data[0].contenido.items[0].texto).toMatch(/^1\) /);
    num = e.json.data[0].contenido.lista.items.find((i: any) => i.tarea === propia)?.n ?? 0;
    expect(num).toBeGreaterThan(0);
  });

  it("sin GRUPO_PM, «1 hecho» no hace nada (el grupo sigue como antes)", async () => {
    const { publicados, decir } = agente(false);
    await decir(VERA, "1 hecho");
    expect(publicados).toEqual([]);
  });

  it("respuestas: valida, aplica sobre SU lista y contesta corto", async () => {
    const { publicados, decir } = agente(true);
    await decir(VERA, "9 hecho"); // las listas tienen máximo 8
    expect(publicados.at(-1)).toBe("Vera, no tienes un 9 en tu lista de hoy.");

    await decir(VERA, `${num} bloqueado`);
    expect(publicados.at(-1)).toMatch(/dime qué lo detiene/);

    await decir(VERA, `${num} en curso`);
    expect(publicados.at(-1)).toMatch(new RegExp(`^Vera, anotado ${num} ✅\\.`));

    await decir(VERA, `${num} listo, ya quedó`);
    expect(publicados.at(-1)).toMatch(new RegExp(`^Vera, anotado ${num} ✅`));
    const t = await api(f.equipo.agenda.jwt, "GET", "/tareas?responsable=yo&estado=hecha&pageSize=100");
    expect(t.json.data.find((x: any) => x.documentId === propia)).toMatchObject({ estado: "hecha", evidencia: "Reportado en el grupo: ya quedó" });

    await decir(VERA, `${num} hecho`);
    expect(publicados.at(-1)).toBe(`Vera, el ${num} ya estaba cerrado.`);
  });

  it("alguien de fuera del equipo no mueve nada", async () => {
    expect(await sg().pmRespuesta("5216569999999", { numeros: [1], accion: "hecho", nota: "" })).toBeNull();
  });

  it("cierre: marcador del día con lo cerrado por persona", async () => {
    const r = await sg().pm("cierre");
    expect(r?.texto).toMatch(/^Cierre del día: el equipo cerró \*\d+\* pendiente/);
    expect(r?.texto).toMatch(/• Vera: /);
    expect(r?.texto).not.toMatch(/(?<!\d)\d{10}(?!\d)/);
  });
  // Aquí y no en otro archivo: comparte la lista del día de Vera y los archivos corren en paralelo.
  it("mensajes directos: lista por persona con wa.me y su respuesta por número; operativo no", async () => {
    const r = await api(f.equipo.direccion.jwt, "GET", "/operacion/pm/mensajes");
    expect(r.status).toBe(200);
    const vera = (r.json.data.mensajes as any[]).find((m) => /Vera/.test(m.persona));
    expect(vera.enlace).toMatch(/^https:\/\/wa\.me\/52\d{10}\?text=/);
    expect(vera.texto).toMatch(/^Buenos días Vera 👋\n\nHoy (te tocan? est[ao]s?:|solo tienes tu rutina|no tienes pendientes)/);
    expect(vera.texto).toMatch(/\*1\.\* /);
    expect(vera.texto).not.toMatch(/\b656\d{7}\b/);
    // La lógica de «N hecho» es la misma del grupo (prueba 31); aquí, que llega a SU lista sin tocar nada ajeno.
    const rep = await api(f.equipo.direccion.jwt, "POST", "/operacion/pm/reporte", { data: { persona: "Vera", numeros: [19], accion: "hecho" } });
    expect(rep.status).toBe(200);
    expect(rep.json.data.texto).toMatch(/19/);
    expect((await api(f.equipo.direccion.jwt, "POST", "/operacion/pm/reporte", { data: { persona: "Nadie Inexistente", numeros: [1], accion: "hecho" } })).status).toBe(400);
    expect((await api(f.equipo.seguimiento.jwt, "GET", "/operacion/pm/mensajes")).status).toBe(403);
  });
});
