/**
 * Prueba 46 — Servicios y tarifas del médico (23-dic-2026): el doctor edita su perfil y se
 * publica; un precio no se escribe, se vuelve solicitud para coordinación. Strapi local con
 * datos sintéticos.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";

const RUTA = "/consultas/doctor/clinica";
let s: any;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

describe("prueba 46: servicios y tarifas del médico", () => {
  it("el perfil se guarda, el precio queda como solicitud y nadie edita lo ajeno", async () => {
    const esp1 = s.usuarios.esp1.jwt;

    // Coordinación sin ficha de médico no tiene clínica.
    expect((await api(s.usuarios.coord1.jwt, "GET", RUTA)).status).toBe(403);

    const antes = await api(esp1, "GET", RUTA);
    expect(antes.status).toBe(200);
    expect(antes.json.data.puedeEditar).toBe(true);
    const precioAntes = antes.json.data.precioConsulta;

    // Perfil: se publica al guardar.
    const about = `Atiendo adultos (prueba ${Date.now()})`;
    const g = await api(esp1, "PUT", RUTA, { data: { perfil: { about, startAvailability: "09:00", closedAvailability: "18:00", dayAvailable: "Lunes a viernes" } } });
    expect(g.status).toBe(200);
    expect(g.json.data.perfil).toMatchObject({ about, startAvailability: "09:00", closedAvailability: "18:00", dayAvailable: "Lunes a viernes" });
    expect(g.json.meta.preciosPedidos).toBe(0);

    // Precio: no cambia; queda una solicitud abierta con el antes y el después.
    const nuevo = (Number(precioAntes) || 199) + 51;
    const p = await api(esp1, "PUT", RUTA, { data: { precioConsulta: nuevo, nota: "Subió la renta del consultorio" } });
    expect(p.status).toBe(200);
    expect(p.json.meta.preciosPedidos).toBe(1);
    expect(p.json.data.precioConsulta).toBe(precioAntes);
    expect(p.json.data.solicitudes[0].lineas[0]).toMatch(/Precio de consulta en su perfil: .* → \$/);
    // La misma solicitud dos veces no duplica la tarea.
    const otra = await api(esp1, "PUT", RUTA, { data: { precioConsulta: nuevo } });
    expect(otra.json.meta.solicitud).toBe(p.json.meta.solicitud);

    // Validaciones: hora mal escrita, tarifa que no es suya.
    expect((await api(esp1, "PUT", RUTA, { data: { perfil: { startAvailability: "9am" } } })).status).toBe(400);
    expect((await api(esp1, "PUT", RUTA, { data: { tarifas: [{ documentId: "z".repeat(24), precio: 100 }] } })).status).toBe(400);

    // El otro doctor no ve el texto del primero.
    const esp2 = await api(s.usuarios.esp2.jwt, "GET", RUTA);
    expect(esp2.status).toBe(200);
    expect(esp2.json.data.perfil.about).not.toBe(about);
  });
});
