/** Correos de las citas en línea: a quién le llegan y qué no llevan (api/cita/utils/notificar-cita). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notificarCita, type CitaParaAviso } from "../../../../src/api/cita/utils/notificar-cita.ts";

const MEDICO = { id: 7, email: "medico@prueba.invalid" };
const cita: CitaParaAviso = { folio: "CITA-2026-000009", doctor: "Dra. Prueba", doctorId: "doc1", cuando: "martes 29 de diciembre, 3:00 p. m.", nombre: "Luis <b>Prueba", evento: "apartada" };

function falso(usuario: any = MEDICO, falla = false) {
  const enviados: any[] = [];
  const strapi = {
    log: { info: vi.fn(), error: vi.fn() },
    db: { query: () => ({ findOne: async () => usuario }) },
    plugin: () => ({ service: () => ({ send: async (m: any) => (falla ? Promise.reject(new Error("smtp")) : enviados.push(m)) }) }),
  };
  return { strapi, enviados, a: () => enviados.map((m) => m.to.join()) };
}

beforeEach(() => {
  vi.stubEnv("SMTP_HOST", "smtp.prueba.invalid");
  vi.stubEnv("CITA_NOTIFY_EMAILS", "equipo@prueba.invalid");
  vi.stubEnv("CLIENT_URL", "https://sitio.invalid/");
});
afterEach(() => vi.unstubAllEnvs());

describe("avisos de citas", () => {
  it("al apartar escribe al equipo y al médico, cada quien con su pantalla", async () => {
    const f = falso();
    await notificarCita(f.strapi, cita);
    expect(f.a()).toEqual(["equipo@prueba.invalid", "medico@prueba.invalid"]);
    expect(f.enviados[0].html).toContain("https://sitio.invalid/dashboard/asistente/citas");
    expect(f.enviados[1].html).toContain("https://sitio.invalid/dashboard/asistente/agenda");
    expect(f.enviados[1].html).toContain("Luis &lt;b&gt;Prueba");
  });
  it("si cancela el equipo avisa solo al médico; si canceló él mismo, a nadie", async () => {
    const f = falso();
    await notificarCita(f.strapi, { ...cita, evento: "cancelada_equipo", porUsuario: 3 });
    expect(f.a()).toEqual(["medico@prueba.invalid"]);
    const g = falso();
    await notificarCita(g.strapi, { ...cita, evento: "cancelada_equipo", porUsuario: MEDICO.id });
    expect(g.a()).toEqual([]);
  });
  it("médico sin usuario: solo el equipo; médico en la lista del equipo: un solo correo", async () => {
    const f = falso(null);
    await notificarCita(f.strapi, cita);
    expect(f.a()).toEqual(["equipo@prueba.invalid"]);
    vi.stubEnv("CITA_NOTIFY_EMAILS", "Medico@prueba.invalid");
    const g = falso();
    await notificarCita(g.strapi, cita);
    expect(g.enviados).toHaveLength(1);
  });
  it("sin SMTP no envía y si el correo falla no lanza", async () => {
    await expect(notificarCita(falso(MEDICO, true).strapi, cita)).resolves.toBeUndefined();
    vi.stubEnv("SMTP_HOST", "");
    const f = falso();
    await notificarCita(f.strapi, cita);
    expect(f.enviados).toEqual([]);
  });
});
