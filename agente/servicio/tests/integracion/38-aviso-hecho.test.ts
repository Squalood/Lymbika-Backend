/**
 * Prueba 38 — «ya envié…» en el grupo cierra el pendiente que coincide (Strapi
 * local, semilla sintética, Meta con un doble) y el estado del equipo para
 * dirección.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { leerConfigGrupo } from "../../src/grupo/config.ts";
import { AgenteGrupo } from "../../src/grupo/grupo.ts";
import { StrapiGrupo } from "../../src/grupo/strapi-grupo.ts";

const CLAVE = process.env.GRUPO_WHATSAPP_CLAVE ?? "";
const VERA = "5216560000101";
const marca = `av${Date.now().toString(36)}`;
let f: any;
let propia = "";

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
  if (!f || CLAVE.length < 32) return;
  const r = await api(f.equipo.agenda.jwt, "POST", "/tareas", {
    data: { titulo: `Enviar bitácoras ${marca} de temperatura`, tipoTrabajo: "administracion_apoyo", responsable: f.equipo.agenda.documentId, vencimiento: "2026-12-01", opKey: `prueba38:${marca}` },
  });
  propia = r.json.data.documentId;
});

describe.skipIf(!semilla().hasOwnProperty("fase2") || CLAVE.length < 32)("prueba 38: aviso de hecho y estado del equipo", () => {
  it("«ya envié las bitácoras…» la marca hecha con el mensaje como evidencia", async () => {
    const publicados: string[] = [];
    const agente = new AgenteGrupo({
      config: leerConfigGrupo({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v", GRUPO_WHATSAPP_CLAVE: CLAVE, WHATSAPP_GRUPO_ID: "G", GRUPO_PM: "1" })!,
      servicio: { strapiUrl: STRAPI_URL, secretoPropuestas: SECRETO },
      graph: { enviarTextoAlGrupo: async (_g, t) => (publicados.push(t), `wamid.${publicados.length}`), descargarMedia: async () => null },
      strapi: new StrapiGrupo(STRAPI_URL, CLAVE),
      lector: null,
      conversar: null,
      log: () => {},
    });
    await agente.procesar({ entry: [{ changes: [{ field: "messages", value: { messages: [{ id: `${marca}-1`, group_id: "G", from: VERA, type: "text", text: { body: `ya envié las bitácoras ${marca}` } }] } }] }] });
    expect(publicados.at(-1)).toMatch(/^Vera, lo marqué como hecho: «Enviar bitácoras/);
    const t = await api(f.equipo.agenda.jwt, "GET", "/tareas?responsable=yo&estado=hecha&pageSize=100");
    const fila = (t.json.data as any[]).find((x) => x.documentId === propia);
    expect(fila?.estado).toBe("hecha");
    expect(fila?.evidencia).toMatch(/Avisado en el grupo por Vera/);
  });

  it("estado del equipo: dirección sí, operativo no", async () => {
    const r = await api(f.equipo.direccion.jwt, "GET", "/operacion/equipo/estado");
    expect(r.status).toBe(200);
    expect(r.json.data.equipo.some((x: any) => /Vera/.test(x.persona))).toBe(true);
    expect((await api(f.equipo.seguimiento.jwt, "GET", "/operacion/equipo/estado")).status).toBe(403);
  });

  it("panorama: una sola lectura con ventas, pacientes, equipo y no cumplido; operativo no", async () => {
    const r = await api(f.equipo.direccion.jwt, "GET", "/operacion/panorama");
    expect(r.status).toBe(200);
    const d = r.json.data;
    expect(d.ventas.total.semana).toHaveProperty("monto");
    expect(Array.isArray(d.personalCaja)).toBe(true);
    expect(d.pacientes).toHaveProperty("casosAbiertos");
    expect(d.equipo.some((x: any) => /Vera/.test(x.persona))).toBe(true);
    expect(d.noCumplido).toHaveProperty("lista");
    expect(JSON.stringify(d.pacientes)).not.toMatch(/fullName|phone/);
    expect((await api(f.equipo.seguimiento.jwt, "GET", "/operacion/panorama")).status).toBe(403);
  });

  it("puntos físicos: dirección los configura por nombre; nadie más; un nombre que no existe no se guarda", async () => {
    const dir = f.equipo.direccion.jwt;
    expect((await api(f.equipo.seguimiento.jwt, "PUT", "/operacion/puntos", { data: { nombre: "Punto prueba" } })).status).toBe(403);
    const mal = await api(dir, "PUT", "/operacion/puntos", { data: { nombre: "Punto prueba", farmacias: ["Farmacia que no existe XYZ"] } });
    expect(mal.status).toBe(400);
    const ok = await api(dir, "PUT", "/operacion/puntos", { data: { nombre: "Punto prueba", origen: ["prueba"] } });
    expect(ok.status).toBe(200);
    const r = await api(dir, "GET", "/operacion/puntos");
    expect(r.status).toBe(200);
    const p = r.json.data.puntos.find((x: any) => x.clave === "punto-prueba");
    expect(p).toHaveProperty("consumoFarmacia");
    expect(p.dinero).toBeNull(); // sin farmacia, sin dinero
    expect((await api(f.equipo.seguimiento.jwt, "GET", "/operacion/puntos")).status).toBe(403);
    expect((await api(dir, "GET", "/operacion/panorama")).json.data.puntos.some((x: any) => x.clave === "punto-prueba")).toBe(true);
    expect((await api(dir, "PUT", "/operacion/puntos", { data: { borrar: "punto-prueba" } })).status).toBe(200);
  });
});
