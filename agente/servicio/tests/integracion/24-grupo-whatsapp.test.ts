/**
 * Prueba 24 — grupo de WhatsApp del equipo (Parte 2, dic-2026) contra Strapi
 * local con la semilla de fase 2 (todo sintético; Meta y el modelo con dobles):
 * - rutas /operacion/grupo/* solo con X-Grupo-Clave; identifican por el
 *   WhatsApp del perfil y emiten una sesión corta de esa persona;
 * - resumen de la mañana en texto plano, sin teléfonos, una vez al día;
 * - de un mensaje del grupo a una propuesta numerada; solo el autor la
 *   confirma y entonces se guardan las tareas (o el alta) con su sesión.
 * probar.sh exporta GRUPO_WHATSAPP_CLAVE (sintética) para Strapi y vitest.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { leerConfigGrupo } from "../../src/grupo/config.ts";
import { AgenteGrupo } from "../../src/grupo/grupo.ts";
import { StrapiGrupo } from "../../src/grupo/strapi-grupo.ts";

const CLAVE = process.env.GRUPO_WHATSAPP_CLAVE ?? "";
const VERA = "5216560000101"; // agenda (perfil: 6560000101)
const MARIO = "5216560000102"; // seguimiento (perfil: 6560000102)
let f: any;
const marca = Date.now().toString(36);

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2") || CLAVE.length < 32)("prueba 24: grupo de WhatsApp del equipo", () => {
  const sg = () => new StrapiGrupo(STRAPI_URL, CLAVE);

  it("sin la clave correcta, 401; identifica solo al equipo por su WhatsApp", async () => {
    const r = await fetch(`${STRAPI_URL}/api/operacion/grupo/identificar`, { method: "POST", headers: { "X-Grupo-Clave": "x".repeat(40), "Content-Type": "application/json" }, body: JSON.stringify({ whatsapp: VERA }) });
    expect(r.status).toBe(401);
    const sinClave = await fetch(`${STRAPI_URL}/api/operacion/grupo/resumen`);
    expect(sinClave.status).toBe(401);
    expect(await sg().identificar(VERA)).toMatchObject({ documentId: f.equipo.agenda.documentId });
    expect(await sg().identificar("5216569999999")).toBeNull();
  });

  it("sesión corta con los permisos de esa persona", async () => {
    const s = await sg().sesion(MARIO);
    expect(s?.usuario.documentId).toBe(f.equipo.seguimiento.documentId);
    const yo = await api(s!.jwt, "GET", "/users/me");
    expect(yo.json.documentId).toBe(f.equipo.seguimiento.documentId);
  });

  it("a quién invitar: quien tiene WhatsApp en su perfil; el resto se lista aparte", async () => {
    const e = await sg().equipo();
    expect(e.miembros.map((m) => m.whatsapp).sort()).toEqual(expect.arrayContaining(["6560000101", "6560000102"]));
    expect(e.sinWhatsapp.length).toBeGreaterThan(0);
  });

  it("resumen de la mañana: texto plano sin teléfonos, una vez al día", async () => {
    const r = await sg().resumen();
    expect(r?.yaEnviado).toBe(false);
    expect(r?.texto).toMatch(/^Buenos días, equipo\. Pendientes de hoy/);
    expect(r?.texto).not.toMatch(/\d{10}/);
    await sg().resumenEnviado();
    expect((await sg().resumen())?.yaEnviado).toBe(true);
  });

  function agente() {
    const publicados: string[] = [];
    const config = leerConfigGrupo({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v", GRUPO_WHATSAPP_CLAVE: CLAVE, WHATSAPP_GRUPO_ID: "G", GRUPO_IA: "1" })!;
    const a = new AgenteGrupo({
      config,
      servicio: { strapiUrl: STRAPI_URL, secretoPropuestas: SECRETO },
      graph: { enviarTextoAlGrupo: async (_g, t) => (publicados.push(t), `wamid.${publicados.length}`), descargarMedia: async () => null },
      strapi: sg(),
      lector: null,
      conversar: null,
      log: () => {},
    });
    const decir = (id: string, de: string, body: string) =>
      a.procesar({ entry: [{ changes: [{ field: "messages", value: { messages: [{ id: `${marca}-${id}`, group_id: "G", from: de, type: "text", text: { body } }] } }] }] });
    return { a, publicados, decir };
  }

  it("caso existente: propuesta numerada; solo el autor confirma; tareas con su sesión", async () => {
    const { publicados, decir } = agente();
    await decir("1", MARIO, "LYM-TEST-G01 pide cotización, trae biometría hemática y mandó comprobante");
    expect(publicados[0]).toMatch(/^Propuesta 1 \(de Mario\): LYM-TEST-G01 \(\w+\) — estudio Biometría hemática; cotización; pago/);
    expect(publicados[0]).toMatch(/«confirmo 1»/);

    await decir("2", VERA, "confirmo 1");
    expect(publicados[1]).toMatch(/solo la puede confirmar Mario/);

    await decir("3", MARIO, "confirmo 1");
    expect(publicados[2]).toMatch(/^Listo, Mario: LYM-TEST-G01/);
    const t = await api(f.equipo.direccion.jwt, "GET", `/tareas?caso=${f.casos.G01}&pageSize=100`);
    const nuevas = t.json.data.filter((x: any) => x.origen === "whatsapp" && /LYM-TEST-G01$/.test(x.titulo));
    expect(nuevas.map((x: any) => x.tipoTrabajo).sort()).toEqual(["cotizacion", "estudio", "pagos"]);

    await decir("4", MARIO, "confirmo 1");
    expect(publicados[3]).toMatch(/no tengo la propuesta 1/);
  });

  it("paciente nuevo: propuesta de alta y, al confirmar, caso creado (en el grupo solo nombre de pila)", async () => {
    const { publicados, decir } = agente();
    const tel = `656${String(Date.now()).slice(-7)}`;
    await decir("5", VERA, `Paciente: Laura Sintética Prueba, tel ${tel}, interesada en hernia, pide cita el 15/12`);
    expect(publicados[0]).toMatch(/alta de paciente nueva: Laura, hernia — cita el 15\/12/);
    expect(publicados[0]).not.toMatch(new RegExp(tel));
    await decir("6", VERA, "confirmo 1");
    expect(publicados[1]).toMatch(/^Listo, Vera: LYM-\S+ \(Laura\) — alta; cita el 15\/12/);
    const c = await api(f.equipo.direccion.jwt, "GET", `/cases?filters[phone][$contains]=${tel}&fields[0]=caseNumber`);
    expect(c.json.data).toHaveLength(1);
  });
});
