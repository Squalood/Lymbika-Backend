/**
 * Prueba 42 — citas apartadas desde las páginas de farmacia contra Strapi local (semilla
 * sintética): se aparta sin sesión, la hora deja de estar libre (sin datos del paciente), el
 * equipo ve el caso y la misma hora no se aparta dos veces.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL as STRAPI, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: ReturnType<typeof semilla>;
const ZONA = "America/Chihuahua";
// Pasado mañana en Delicias, a una hora que ninguna otra prueba usa.
const fecha = new Date(Date.now() + 2 * 864e5).toLocaleDateString("en-CA", { timeZone: ZONA });
const hora = `1${Math.floor(Math.random() * 8)}:${["00", "20", "40"][Math.floor(Math.random() * 3)]}`;
const cita = { doctor: "dr-sintetico-a", fecha, hora, zona: ZONA, duracion: 20, nombre: "Paciente Sintética", telefono: "6390000000", consentimiento: true, paraQuien: "Para mí", pagina: "/rc-farma-delicias" };
const apartar = (cuerpo: unknown) =>
  fetch(`${STRAPI}/api/cases/cita`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
const ocupados = async () => {
  const r = await fetch(`${STRAPI}/api/cases/cita/ocupados?doctor=dr-sintetico-a&zona=${encodeURIComponent(ZONA)}&desde=${fecha}&dias=1`);
  return { status: r.status, json: await r.json() };
};

let documentId = "";

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
});

// El caso es del doctor A sintético: se cierra al final para no cambiar lo que otras pruebas
// cuentan como prospectos del doctor A.
afterAll(async () => {
  if (documentId) await api(s.usuarios.coord1.jwt, "PUT", `/cases/${documentId}`, { data: { estado: "closed_lost" } });
});

describe("prueba 42: cita desde la página de la farmacia", () => {
  let caseNumber = "";

  it("aparta la cita sin sesión y la hora queda ocupada", async () => {
    const r = await apartar(cita);
    expect(r.status).toBe(201);
    const j = await r.json();
    expect(j).toMatchObject({ doctor: "Dr. Sintético A" });
    expect(j.cuando).toMatch(/ de /);
    caseNumber = j.caseNumber;
    const o = await ocupados();
    expect(o.status).toBe(200);
    expect(o.json.ocupados).toContain(`${fecha}T${hora}`);
    // Solo horas: nada del paciente.
    expect(JSON.stringify(o.json)).not.toContain("Sintética");
  });

  it("la misma hora, o una que se encima, no se aparta dos veces", async () => {
    expect((await apartar({ ...cita, nombre: "Otra Sintética" })).status).toBe(409);
    const [h, m] = hora.split(":").map(Number);
    const encima = `${String(h).padStart(2, "0")}:${String(m + 10).padStart(2, "0")}`;
    expect((await apartar({ ...cita, hora: encima })).status).toBe(409);
  });

  it("el equipo ve el caso con la cita y el doctor", async () => {
    const r = await api(s.usuarios.coord1.jwt, "GET", `/cases?filters[caseNumber][$eq]=${caseNumber}`);
    expect(r.status).toBe(200);
    const c = r.json.data[0];
    documentId = c.documentId;
    expect(c).toMatchObject({ estadoContacto: "agendado", intent: "schedule", source: "farmacia_cita", channel: "web", landingPath: "/rc-farma-delicias" });
    expect(new Date(c.citaConsulta).toISOString()).toBe(new Date(`${fecha}T${hora}:00-06:00`).toISOString());
    // El doctor quedó ligado: la búsqueda de horas ocupadas filtra por él.
    expect(c.narrative).toContain("Cita de consulta con Dr. Sintético A");
  });

  it("rechaza lo inválido", async () => {
    expect((await apartar({ ...cita, doctor: "no-existe-este-doctor", hora: "08:00" })).status).toBe(400);
    expect((await apartar({ ...cita, telefono: "12" })).status).toBe(400);
    expect((await fetch(`${STRAPI}/api/cases/cita/ocupados?doctor=dr-sintetico-a&zona=Europe/Madrid&desde=${fecha}`)).status).toBe(400);
  });
});
