/**
 * Prueba 41 — conteo de visitas y toques de las páginas de farmacia contra Strapi local
 * (semilla sintética): la página suma sin sesión (JSON o texto plano), el equipo ve el
 * resumen y un doctor no.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL as STRAPI, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: ReturnType<typeof semilla>;
const PAGINA = `prueba-conteo-${Date.now()}`;
const enviar = (cuerpo: unknown, tipo = "text/plain") =>
  fetch(`${STRAPI}/api/conteos`, { method: "POST", headers: { "Content-Type": tipo }, body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo) });

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 41: conteo de páginas", () => {
  it("suma sin sesión, en texto plano o JSON, y rechaza lo inválido", async () => {
    expect((await enviar({ pagina: PAGINA, eventos: ["vista", "agendar"] })).status).toBe(204);
    expect((await enviar({ pagina: PAGINA, eventos: ["vista", "whatsapp", "agendar"] }, "application/json")).status).toBe(204);
    expect((await enviar({ pagina: PAGINA, eventos: ["vista"] })).status).toBe(204);
    expect((await enviar({ pagina: `${PAGINA}/estudios`, eventos: ["vista"] })).status).toBe(204);
    expect((await enviar("no es json")).status).toBe(400);
    expect((await enviar({ pagina: PAGINA, eventos: ["con espacio"] })).status).toBe(400);
  });

  it("el equipo ve el resumen del día; un doctor no", async () => {
    const r = await api(s.usuarios.coord1.jwt, "GET", `/conteos/resumen?pagina=${PAGINA}`);
    expect(r.status).toBe(200);
    // La unidad trae también sus subsitios.
    expect(r.json.data.paginas.map((p: any) => p.pagina).sort()).toEqual([PAGINA, `${PAGINA}/estudios`]);
    expect(r.json.data.paginas.every((p: any) => p.unidad === PAGINA)).toBe(true);
    expect(r.json.data.paginas.find((p: any) => p.pagina === PAGINA)).toMatchObject({
      pagina: PAGINA,
      vistas: 3,
      toques: 3,
      tasa: 100,
      eventos: [{ evento: "agendar", total: 2 }, { evento: "whatsapp", total: 1 }],
    });
    expect(r.json.data.paginas.find((p: any) => p.pagina === PAGINA).porDia).toHaveLength(1);
    expect((await api(s.usuarios.esp1.jwt, "GET", "/conteos/resumen")).status).toBe(403);
    expect((await fetch(`${STRAPI}/api/conteos/resumen`)).status).toBe(403);
  });
});
