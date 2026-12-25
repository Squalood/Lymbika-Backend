/**
 * Prueba 47 — Coordinar sin consulta, médico referente y cotización presentada (25-dic-2026).
 * El médico pide al equipo para un paciente sin consulta; el caso queda con él como
 * referente y lo sigue viendo aunque coordinación ponga a otro cirujano. Strapi local
 * con datos sintéticos.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

const RUTA = "/consultas/doctor/coordinar";
let s: any;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

const pedido = (extra: Record<string, unknown> = {}) => ({
  data: {
    opKey: `p47-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    necesidades: [{ tipo: "cotizacion", detalle: "Colecistectomía" }],
    pacienteNombre: "Paciente Sintético Cuarenta Siete",
    pacienteTelefono: "656 000 4747",
    consentimiento: true,
    ...extra,
  },
});

describe("prueba 47: coordinar sin consulta y médico referente", () => {
  it("valida, crea el caso una sola vez y el referente no lo pierde", async () => {
    const esp1 = s.usuarios.esp1.jwt;
    const coord = s.usuarios.coord1.jwt;

    expect((await api(esp1, "POST", RUTA, pedido({ consentimiento: false }))).status).toBe(400);
    expect((await api(esp1, "POST", RUTA, pedido({ pacienteTelefono: "123" }))).status).toBe(400);
    expect((await api(esp1, "POST", RUTA, pedido({ necesidades: [{ tipo: "inventado" }] }))).status).toBe(400);

    const a = await api(esp1, "POST", RUTA, pedido());
    expect(a.status).toBe(200);
    expect(a.json.data).toMatchObject({ creado: true, pendientes: 1 });
    const caso = a.json.data.caso;

    // Mismo WhatsApp: reusa su caso abierto, no crea otro.
    const b = await api(esp1, "POST", RUTA, pedido({ necesidades: [{ tipo: "hospital", detalle: "" }] }));
    expect(b.json.data).toMatchObject({ caso, creado: false, pendientes: 1 });

    // Otro médico con el mismo WhatsApp: crea el suyo (no ve el ajeno) con aviso de duplicado.
    const c = await api(s.usuarios.esp2.jwt, "POST", RUTA, pedido());
    expect(c.json.data.creado).toBe(true);
    expect(c.json.data.caso).not.toBe(caso);
    const otro = await api(coord, "GET", `/cases/${c.json.data.caso}`);
    expect(otro.json.data.internalNotes).toMatch(/Posible duplicado/);

    // El médico que refirió ve su caso; otro médico no. (Que lo siga viendo cuando coordinación
    // cambia al cirujano lo cubre el filtro de alcance: prueba unitaria de asiste-a. Aquí el rol
    // sintético de coordinación no puede escribir relaciones con doctor.)
    expect((await api(esp1, "GET", `/cases/${caso}`)).status).toBe(200);
    expect((await api(s.usuarios.esp2.jwt, "GET", `/cases/${caso}`)).status).toBe(404);

    // Cotización presentada: se marca la fecha una vez; al desmarcar se borra.
    await api(coord, "PUT", `/cases/${caso}`, { data: { quotePresented: true } });
    const p1 = (await api(coord, "GET", `/cases/${caso}`)).json.data.cotizacionPresentadaEn;
    expect(p1).toBeTruthy();
    await api(coord, "PUT", `/cases/${caso}`, { data: { quotePresented: true } });
    expect((await api(coord, "GET", `/cases/${caso}`)).json.data.cotizacionPresentadaEn).toBe(p1);
    await api(coord, "PUT", `/cases/${caso}`, { data: { quotePresented: false } });
    expect((await api(coord, "GET", `/cases/${caso}`)).json.data.cotizacionPresentadaEn).toBeNull();

    // Lo que cobra Lymbika se captura, pero no sale por la API (privado): ni al médico ni al equipo.
    expect((await api(coord, "PUT", `/cases/${caso}`, { data: { ingresoLymbika: 5000, montoTotal: 50000 } })).status).toBe(200);
    expect((await api(coord, "GET", `/cases/${caso}`)).json.data).not.toHaveProperty("ingresoLymbika");
    // El médico no cambia montos ni quién refirió.
    await api(esp1, "PUT", `/cases/${caso}`, { data: { montoTotal: 1, doctorReferente: null } });
    expect((await api(coord, "GET", `/cases/${caso}`)).json.data.montoTotal).toBe(50000);
    const visto = (await api(esp1, "GET", `/cases/${caso}`)).json.data;
    expect(visto).not.toHaveProperty("ingresoLymbika");
    expect(visto).not.toHaveProperty("montoCobrado");
    expect(visto).not.toHaveProperty("montoTotal");
    expect((await api(esp1, "GET", `/cases/${caso}`)).status).toBe(200);
  });

  it("capturar la cirugía realizada pasa el caso a seguimiento", async () => {
    const coord = s.usuarios.coord1.jwt;
    const a = await api(s.usuarios.esp1.jwt, "POST", RUTA, pedido({ pacienteTelefono: "656 000 4848", pacienteNombre: "Paciente Sintético Cuarenta Ocho" }));
    const caso = a.json.data.caso;
    expect((await api(coord, "PUT", `/cases/${caso}`, { data: { estado: "in_decision" } })).status).toBe(200);

    // Fecha futura: no avanza.
    await api(coord, "PUT", `/cases/${caso}`, { data: { cirugiaRealizadaEn: "2099-01-01" } });
    expect((await api(coord, "GET", `/cases/${caso}`)).json.data.estado).toBe("in_decision");
    await api(coord, "PUT", `/cases/${caso}`, { data: { cirugiaRealizadaEn: null } });

    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez" }).format(new Date());
    expect((await api(coord, "PUT", `/cases/${caso}`, { data: { cirugiaRealizadaEn: hoy } })).status).toBe(200);
    expect((await api(coord, "GET", `/cases/${caso}`)).json.data.estado).toBe("in_follow_up");

    // Si el equipo la regresa a mano, volver a guardar la misma fecha no la mueve.
    await api(coord, "PUT", `/cases/${caso}`, { data: { estado: "scheduled" } });
    await api(coord, "PUT", `/cases/${caso}`, { data: { cirugiaRealizadaEn: hoy } });
    expect((await api(coord, "GET", `/cases/${caso}`)).json.data.estado).toBe("scheduled");
  });
});
