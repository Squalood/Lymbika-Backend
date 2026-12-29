/**
 * Prueba 54 — Correcciones del agente proactivo del médico (28-dic-2026, Dr. Parra). Datos sintéticos.
 *
 * 1. Alergias: lo negado no cuenta; nunca «Ninguna» si el texto menciona una; con duda, sin valor.
 * 2. Cirugía con fecha pasada y sin registrar: no sale como atrasada, se pregunta «¿Ya se realizó?»
 *    (médico y Operación). «Sí» guarda la fecha, pasa a seguimiento, deja registro y propone cerrar
 *    solo lo que servía antes de operar. Reprogramar o cancelar avisa a Lymbika sin tocar el caso.
 * 3. Un aviso urgente sale aunque ya haya 3.
 * 5. La tarea programada calcula avisos sin abrir Inicio y no duplica.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";
import { hoyJuarez, sumarDias } from "../fixtures/casos-sinteticos.mjs";

let s: any;
let dir: string;
let coord: string;
let cirujano: string; // doctor A
let otro: string; // doctor B
const hoy = hoyJuarez();

const avisos = async (jwt = cirujano) => (await api(jwt, "GET", "/avisos-medico")).json?.data;
const vista = async (caso: string) => (await api(cirujano, "GET", `/paquetes-cirugia/caso/${caso}`)).json?.data;
const clinico = (caso: string) => `/avisos-medico/clinico/${caso}`;
const realizada = (caso: string) => `/cirugia-realizada/${caso}`;

/** Caso del doctor A con su paquete lumbar; `deja` = requisito que queda pendiente (o ninguno). */
async function casoConPaquete(nombre: string, telefono: string, diasCirugia: number, deja: string | null) {
  const r = await api(cirujano, "POST", "/consultas/doctor/coordinar", {
    data: { opKey: `prueba54:${telefono}`, necesidades: [{ tipo: "cirugia" }], pacienteNombre: nombre, pacienteTelefono: telefono, consentimiento: true },
  });
  expect(r.status).toBe(200);
  const caso = r.json.data.caso;
  expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${caso}`, { data: { paquete: s.fase2.paquete.rateA, hospital: s.fase2.paquete.hospitales.star, fechaNacimiento: "1985-02-10" } })).status).toBe(200);
  expect((await api(coord, "PUT", `/cases/${caso}`, { data: { surgeryDate: `${sumarDias(hoy, diasCirugia)}T15:00:00.000Z`, estado: "scheduled" } })).status).toBe(200);
  for (const req of (await vista(caso)).requisitos) {
    if (req.clave === deja || req.aplica === "no") continue;
    expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${caso}/requisito/${req.clave}`, { data: { estado: "no_aplica", motivo: "Prueba sintética" } })).status).toBe(200);
  }
  return caso;
}

/** Instante UTC de una hora de Ciudad Juárez (respeta el horario de verano). */
function enJuarez(dia: string, hora: string) {
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "America/Ciudad_Juarez", timeZoneName: "longOffset" }).formatToParts(new Date(`${dia}T12:00:00Z`)).find((p) => p.type === "timeZoneName")!.value.replace("GMT", "");
  return new Date(`${dia}T${hora}:00${off || "Z"}`).toISOString();
}

async function tarea(caso: string, titulo: string, tipoTrabajo: string, clave: string) {
  const r = await api(dir, "POST", "/tareas", { data: { caso, titulo, tipoTrabajo, vencimiento: sumarDias(hoy, -1), opKey: `prueba54:${clave}` } });
  expect(r.status).toBeLessThan(300);
  return r.json.data.documentId as string;
}

let casoAlergias: string;
let pasadaSi: string;
let pasadaReprog: string;
let pasadaCancel: string;

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  coord = s.fase2.equipo.cotizaciones.jwt;
  cirujano = s.usuarios.esp1.jwt;
  otro = s.usuarios.esp2.jwt;
  casoAlergias = await casoConPaquete("Paciente Sintético Alergias", "6560005401", 20, null);
  pasadaSi = await casoConPaquete("Paciente Sintético Operada", "6560005402", -2, "resonancia_lumbar");
  pasadaReprog = await casoConPaquete("Paciente Sintético Reprogramada", "6560005403", -3, null);
  pasadaCancel = await casoConPaquete("Paciente Sintético Cancelada", "6560005404", -1, null);
});

describe("prueba 54: correcciones del agente proactivo", () => {
  it("1. alergias desde lo que escribe: lo negado no cuenta y nunca «Ninguna» con una alergia", async () => {
    const casos: Array<[string, string | null]> = [
      ["No tiene alergia a penicilina, pero es alérgica a sulfas", "sulfas"],
      ["Niega alergias a medicamentos, alérgico al látex", "látex"],
      ["Alérgico a penicilina, sulfas y látex", "penicilina, sulfas, látex"],
      ["niega alergias", "Ninguna"],
    ];
    for (const [texto, esperado] of casos) {
      const d = (await api(cirujano, "POST", clinico(casoAlergias), { data: { texto } })).json.data;
      const al = d.campos.find((c: any) => c.clave === "alergias");
      expect(al, texto).toMatchObject({ valor: esperado, estado: "por_confirmar" });
    }
    // Con duda: queda vacío («Falta») aunque antes dijera «Ninguna», avisa y muestra lo que dijo.
    const d = (await api(cirujano, "POST", clinico(casoAlergias), { data: { texto: "Hizo reacción a penicilina, niega alergias" } })).json.data;
    expect(d.avisos.join(" ")).toMatch(/escríbelas tú/);
    expect(d.campos.find((c: any) => c.clave === "alergias")).toMatchObject({ valor: "", estado: "falta", frase: "Hizo reacción a penicilina, niega alergias" });
    // Lo que elige con el botón no trae frase y queda confirmado solo si él lo confirma.
    const n = (await api(cirujano, "POST", clinico(casoAlergias), { data: { alergias: "Ninguna" } })).json.data;
    expect(n.campos.find((c: any) => c.clave === "alergias")).toMatchObject({ valor: "Ninguna", estado: "por_confirmar", frase: null });
  });

  it("4. nivel en cirugía de columna (paquete lumbar): sí se pregunta", async () => {
    const d = (await api(cirujano, "GET", clinico(casoAlergias))).json.data;
    expect(d.campos.map((c: any) => c.clave)).toContain("nivel");
  });

  it("2. cirugía pasada: no sale como atrasada, sale «¿Ya se realizó?»", async () => {
    const d = await avisos();
    const delCaso = d.avisos.filter((a: any) => a.caso === pasadaSi);
    expect(delCaso).toHaveLength(1);
    expect(delCaso[0]).toMatchObject({ accion: "realizada", estado: "propuesto" });
    expect(delCaso[0].texto).toMatch(/^¿Ya se realizó la cirugía de Paciente Sintético\?/);
    // Su requisito pendiente no se avisa como «Falta…» ni «Va retrasado».
    expect(d.avisos.some((a: any) => a.caso === pasadaSi && a.accion === "conseguir")).toBe(false);
    // Los botones genéricos no la responden (solo «Ahora no»).
    expect((await api(cirujano, "POST", `/avisos-medico/${delCaso[0].id}/responder`, { data: { accion: "si" } })).status).toBe(400);
  });

  it("2. médico y Operación ven la misma pregunta; otro médico y quien no tiene sesión, no", async () => {
    const m = (await api(cirujano, "GET", realizada(pasadaSi))).json.data;
    expect(m).toMatchObject({ pregunta: true, fecha: sumarDias(hoy, -2), realizadaEn: null });
    expect(m.opciones.map((o: any) => o.texto)).toEqual(["Sí, ese día", "Sí, otra fecha", "Se reprogramó", "Se canceló"]);
    expect((await api(coord, "GET", realizada(pasadaSi))).json.data.pregunta).toBe(true);
    expect((await api(otro, "GET", realizada(pasadaSi))).status).toBe(404);
    expect((await api(otro, "POST", realizada(pasadaSi), { data: { respuesta: "si_ese_dia" } })).status).toBe(404);
    expect([401, 403]).toContain((await fetch(`${STRAPI_URL}/api/cirugia-realizada/${pasadaSi}`)).status);
    // Futura no se pregunta y no se puede responder.
    expect((await api(cirujano, "GET", realizada(casoAlergias))).json.data.pregunta).toBe(false);
    expect((await api(cirujano, "POST", realizada(casoAlergias), { data: { respuesta: "si_ese_dia" } })).status).toBe(400);
    // «Sí, otra fecha» no acepta una fecha futura.
    expect((await api(cirujano, "POST", realizada(pasadaSi), { data: { respuesta: "si_otra_fecha", fecha: sumarDias(hoy, 1) } })).status).toBe(400);
  });

  it("2. «Sí, ese día»: guarda la fecha, pasa a seguimiento, deja registro y propone cerrar solo lo preoperatorio", async () => {
    const pre = await tarea(pasadaSi, "Confirmar quirófano y valoración preanestésica", "logistica_quirurgica", "pre");
    const cobro = await tarea(pasadaSi, "Cobrar anticipo de la cirugía", "pagos", "cobro");
    const estudio = await tarea(pasadaSi, "Pedir resultado de patología", "estudio", "estudio");
    const seg = await tarea(pasadaSi, "Seguimiento posoperatorio a 7 días", "seguimiento", "seg");
    // Doble toque: dos al mismo tiempo, un solo registro.
    const [r1, r2] = await Promise.all([
      api(cirujano, "POST", realizada(pasadaSi), { data: { respuesta: "si_ese_dia" } }),
      api(cirujano, "POST", realizada(pasadaSi), { data: { respuesta: "si_ese_dia" } }),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const d = r1.json.data.hecho ? r1.json.data : r2.json.data;
    expect([r1.json.repetido, r2.json.repetido].filter(Boolean)).toHaveLength(1);
    expect(d).toMatchObject({ pregunta: false, realizadaEn: sumarDias(hoy, -2), estado: "in_follow_up" });
    expect(d.hecho).toMatch(/pasó a seguimiento/);
    expect(d.registro).toHaveLength(1);
    expect(d.registro[0]).toMatchObject({ respuesta: "Sí, ese día", nombre: expect.stringMatching(/Sint/), origen: "medico" });
    const ids = d.tareasPreoperatorias.map((t: any) => t.id);
    expect(ids).toContain(pre);
    expect(d.tareasPreoperatorias.find((t: any) => t.id === pre).marcada).toBe(true);
    for (const no of [cobro, estudio, seg]) expect(ids).not.toContain(no);
    // Cerrar: solo se cierran las propuestas aunque pida otras.
    const c = (await api(cirujano, "POST", `${realizada(pasadaSi)}/cerrar-tareas`, { data: { tareas: [pre, cobro, estudio, seg] } })).json.data;
    expect(c).toMatchObject({ cerradas: 1, noSeCerraron: 3 });
    const abiertas = (await api(dir, "GET", `/tareas?caso=${pasadaSi}`)).json.data ?? [];
    const estado = (id: string) => abiertas.find((t: any) => t.documentId === id)?.estado;
    if (abiertas.length) {
      expect(estado(pre)).toBe("cancelada");
      for (const no of [cobro, estudio, seg]) expect(estado(no)).not.toBe("cancelada");
    }
    // El aviso «¿Ya se realizó?» ya no sale.
    expect((await avisos()).avisos.some((a: any) => a.caso === pasadaSi)).toBe(false);
  });

  it("2. fecha en día de Juárez: hoy 17:30 no se pregunta; ayer 23:00 sí y guarda ayer", async () => {
    const tarde = await casoConPaquete("Paciente Sintético Tarde", "6560005406", 30, null);
    expect((await api(coord, "PUT", `/cases/${tarde}`, { data: { surgeryDate: enJuarez(hoy, "17:30") } })).status).toBe(200);
    expect((await api(cirujano, "GET", realizada(tarde))).json.data).toMatchObject({ pregunta: false, fecha: hoy });
    const noche = await casoConPaquete("Paciente Sintético Noche", "6560005407", 30, null);
    expect((await api(coord, "PUT", `/cases/${noche}`, { data: { surgeryDate: enJuarez(sumarDias(hoy, -1), "23:00") } })).status).toBe(200);
    expect((await api(cirujano, "GET", realizada(noche))).json.data).toMatchObject({ pregunta: true, fecha: sumarDias(hoy, -1) });
    const d = (await api(cirujano, "POST", realizada(noche), { data: { respuesta: "si_ese_dia" } })).json.data;
    expect(d).toMatchObject({ realizadaEn: sumarDias(hoy, -1), estado: "in_follow_up" });
    expect(d.hecho).toContain(String(Number(sumarDias(hoy, -1).slice(8, 10))));
  });

  it("2. Operación: «Se reprogramó» avisa a Lymbika con tarea y no toca el caso", async () => {
    const nueva = sumarDias(hoy, 6);
    const d = (await api(coord, "POST", realizada(pasadaReprog), { data: { respuesta: "reprogramada", fecha: nueva } })).json.data;
    expect(d).toMatchObject({ pregunta: false, realizadaEn: null, estado: "scheduled" });
    expect(d.registro[0]).toMatchObject({ respuesta: "Se reprogramó", origen: "operacion", nuevaFecha: nueva });
    expect(d.tarea).toBeTruthy();
    // El médico ya no recibe la pregunta de ese caso.
    expect((await avisos()).avisos.some((a: any) => a.caso === pasadaReprog)).toBe(false);
  });

  it("2. médico: «Se canceló» avisa a Lymbika", async () => {
    const d = (await api(cirujano, "POST", realizada(pasadaCancel), { data: { respuesta: "cancelada" } })).json.data;
    expect(d).toMatchObject({ pregunta: false, realizadaEn: null });
    expect(d.hecho).toMatch(/Le avisé a Lymbika/);
    expect(d.tarea).toBeTruthy();
  });

  it("3 y 5. tarea programada: crea el aviso urgente sin abrir Inicio, aunque ya haya 3, y no duplica", async () => {
    const n0 = (await api(dir, "POST", "/avisos-medico/programado")).json.data.find((x: any) => x.medico === "dr-sintetico-a")?.avisos ?? 0;
    expect(n0).toBeGreaterThanOrEqual(3);
    const urgente = await casoConPaquete("Paciente Sintético Urgente", "6560005405", 1, "resonancia_lumbar");
    const n1 = (await api(dir, "POST", "/avisos-medico/programado")).json.data.find((x: any) => x.medico === "dr-sintetico-a").avisos;
    expect(n1).toBe(n0 + 1);
    // Otra vez, y a la vez que el médico abre Inicio: nada nuevo.
    const [p] = await Promise.all([api(dir, "POST", "/avisos-medico/programado"), avisos()]);
    expect(p.json.data.find((x: any) => x.medico === "dr-sintetico-a").avisos).toBe(n1);
    const d = await avisos();
    const delUrgente = d.avisos.filter((a: any) => a.caso === urgente);
    expect(delUrgente).toHaveLength(1);
    expect(delUrgente[0]).toMatchObject({ urgente: true, estado: "propuesto" });
    // Primero lo urgente (los urgentes van antes que lo demás).
    const primeroNoUrgente = d.avisos.findIndex((a: any) => !a.urgente);
    expect(primeroNoUrgente === -1 || d.avisos.findIndex((a: any) => a.caso === urgente) < primeroNoUrgente).toBe(true);
  });
});
