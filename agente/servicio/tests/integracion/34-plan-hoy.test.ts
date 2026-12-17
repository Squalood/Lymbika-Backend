/**
 * Prueba 34 — «hoy: …» en el grupo contra Strapi local (semilla sintética; Meta
 * con un doble): el plan de quien escribe se vuelve sus tareas de hoy y entra a
 * su lista numerada; repetirlo no duplica.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { leerConfigGrupo } from "../../src/grupo/config.ts";
import { AgenteGrupo } from "../../src/grupo/grupo.ts";
import { StrapiGrupo } from "../../src/grupo/strapi-grupo.ts";

const CLAVE = process.env.GRUPO_WHATSAPP_CLAVE ?? "";
const VERA = "5216560000101";
const marca = `plan-${Date.now().toString(36)}`;
let f: any;

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2") || CLAVE.length < 32)("prueba 34: plan del día por el grupo", () => {
  const publicados: string[] = [];
  let n = 0;
  const agente = new AgenteGrupo({
    config: leerConfigGrupo({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v", GRUPO_WHATSAPP_CLAVE: CLAVE, WHATSAPP_GRUPO_ID: "G", GRUPO_PM: "1" })!,
    servicio: { strapiUrl: STRAPI_URL, secretoPropuestas: SECRETO },
    graph: { enviarTextoAlGrupo: async (_g, t) => (publicados.push(t), `wamid.${publicados.length}`), descargarMedia: async () => null },
    strapi: new StrapiGrupo(STRAPI_URL, CLAVE),
    lector: null,
    conversar: null,
    log: () => {},
  });
  const decir = (body: string) =>
    agente.procesar({ entry: [{ changes: [{ field: "messages", value: { messages: [{ id: `${marca}-${++n}`, group_id: "G", from: VERA, type: "text", text: { body } }] } }] }] });

  it("«hoy: a, b» crea sus tareas de hoy y las numera en su lista", async () => {
    await decir(`hoy: llamar al laboratorio ${marca}, revisar agenda de mañana ${marca}`);
    const acuse = publicados.at(-1)!;
    expect(acuse).toMatch(/^Vera, anotado:\n\d+\) Llamar al laboratorio/);
    expect(acuse).toMatch(/Cuando termines una: «\d+ hecho»/);

    const t = await api(f.equipo.agenda.jwt, "GET", "/tareas?responsable=yo&estado=abiertas&pageSize=100");
    const mias = (t.json.data as any[]).filter((x) => x.titulo.includes(marca));
    expect(mias).toHaveLength(2);
    expect(mias.every((x) => x.origen === "whatsapp")).toBe(true);

    const e = await api(f.equipo.agenda.jwt, "GET", "/entregas?tipo=grupo");
    const lista = e.json.data[0].contenido.lista.items.map((i: any) => i.tarea);
    for (const x of mias) expect(lista).toContain(x.documentId);
  });

  it("repetir el mismo plan no duplica", async () => {
    await decir(`hoy: llamar al laboratorio ${marca}, revisar agenda de mañana ${marca}`);
    expect(publicados.at(-1)).toMatch(/ya lo tenías/);
    const t = await api(f.equipo.agenda.jwt, "GET", "/tareas?responsable=yo&estado=abiertas&pageSize=100");
    expect((t.json.data as any[]).filter((x) => x.titulo.includes(marca))).toHaveLength(2);
  });
});
