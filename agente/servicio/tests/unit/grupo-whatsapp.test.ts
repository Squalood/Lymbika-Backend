/**
 * Grupo de WhatsApp del equipo (Parte 2, dic-2026), sin Meta, sin Strapi y sin
 * modelo: todo con dobles. Lo que habla con Strapi está en la prueba 24.
 */

import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { leerConfigGrupo, leerDias, type ConfigGrupo } from "../../src/grupo/config.ts";
import { combinar, detectarEnTexto, hayAlgo, vacio } from "../../src/grupo/extraer.ts";
import { firmaValida, responderHandshake } from "../../src/grupo/firma.ts";
import { ClienteGraph } from "../../src/grupo/graph.ts";
import { AgenteGrupo, CONFIRMA, accionesDe, limpiarRespuesta, pasadaResumen, textoPropuesta, tocaResumen } from "../../src/grupo/grupo.ts";
import { ANEXO_GRUPO, opcionesDelAgente } from "../../src/agente.ts";
import { NOMBRES_MCP, NOMBRES_MCP_GRUPO } from "../../src/mcp/herramientas.ts";
import { crearServidor } from "../../src/servidor.ts";
import type { Contexto } from "../../src/contexto.ts";
import { AlmacenPropuestas } from "../../src/servicios/propuestas.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";

const ENV = {
  WHATSAPP_TOKEN: "token-falso",
  WHATSAPP_PHONE_NUMBER_ID: "123456789",
  WHATSAPP_APP_SECRET: "secreto-de-app-falso",
  WHATSAPP_VERIFY_TOKEN: "verificar-falso",
  GRUPO_WHATSAPP_CLAVE: "clave-falsa-del-grupo-0123456789abcdef",
  WHATSAPP_GRUPO_ID: "GRUPO1",
  GRUPO_IA: "1",
};
const config = leerConfigGrupo(ENV)!;

describe("configuración: sin variables no hace nada", () => {
  it("falta cualquiera de las obligatorias → null (apagado)", () => {
    expect(leerConfigGrupo({})).toBeNull();
    for (const k of ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "GRUPO_WHATSAPP_CLAVE"]) {
      expect(leerConfigGrupo({ ...ENV, [k]: "" })).toBeNull();
    }
  });
  it("valores por defecto y validaciones", () => {
    expect(config).toMatchObject({ asunto: "Lymbika Equipo", nombreAgente: "asistente", versionGraph: "v27.0", idiomaPlantilla: "es_MX", grupoId: "GRUPO1" });
    expect(config.resumen).toEqual({ activo: true, hora: 9, minuto: 0, dias: [1, 2, 3, 4, 5] });
    expect(() => leerConfigGrupo({ ...ENV, GRUPO_WHATSAPP_CLAVE: "corta" })).toThrow(/32/);
    expect(leerConfigGrupo({ ...ENV, GRUPO_RESUMEN: "0" })!.resumen.activo).toBe(false);
    // Sin GRUPO_IA el modelo no contesta ni lee fotos: en el grupo contesta el equipo.
    expect(leerConfigGrupo({ ...ENV, GRUPO_IA: undefined })!.ia).toBe(false);
    expect(config.ia).toBe(true);
    expect(leerDias("1-6")).toEqual([1, 2, 3, 4, 5, 6]);
    expect(leerDias("1,3")).toEqual([1, 3]);
    expect(leerDias("x")).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("webhook: firma y handshake", () => {
  const cuerpo = Buffer.from('{"entry":[]}');
  const firma = (b: Buffer, s = ENV.WHATSAPP_APP_SECRET) => `sha256=${createHmac("sha256", s).update(b).digest("hex")}`;
  it("acepta solo la firma HMAC del cuerpo crudo con el secreto de la app", () => {
    expect(firmaValida(cuerpo, firma(cuerpo), ENV.WHATSAPP_APP_SECRET)).toBe(true);
    expect(firmaValida(Buffer.from('{"entry": []}'), firma(cuerpo), ENV.WHATSAPP_APP_SECRET)).toBe(false);
    expect(firmaValida(cuerpo, firma(cuerpo, "otro"), ENV.WHATSAPP_APP_SECRET)).toBe(false);
    expect(firmaValida(cuerpo, undefined, ENV.WHATSAPP_APP_SECRET)).toBe(false);
    expect(firmaValida(cuerpo, "sha256=zz", ENV.WHATSAPP_APP_SECRET)).toBe(false);
  });
  it("handshake: challenge solo con el verify token correcto", () => {
    const u = (t: string) => new URL(`http://x/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=987`);
    expect(responderHandshake(u(ENV.WHATSAPP_VERIFY_TOKEN), ENV.WHATSAPP_VERIFY_TOKEN)).toBe("987");
    expect(responderHandshake(u("malo"), ENV.WHATSAPP_VERIFY_TOKEN)).toBeNull();
  });
});

describe("detección en texto (reglas, sin modelo)", () => {
  it("folio, estudio, cotización y cita", () => {
    const d = detectarEnTexto("LYM-TEST-G01 ya trae biometría hemática, pide cotización y cita el 9/12", "2026-12-06");
    expect(d).toMatchObject({ folio: "LYM-TEST-G01", estudios: ["Biometría hemática"], cotizacion: true, cita: "2026-12-09", pago: false });
    expect(hayAlgo(d)).toBe(true);
  });
  it("alta: nombre y teléfono", () => {
    const d = detectarEnTexto("Paciente: Laura Sintética Prueba, tel 656 999 0011, interesada en hernia.", "2026-12-06");
    expect(d).toMatchObject({ nombre: "Laura Sintética Prueba", telefono: "6569990011", servicio: "hernia" });
    expect(hayAlgo(d)).toBe(true);
  });
  it("charla sin dato de paciente no propone nada", () => {
    expect(hayAlgo(detectarEnTexto("buenos días, ¿quién trae el café? la cotización de la renta sale el lunes", "2026-12-06"))).toBe(false);
    expect(hayAlgo(detectarEnTexto("LYM-TEST-G01 ok gracias", "2026-12-06"))).toBe(false);
  });
  it("pago y combinar archivo + leyenda (gana lo escrito)", () => {
    const leyenda = detectarEnTexto("comprobante de LYM-TEST-G02", "2026-12-06");
    expect(leyenda.pago).toBe(true);
    const archivo = { ...vacio(), folio: "LYM-TEST-G09", estudios: ["Ultrasonido"] };
    expect(combinar(archivo, leyenda)).toMatchObject({ folio: "LYM-TEST-G02", estudios: ["Ultrasonido"], pago: true });
  });
});

describe("propuestas: «confirmo N» y privacidad", () => {
  it("formatos de confirmación", () => {
    expect(CONFIRMA.exec("confirmo 3")?.[1]).toBe("3");
    expect(CONFIRMA.exec("Confirmo #12 nuevo")?.slice(1, 3)).toEqual(["12", "nuevo"]);
    expect(CONFIRMA.exec("confirmo 4 LYM-2026-000012")?.[2]).toBe("LYM-2026-000012");
    expect(CONFIRMA.exec("no confirmo 3")).toBeNull();
    expect(CONFIRMA.exec("confirmo que sí")).toBeNull();
  });
  it("el texto del grupo lleva folio y nombre de pila, nunca teléfono ni apellido", () => {
    const d = detectarEnTexto("Paciente: Laura Sintética Prueba, tel 656 999 0011, cotización", "2026-12-06");
    const t = textoPropuesta({ n: 7, autorWa: "x", autor: "Mario Sintético", mensajeId: "m", caso: null, alta: { nombre: d.nombre!, telefono: d.telefono!, servicio: null }, acciones: accionesDe(d), exp: 0 });
    expect(t).toMatch(/Propuesta 7 \(de Mario\): alta de paciente nueva: Laura — cotización/);
    expect(t).toMatch(/confirmo 7/);
    expect(t).not.toMatch(/Sintética|6569990011|0011/);
    const c = textoPropuesta({ n: 8, autorWa: "x", autor: "Vera", mensajeId: "m", caso: { documentId: "d", folio: "LYM-TEST-G01", nombrePila: "Ana" }, alta: null, acciones: [{ k: "cita", fecha: "2026-12-09" }], exp: 0 });
    expect(c).toMatch(/LYM-TEST-G01 \(Ana\) — cita el 09\/12/);
  });
  it("la respuesta del modelo no publica teléfonos", () => {
    expect(limpiarRespuesta("Llama al 656 999 0011 o +52 1 656 999 0011; folio LYM-TEST-G01, 3 tareas")).toBe("Llama al [teléfono] o [teléfono]; folio LYM-TEST-G01, 3 tareas");
  });
});

describe("herramientas en el grupo: solo lectura", () => {
  const ctx = (canal?: "grupo"): Contexto => ({
    usuario: { id: 1, documentId: "u", nombre: "U" },
    strapi: new ClienteStrapi("http://127.0.0.1:9", "a.b.c"),
    secretoPropuestas: "s".repeat(40),
    almacen: new AlmacenPropuestas(),
    aprobadas: new Set(),
    emitidas: [],
    ahora: () => new Date(),
    ...(canal ? { canal } : {}),
  });
  const cfg = { modelo: "m", esfuerzo: "low", maxTurnos: 3, maxCostoUsd: 0.1, dirDatos: ".tmp/agente-prueba-grupo" } as any;
  it("allowedTools del grupo = lectura, con el anexo de privacidad", () => {
    const o = opcionesDelAgente(ctx("grupo"), cfg);
    expect(o.allowedTools).toEqual(NOMBRES_MCP_GRUPO);
    expect(o.systemPrompt).toContain(ANEXO_GRUPO);
    for (const escritura of ["crear_tarea", "actualizar_tarea", "proponer_alta_caso", "aplicar_propuesta", "registrar_actividad", "leer_expediente", "leer_hoja"]) {
      expect(NOMBRES_MCP_GRUPO.some((n) => n.endsWith(`__${escritura}`))).toBe(false);
    }
    expect(opcionesDelAgente(ctx(), cfg).allowedTools).toEqual(NOMBRES_MCP);
  });
});

describe("resumen de la mañana", () => {
  const r = config.resumen;
  // 2026-12-07 es lunes; Juárez = UTC-7 en diciembre.
  it("solo en día hábil, desde la hora y hasta 3 h después", () => {
    expect(tocaResumen(r, new Date("2026-12-07T16:05:00Z"))).toBe(true); // 09:05
    expect(tocaResumen(r, new Date("2026-12-07T15:55:00Z"))).toBe(false); // 08:55
    expect(tocaResumen(r, new Date("2026-12-07T19:30:00Z"))).toBe(false); // 12:30
    expect(tocaResumen(r, new Date("2026-12-06T16:05:00Z"))).toBe(false); // domingo
  });
  it("publica una vez: Strapi dice si ya salió; se marca solo si Meta aceptó", async () => {
    const lunes = new Date("2026-12-07T16:05:00Z");
    const strapi = { resumen: vi.fn(async () => ({ fecha: "2026-12-07", yaEnviado: false, texto: "Buenos días, equipo." })), resumenEnviado: vi.fn(async () => {}) };
    const publicar = vi.fn(async () => "wamid.1");
    expect(await pasadaResumen(config, strapi, { publicar }, lunes)).toBe("enviado");
    expect(publicar).toHaveBeenCalledWith("Buenos días, equipo.");
    expect(strapi.resumenEnviado).toHaveBeenCalledTimes(1);

    strapi.resumen.mockResolvedValueOnce({ fecha: "2026-12-07", yaEnviado: true, texto: "x" });
    expect(await pasadaResumen(config, strapi, { publicar }, lunes)).toBe("ya_enviado");

    const falla = vi.fn(async () => null);
    await expect(pasadaResumen(config, strapi, { publicar: falla }, lunes)).rejects.toThrow();
    expect(strapi.resumenEnviado).toHaveBeenCalledTimes(1);
    expect(await pasadaResumen({ ...config, grupoId: null }, strapi, { publicar }, lunes)).toBe("sin_grupo");
  });
});

describe("cliente Graph (fetch falso)", () => {
  it("texto al grupo con recipient_type group; invitación con parámetro group_id", async () => {
    const llamadas: any[] = [];
    const f = (async (url: string, init: any) => {
      llamadas.push({ url, cuerpo: JSON.parse(init.body) });
      return new Response(JSON.stringify({ messages: [{ id: "wamid.9" }] }), { status: 200 });
    }) as any;
    const g = new ClienteGraph(config, f);
    expect(await g.enviarTextoAlGrupo("GRUPO1", "hola")).toBe("wamid.9");
    await g.enviarInvitacion("526560000101", "group_invite", "es_MX", "GRUPO1");
    expect(llamadas[0].url).toBe("https://graph.facebook.com/v27.0/123456789/messages");
    expect(llamadas[0].cuerpo).toMatchObject({ recipient_type: "group", to: "GRUPO1", type: "text" });
    expect(llamadas[1].cuerpo.template.components[0].parameters[0]).toEqual({ type: "group_id", group_id: "GRUPO1" });
  });
});

/** Mensaje de texto del webhook tal como lo manda Meta (campos de grupo). */
const webhook = (msgs: any[], contactos: any[] = []) => ({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { messaging_product: "whatsapp", contacts: contactos, messages: msgs } }] }] });
const texto = (id: string, from: string | undefined, body: string, extra: any = {}) => ({ id, group_id: "GRUPO1", ...(from ? { from } : {}), type: "text", text: { body }, ...extra });

function agenteFalso(opciones: { conversar?: any; lector?: any; ia?: boolean } = {}) {
  const publicados: string[] = [];
  const identificar = vi.fn(async (wa: string) => (wa === "5216560000101" ? { documentId: "v", nombre: "Vera Sintética", nivel: "operativo" } : null));
  const conversar = opciones.conversar ?? vi.fn(async () => "Tienes 2 pendientes.");
  const descargarMedia = vi.fn(async () => ({ bytes: Buffer.from("x"), mime: "image/jpeg" }));
  const agente = new AgenteGrupo({
    config: { ...config, ia: opciones.ia ?? true },
    servicio: { strapiUrl: "http://127.0.0.1:9", secretoPropuestas: "s".repeat(40) },
    graph: { enviarTextoAlGrupo: vi.fn(async (_g: string, t: string) => (publicados.push(t), `wamid.${publicados.length}`)), descargarMedia },
    strapi: { identificar, sesion: vi.fn(async () => null) },
    lector: opciones.lector ?? null,
    conversar,
    log: () => {},
  });
  // Sin Strapi: la sesión es un contexto falso.
  (agente as any).contexto = async () => ({ canal: "grupo" });
  return { agente, publicados, identificar, conversar, descargarMedia };
}

describe("agente en el grupo (dobles)", () => {
  it("ignora otro grupo, a quien no es del equipo y a quien llega sin teléfono", async () => {
    const { agente, publicados, conversar } = agenteFalso();
    await agente.procesar(webhook([{ ...texto("a", "5216560000101", "asistente ¿qué tengo?"), group_id: "OTRO" }]));
    await agente.procesar(webhook([texto("b", "5216569999999", "asistente ¿qué tengo?")]));
    await agente.procesar(webhook([texto("c", undefined, "asistente ¿qué tengo?", { from_user_id: "MX.123" })]));
    expect(conversar).not.toHaveBeenCalled();
    expect(publicados).toEqual([]);
  });
  it("contesta cuando lo mencionan o le responden; cada mensaje una sola vez", async () => {
    const { agente, publicados, conversar } = agenteFalso();
    const m = texto("d", "5216560000101", "@asistente ¿qué pendientes tengo?");
    await agente.procesar(webhook([m]));
    await agente.procesar(webhook([m])); // reintento de Meta
    expect(conversar).toHaveBeenCalledTimes(1);
    expect(conversar.mock.calls[0][1]).toMatch(/Vera Sintética.*\n@asistente/s);
    expect(publicados).toEqual(["Tienes 2 pendientes."]);
    // Respuesta a un mensaje del bot (context.id), sin mencionarlo.
    await agente.procesar(webhook([texto("e", "5216560000101", "¿y mañana?", { context: { id: "wamid.1" } })]));
    expect(conversar).toHaveBeenCalledTimes(2);
  });
  it("sin GRUPO_IA no contesta el modelo ni lee fotos: contesta el equipo", async () => {
    const lector = vi.fn(async () => null);
    const { agente, publicados, conversar } = agenteFalso({ ia: false, lector });
    await agente.procesar(webhook([texto("s1", "5216560000101", "@asistente ¿qué pendientes tengo?")]));
    await agente.procesar(webhook([texto("s2", "5216560000101", "¿y mañana?", { context: { id: "wamid.1" } })]));
    expect(conversar).not.toHaveBeenCalled();
    expect(lector).not.toHaveBeenCalled();
    expect(publicados).toEqual([]);
  });
  it("teléfono por contacts[].wa_id cuando Meta omite `from`", async () => {
    const { agente, conversar } = agenteFalso();
    await agente.procesar(webhook([texto("f", undefined, "asistente hola", { from_user_id: "MX.1" })], [{ user_id: "MX.1", wa_id: "5216560000101" }]));
    expect(conversar).toHaveBeenCalledTimes(1);
  });
  it("«confirmo N» sin propuesta: lo dice y no guarda nada", async () => {
    const { agente, publicados } = agenteFalso();
    await agente.procesar(webhook([texto("g", "5216560000101", "confirmo 5")]));
    expect(publicados[0]).toMatch(/no tengo la propuesta 5/);
  });
  it("foto: se lee en memoria con el lector; sin lector ni se descarga", async () => {
    const lector = vi.fn(async () => null);
    const con = agenteFalso({ lector });
    await con.agente.procesar(webhook([{ id: "h", group_id: "GRUPO1", from: "5216560000101", type: "image", image: { id: "MEDIA1", mime_type: "image/jpeg" } }]));
    expect(con.descargarMedia).toHaveBeenCalledWith("MEDIA1");
    expect(lector).toHaveBeenCalledTimes(1);
    const sin = agenteFalso();
    await sin.agente.procesar(webhook([{ id: "i", group_id: "GRUPO1", from: "5216560000101", type: "image", image: { id: "MEDIA2" } }]));
    expect(sin.descargarMedia).not.toHaveBeenCalled();
  });
});

describe("servidor: /whatsapp/webhook", () => {
  async function levantar(grupo: any, claveServidor: string | null = "clave-servidor-0123456789-0123456789") {
    const s = crearServidor(
      { strapiUrl: "http://127.0.0.1:9", secretoPropuestas: "s".repeat(40), host: "127.0.0.1", puerto: 0, modelo: "m", maxTurnos: 1, maxCostoUsd: 0.1, esfuerzo: "low", dirDatos: ".tmp/x", origenesPermitidos: [], claveServidor, produccion: false },
      { grupo },
    );
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r()));
    return { s, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
  }
  it("handshake y firma, sin X-Agente-Clave; procesa después de responder 200", async () => {
    const procesar = vi.fn(async () => {});
    const { s, url } = await levantar({ config, agente: { procesar } });
    try {
      const ok = await fetch(`${url}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${ENV.WHATSAPP_VERIFY_TOKEN}&hub.challenge=42`);
      expect([ok.status, await ok.text()]).toEqual([200, "42"]);
      expect((await fetch(`${url}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=malo&hub.challenge=42`)).status).toBe(403);

      const cuerpo = JSON.stringify(webhook([texto("z", "5216560000101", "hola")]));
      const malo = await fetch(`${url}/whatsapp/webhook`, { method: "POST", body: cuerpo, headers: { "X-Hub-Signature-256": "sha256=00" } });
      expect(malo.status).toBe(401);
      expect(procesar).not.toHaveBeenCalled();
      const firma = `sha256=${createHmac("sha256", ENV.WHATSAPP_APP_SECRET).update(cuerpo).digest("hex")}`;
      const bueno = await fetch(`${url}/whatsapp/webhook`, { method: "POST", body: cuerpo, headers: { "X-Hub-Signature-256": firma } });
      expect(bueno.status).toBe(200);
      expect(procesar).toHaveBeenCalledWith(JSON.parse(cuerpo));
    } finally {
      s.close();
    }
  });
  it("sin variables del grupo la ruta no existe (cae en la clave del servidor)", async () => {
    const { s, url } = await levantar(null);
    try {
      expect((await fetch(`${url}/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1`)).status).toBe(401);
    } finally {
      s.close();
    }
  });
});
