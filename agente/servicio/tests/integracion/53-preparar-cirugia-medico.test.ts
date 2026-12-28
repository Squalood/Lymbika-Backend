/**
 * Prueba 53 — C. Entrada única para preparar la cirugía (28-dic-2026, Dr. Parra). Datos sintéticos.
 * El cirujano escribe o dicta; se acomoda lado, nivel y alergias «por confirmar»; confirma con un
 * toque; si un valor cambia se pide otra vez; vacío no se confirma; «Igual que la última vez» copia
 * solo lo no crítico (nunca medicamentos ni dosis); «Que lo llene Lymbika» crea una tarea y, al
 * terminar, el médico la revisa desde su Inicio. Solo el cirujano del caso y con su interruptor.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla } from "../ayuda.ts";
import { hoyJuarez, sumarDias } from "../fixtures/casos-sinteticos.mjs";

let s: any;
let dir: string;
let coord: string;
let cirujano: string;
let otro: string;
let previo: string;
let caso: string;
const hoy = hoyJuarez();
const ruta = (c: string) => `/avisos-medico/clinico/${c}`;
const campo = (d: any, clave: string) => d.campos.find((c: any) => c.clave === clave);

async function casoConPaquete(nombre: string, telefono: string, dias: number) {
  const r = await api(cirujano, "POST", "/consultas/doctor/coordinar", { data: { opKey: `prueba53:${telefono}`, necesidades: [{ tipo: "cirugia" }], pacienteNombre: nombre, pacienteTelefono: telefono, consentimiento: true } });
  expect(r.status).toBe(200);
  const c = r.json.data.caso;
  expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${c}`, { data: { paquete: s.fase2.paquete.rateA, hospital: s.fase2.paquete.hospitales.star, fechaNacimiento: "1988-06-01" } })).status).toBe(200);
  expect((await api(coord, "PUT", `/cases/${c}`, { data: { surgeryDate: `${sumarDias(hoy, dias)}T15:00:00.000Z`, estado: "scheduled" } })).status).toBe(200);
  return c;
}

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  coord = s.fase2.equipo.cotizaciones.jwt;
  cirujano = s.usuarios.esp1.jwt;
  otro = s.usuarios.esp2.jwt;
  // Su cirugía anterior con el mismo paquete: indicaciones y un estudio que no aplicó.
  previo = await casoConPaquete("Paciente Sintético Anterior", "6560005301", 20);
  const ind = { dieta: "Ayuno 8 h; después dieta blanda", soluciones: ["Hartmann 1000 ml cada 8 h"], cuidados: ["Deambulación temprana"], medicamentos: [{ nombre: "Ketorolaco", dosis: "30 mg", via: "IV", frecuencia: "cada 8 horas", duracion: "2 días" }] };
  expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${previo}/documento/indicaciones_medicas`, { data: { datos: ind } })).status).toBe(200);
  const req = (await api(cirujano, "GET", `/paquetes-cirugia/caso/${previo}`)).json.data.requisitos.find((r: any) => r.aplica !== "no");
  expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${previo}/requisito/${req.clave}`, { data: { estado: "no_aplica", motivo: "Prueba sintética" } })).status).toBe(200);
  caso = await casoConPaquete("Paciente Sintético Preparar", "6560005302", 12);
});

describe("prueba 53: preparar la cirugía con una sola entrada", () => {
  it("solo el cirujano del caso: el equipo y otro médico no entran", async () => {
    expect((await api(coord, "GET", ruta(caso))).status).toBe(404);
    expect((await api(dir, "POST", ruta(caso), { data: { texto: "L4-L5 izquierda" } })).status).toBe(404);
    expect((await api(otro, "GET", ruta(caso))).status).toBe(404);
    expect((await api(otro, "POST", ruta(caso), { data: { lado: "derecho" } })).status).toBe(404);
  });

  it("sin datos todo es Falta; pregunta una cosa a la vez, máximo 3", async () => {
    const d = (await api(cirujano, "GET", ruta(caso))).json.data;
    expect(d.campos.every((c: any) => c.estado === "falta")).toBe(true);
    expect(d.preguntas.map((p: any) => p.clave)).toEqual(["lado", "nivel", "alergias"]);
    expect(d.igual).toMatchObject({ desde: "Paciente Sintético Anterior" });
  });

  it("acomoda lo dictado «por confirmar»; confirma con un toque; vacío no se confirma", async () => {
    const r = await api(cirujano, "POST", ruta(caso), { data: { texto: "hernia L4-L5 izquierda, alérgica a la penicilina" } });
    expect(r.status).toBe(200);
    const d = r.json.data;
    expect(campo(d, "lado")).toMatchObject({ valor: "Izquierdo", estado: "por_confirmar" });
    expect(campo(d, "nivel")).toMatchObject({ valor: "L4-L5", estado: "por_confirmar" });
    expect(campo(d, "alergias")).toMatchObject({ valor: "penicilina", estado: "por_confirmar" });
    expect(d.porConfirmar).toEqual(["lado", "nivel", "alergias"]);
    // La alergia vive en la consulta del caso (la fuente de siempre), no en otra copia.
    const v = (await api(cirujano, "GET", `/paquetes-cirugia/caso/${caso}`)).json.data;
    expect(JSON.stringify(v)).toContain("penicilina");
    const c = (await api(cirujano, "POST", ruta(caso), { data: { confirmar: ["lado", "nivel", "alergias", "medicamentos"] } })).json.data;
    expect(campo(c, "lado")).toMatchObject({ estado: "confirmado", confirmadoPor: expect.any(String) });
    expect(campo(c, "alergias").estado).toBe("confirmado");
    expect(campo(c, "medicamentos").estado).toBe("falta");
    expect(c.avisos.join(" ")).toMatch(/no se confirma vacío/);
  });

  it("si cambia el lado o la alergia, se borra su confirmación y se pide otra vez", async () => {
    const d = (await api(cirujano, "POST", ruta(caso), { data: { lado: "derecho", alergias: "penicilina y sulfas" } })).json.data;
    expect(campo(d, "lado")).toMatchObject({ valor: "Derecho", estado: "por_confirmar" });
    expect(campo(d, "alergias")).toMatchObject({ estado: "por_confirmar" });
    expect(campo(d, "nivel").estado).toBe("confirmado");
    // «Ninguna» solo si él la elige; un nivel ilegible no se guarda.
    expect((await api(cirujano, "POST", ruta(caso), { data: { nivel: "lumbar" } })).status).toBe(400);
    expect(campo((await api(cirujano, "POST", ruta(caso), { data: { alergias: "Ninguna", confirmar: ["alergias", "lado"] } })).json.data, "alergias")).toMatchObject({ valor: "Ninguna", estado: "confirmado" });
  });

  it("«Igual que la última vez» copia dieta, soluciones, cuidados y los «No aplica»; nunca medicamentos", async () => {
    const d = (await api(cirujano, "POST", ruta(caso), { data: { igual: true } })).json.data;
    expect(d.copiado).toEqual(expect.arrayContaining(["dieta, soluciones y cuidados"]));
    expect(d.copiado.join(" ")).toMatch(/no aplica/);
    const ind = (await api(cirujano, "GET", `/paquetes-cirugia/caso/${caso}`)).json.data.documentos.find((x: any) => x.clave === "indicaciones_medicas");
    expect(JSON.stringify(ind)).toContain("dieta blanda");
    expect(JSON.stringify(ind)).not.toContain("Ketorolaco");
    expect(campo(d, "medicamentos").estado).toBe("falta");
    // Lo crítico sigue igual tras copiar.
    expect(campo(d, "alergias")).toMatchObject({ valor: "Ninguna", estado: "confirmado" });
  });

  it("«Que lo llene Lymbika»: tarea con revisión; al terminar, su Inicio le pide revisarla", async () => {
    // Sin asistente registrado, «mi asistente» se niega y no crea nada.
    expect((await api(cirujano, "POST", ruta(caso), { data: { quien: "asistente" } })).status).toBe(400);
    const d = (await api(cirujano, "POST", ruta(caso), { data: { quien: "lymbika" } })).json.data;
    expect(d.encargado).toBeTruthy();
    expect(d.encargo).toMatchObject({ estado: expect.any(String), revision: "pendiente" });
    // Doble toque: una sola tarea.
    await api(cirujano, "POST", ruta(caso), { data: { quien: "lymbika" } });
    const tareas = (await api(dir, "GET", `/tareas?caso=${caso}&pageSize=50`)).json.data.filter((t: any) => /^Llenar indicaciones/.test(t.titulo));
    expect(tareas).toHaveLength(1);
    expect((await api(dir, "PUT", `/tareas/${tareas[0].documentId}`, { data: { estado: "hecha", evidencia: "Indicaciones sintéticas llenadas" } })).status).toBe(200);
    const lista = (await api(cirujano, "GET", "/avisos-medico")).json.data.avisos;
    const a = lista.find((x: any) => x.caso === caso && /Indicaciones/.test(x.texto));
    expect(a).toMatchObject({ estado: "terminado", revisar: true });
    expect(a.resultado).toMatch(/Falta que lo revises/);
    expect((await api(cirujano, "POST", `/avisos-medico/${a.id}/revisado`, { data: {} })).status).toBe(200);
    expect((await api(cirujano, "GET", ruta(caso))).json.data.encargo.revision).toBe("aprobada");
  });
});
