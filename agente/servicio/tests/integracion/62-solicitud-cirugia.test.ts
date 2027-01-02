/**
 * Prueba 62 — «Cuéntame la cirugía»: dictar, revisar y enviar (30-dic-2026, Dr. Parra). Datos sintéticos.
 * Sin paquete y sin precio también avanza; un caso y una sola tarea aunque se repita; siempre con
 * responsable y fecha; nunca emite cotización ni autoriza la cirugía.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";
import { hoyJuarez } from "../fixtures/casos-sinteticos.mjs";

const DICTADO = "L5-S1, cinco horas de quirófano, tres días posoperatorio de hospital, microscopio";
const HOJA = { nivel: "L5-S1", horasQuirofano: 5, diasHospital: 3, equipo: ["Microscopio"], hospital: { modo: "proponer" } };
let s: any, cirujano: string, otro: string, coord: string;
const enviar = (jwt: string, d: any) => api(jwt, "POST", "/paquetes-cirugia/solicitud", { data: d });
const nuevo = (nombre: string, telefono: string, extra = {}) => ({ nombre, telefono, consentimiento: true, ...extra });
const tareas = async (caso: string) => (await api(coord, "GET", `/tareas?caso=${caso}&pageSize=100`)).json.data.filter((t: any) => /^Cotizar cirugía/.test(t.titulo));

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  cirujano = s.usuarios.esp1.jwt;
  otro = s.usuarios.esp2.jwt;
  coord = s.fase2.equipo.cotizaciones.jwt;
});

describe("prueba 62: dictar, revisar y enviar", () => {
  it("dictado: acomoda lo dicho, tira lo inventado y si el modelo falla lo dice", async () => {
    const r = await api(cirujano, "POST", "/consultas/doctor/dictado", { data: { tipo: "cirugia", texto: DICTADO, simular: "ok" } });
    expect(r.status).toBe(200);
    expect(r.json.data.hoja).toMatchObject({ cirugia: null, nivel: "L5-S1", horasQuirofano: 5, diasHospital: 3, equipo: ["Microscopio"], implantes: [] });
    expect((await api(cirujano, "POST", "/consultas/doctor/dictado", { data: { tipo: "cirugia", texto: DICTADO, simular: "falla" } })).status).toBeGreaterThanOrEqual(400);
  });

  it("sin paquete ni precio: crea caso y tarea con responsable y fecha; el texto queda completo", async () => {
    const largo = `${DICTADO}. ${"Detalle sintético que no se corta. ".repeat(60)}FIN`;
    const r = await enviar(cirujano, { opKey: "prueba62:alta", texto: largo, hoja: HOJA, paciente: nuevo("Paciente Sintético Dictado", "6560006201") });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ creado: true });
    expect(r.json.data.responsable).toBeTruthy();
    expect(r.json.data.vence > hoyJuarez()).toBe(true);
    expect(r.json.data.faltan).toContain("cirugía");
    const v = (await api(cirujano, "GET", `/paquetes-cirugia/caso/${r.json.data.caso}`)).json.data;
    expect(v.solicitud.texto).toBe(largo);
    expect(v.cotizacion).toBeNull();
    expect(v.autorizacionClinica).toBeNull();
    expect(await tareas(r.json.data.caso)).toHaveLength(1);
    // El equipo no la cambia por la ruta genérica.
    await api(coord, "PUT", `/cases/${r.json.data.caso}`, { data: { solicitudCirugia: { texto: "otro" } } });
    expect((await api(coord, "GET", `/paquetes-cirugia/caso/${r.json.data.caso}`)).json.data.solicitud.texto).toBe(largo);
  });

  it("dos toques o un reintento: un caso, una tarea", async () => {
    const d = { opKey: "prueba62:doble", texto: DICTADO, hoja: HOJA, paciente: nuevo("Paciente Sintético Doble", "6560006202") };
    const rs = await Promise.all([enviar(cirujano, d), enviar(cirujano, d), enviar(cirujano, d)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(new Set(rs.map((r) => r.json.data.caso)).size).toBe(1);
    const caso = rs[0].json.data.caso;
    // Otra versión del mismo paciente: actualiza la misma tarea.
    const r = await enviar(cirujano, { ...d, opKey: "prueba62:doble2", hoja: { ...HOJA, cirugia: "Microdiscectomía" }, paciente: { caso } });
    expect(r.json.data).toMatchObject({ caso, creado: false, actualizado: true });
    const t = await tareas(caso);
    expect(t).toHaveLength(1);
    expect(t[0].titulo).toContain("Microdiscectomía");
  });

  it("mismo WhatsApp y otro nombre: pregunta; «es otro» hace caso aparte una sola vez", async () => {
    const d = { opKey: "prueba62:familiar", texto: DICTADO, hoja: HOJA, paciente: nuevo("Familiar Distinto", "6560006202") };
    const duda = await enviar(cirujano, d);
    expect(duda.json.data.duda).toMatchObject({ paciente: "Paciente Sintético Doble" });
    const a = await enviar(cirujano, { ...d, paciente: { ...d.paciente, otroPaciente: true } });
    const b = await enviar(cirujano, { ...d, paciente: { ...d.paciente, otroPaciente: true } });
    expect(a.json.data.creado).toBe(true);
    expect(a.json.data.caso).not.toBe(duda.json.data.duda.caso);
    expect(b.json.data.caso).toBe(a.json.data.caso);
  });

  it("hospital sin precio autorizado se puede elegir; con precio, liga su paquete sin emitir cotización", async () => {
    const h = s.fase2.paquete.hospitales;
    const sin = await enviar(cirujano, { opKey: "prueba62:sinprecio", texto: DICTADO, hoja: { ...HOJA, hospital: { modo: "elegido", documentId: h.star } }, paciente: nuevo("Paciente Sin Precio", "6560006203") });
    expect(sin.status).toBe(200);
    const v = (await api(cirujano, "GET", `/paquetes-cirugia/caso/${sin.json.data.caso}`)).json.data;
    expect(v.hospital.documentId).toBe(h.star);
    expect(v.paquete).toBeNull();
    expect((await enviar(cirujano, { opKey: "prueba62:ajeno", texto: DICTADO, hoja: { ...HOJA, hospital: { modo: "proponer" } }, paquete: s.fase2.paquete.rateA, paciente: { caso: sin.json.data.caso } })).status).toBe(400);
  });

  it("varios hospitales para comparar: un caso sin hospital fijo y una tarea con todas las opciones", async () => {
    const h = s.fase2.paquete.hospitales;
    const opciones = [{ documentId: h.star }, { documentId: h.ema }, { documentId: null, nombre: "Hospital Fuera de Lista" }];
    const r = await enviar(cirujano, { opKey: "prueba62:varios", texto: DICTADO, hoja: { ...HOJA, hospital: { modo: "elegido", opciones } }, paciente: nuevo("Paciente Sintético Compara", "6560006210") });
    expect(r.status).toBe(200);
    const v = (await api(cirujano, "GET", `/paquetes-cirugia/caso/${r.json.data.caso}`)).json.data;
    expect(v.hospital).toBeNull();
    expect(v.solicitud.hoja.hospital.opciones).toHaveLength(3);
    const [t] = await tareas(r.json.data.caso);
    expect(t.titulo).toContain("y Hospital Fuera de Lista");
    const cinco = [1, 2, 3, 4, 5].map((n) => ({ documentId: null, nombre: `Hospital ${n}` }));
    expect((await enviar(cirujano, { opKey: "prueba62:cinco", texto: DICTADO, hoja: { ...HOJA, hospital: { modo: "elegido", opciones: cinco } }, paciente: { caso: r.json.data.caso } })).json.error.message).toMatch(/hasta 4/);
    // «Lo de mi última cirugía»: sin nada del paciente.
    const u = (await api(cirujano, "GET", "/paquetes-cirugia/ultima-solicitud")).json.data;
    expect(u).toMatchObject({ equipo: ["Microscopio"] });
    expect(JSON.stringify(u)).not.toMatch(/Compara|656000|L5-S1/);
  });

  it("sin paquete: el equipo propone precios, dirección autoriza de un toque y el pendiente se cierra", async () => {
    const dir = s.fase2.equipo.direccion.jwt;
    const r = await enviar(cirujano, { opKey: "prueba62:manual", texto: DICTADO, hoja: { ...HOJA, cirugia: "Cirugía sin plantilla" }, paciente: nuevo("Paciente Sintético Manual", "6560006211") });
    const caso = r.json.data.caso;
    const ruta = `/paquetes-cirugia/caso/${caso}/cotizacion`;
    const d = { precios: [{ hospital: "star medica", importe: 120000 }, { hospital: "UME", importe: "98,500" }, { hospital: "Hospital Fuera del Catálogo", importe: 99000 }], incluye: ["Honorarios del cirujano", "Hospital"], vigenteHasta: "2099-01-31" };
    expect((await api(cirujano, "POST", ruta, { data: d })).status).toBe(403);
    expect((await api(coord, "POST", ruta, { data: { ...d, precios: [{ hospital: "UME", importe: 0 }] } })).status).toBe(400);
    const p = (await api(coord, "POST", ruta, { data: d })).json.data;
    expect(p.cotizacion).toBeNull(); // propuesta: todavía no es cotización
    expect(p.propuesta.precios).toEqual([{ hospital: "Star Médica", importe: 120000 }, { hospital: "UME", importe: 98500 }, { hospital: "Hospital Fuera del Catálogo", importe: 99000 }]);
    expect((await api(cirujano, "GET", `/paquetes-cirugia/caso/${caso}`)).json.data.propuesta).toBeNull();
    const e = (await api(dir, "POST", ruta, { data: d })).json.data;
    expect(e.propuesta).toBeNull();
    expect(e.cotizacion).toMatchObject({ version: 1, importe: 98500, cirugia: "Cirugía sin plantilla" });
    expect(e.cotizacion.opciones).toHaveLength(3);
    expect((await tareas(caso)).every((t: any) => t.estado === "hecha")).toBe(true);
    const fuera = (await api(cirujano, "POST", `${ruta}/elegir`, { data: { hospital: "Hospital Fuera del Catálogo" } })).json.data;
    expect(fuera.cotizacion).toMatchObject({ elegida: "Hospital Fuera del Catálogo", importe: 99000 });
    const f = (await api(cirujano, "POST", `${ruta}/elegir`, { data: { hospital: "UME" } })).json.data;
    expect(f.hospital.nombre).toBe("UME");
    expect(f.cotizacion).toMatchObject({ elegida: "UME", importe: 98500 });
    expect(f.avisoCotizacion).toBeNull();
  });

  it("lo que falta del paciente se señala y nadie manda casos ajenos", async () => {
    const base = { opKey: "prueba62:errores", texto: DICTADO, hoja: HOJA };
    expect((await enviar(cirujano, { ...base, paciente: { nombre: "Sin Teléfono", consentimiento: true } })).json.error.message).toMatch(/WhatsApp/);
    expect((await enviar(cirujano, { ...base, paciente: { nombre: "Sin Permiso", telefono: "6560006299" } })).json.error.message).toMatch(/autoriza/);
    expect((await enviar(coord, { ...base, paciente: nuevo("X Equipo", "6560006298") })).status).toBe(403);
    const propio = await enviar(cirujano, { ...base, opKey: "prueba62:propio", paciente: nuevo("Paciente Propio", "6560006204") });
    expect((await enviar(otro, { ...base, opKey: "prueba62:robo", paciente: { caso: propio.json.data.caso } })).status).toBe(404);
  });
});
