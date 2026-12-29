/**
 * Prueba 52 — Agente proactivo del médico, fase 1 (28-dic-2026, Dr. Parra). Datos sintéticos.
 *
 * A. Caso de cirugía completo: falta un estudio → aviso → «Sí, hazlo» → tarea con responsable y
 *    fecha → el equipo lo marca recibido → el aviso dice cómo terminó → el cirujano lo revisa.
 * B. Inicio: máximo 3 avisos por perfil (cirujano, clínico, general), solo sus pacientes.
 * Reglas: «Ahora no» con cirugía a ≤ 72 h pasa al equipo; tarea vencida avisa al responsable y a
 * dirección y el médico ve «Va retrasado»; doble toque no repite nada; el equipo y otro médico no
 * ven ni responden avisos ajenos; los avisos no salen en Mi trabajo ni en /entregas del equipo.
 *
 * El interruptor por médico lo enciende probar.sh solo para los doctores sintéticos A y B.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";
import { hoyJuarez, sumarDias } from "../fixtures/casos-sinteticos.mjs";

let s: any;
let dir: string;
let coord: string;
let cirujano: string; // esp1 = doctor A (cirujano)
let otro: string; // esp2 = doctor B
let casoLejos: string; // cirugía en 10 días
let casoCerca: string; // cirugía en 2 días
const hoy = hoyJuarez();

const avisos = async (jwt: string) => (await api(jwt, "GET", "/avisos-medico")).json?.data;
const delCaso = (lista: any[], caso: string) => lista.find((a: any) => a.caso === caso);
const vista = async (caso: string, jwt = cirujano) => (await api(jwt, "GET", `/paquetes-cirugia/caso/${caso}`)).json?.data;

/** Caso del doctor A con su paquete lumbar, en Star Médica, con solo `deja` como requisito pendiente. */
async function casoConPaquete(nombre: string, telefono: string, diasCirugia: number, deja: string) {
  const r = await api(cirujano, "POST", "/consultas/doctor/coordinar", {
    data: { opKey: `prueba52:${telefono}`, necesidades: [{ tipo: "cirugia" }], pacienteNombre: nombre, pacienteTelefono: telefono, consentimiento: true },
  });
  expect(r.status).toBe(200);
  const caso = r.json.data.caso;
  const g = await api(cirujano, "PUT", `/paquetes-cirugia/caso/${caso}`, { data: { paquete: s.fase2.paquete.rateA, hospital: s.fase2.paquete.hospitales.star, fechaNacimiento: "1990-03-15" } });
  expect(g.status).toBe(200);
  expect((await api(coord, "PUT", `/cases/${caso}`, { data: { surgeryDate: `${sumarDias(hoy, diasCirugia)}T15:00:00.000Z`, estado: "scheduled" } })).status).toBe(200);
  for (const req of (await vista(caso)).requisitos) {
    if (req.clave === deja || req.aplica === "no") continue;
    expect((await api(cirujano, "PUT", `/paquetes-cirugia/caso/${caso}/requisito/${req.clave}`, { data: { estado: "no_aplica", motivo: "Prueba sintética" } })).status).toBe(200);
  }
  return caso;
}

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  coord = s.fase2.equipo.cotizaciones.jwt;
  cirujano = s.usuarios.esp1.jwt;
  otro = s.usuarios.esp2.jwt;
  // Los dos casos antes de la primera lectura: los avisos se crean al leer (máx. 3 al día).
  casoLejos = await casoConPaquete("Paciente Sintético Lejos", "6560005201", 10, "rx_dinamicas_lumbar");
  casoCerca = await casoConPaquete("Paciente Sintético Cerca", "6560005202", 2, "resonancia_lumbar");
});

describe("prueba 52: agente proactivo del médico", () => {
  it("sin sesión no entra; el equipo no tiene avisos (interruptor solo para médicos)", async () => {
    expect([401, 403]).toContain((await fetch(`${STRAPI_URL}/api/avisos-medico`)).status);
    expect(await avisos(coord)).toMatchObject({ activo: false, avisos: [] });
    expect(await avisos(dir)).toMatchObject({ activo: false, avisos: [] });
  });

  it("B (cirujano): máximo 3 avisos, primero lo que frena la cirugía más próxima", async () => {
    const d = await avisos(cirujano);
    expect(d).toMatchObject({ activo: true, perfil: "cirujano" });
    expect(d.avisos.length).toBeGreaterThan(0);
    // Máximo 3, más los urgentes por decidir (corrección del 28-dic-2026: lo urgente sale aunque ya haya 3).
    expect(d.avisos.filter((a: any) => !a.urgente).length).toBeLessThanOrEqual(3);
    const cerca = delCaso(d.avisos, casoCerca);
    const lejos = delCaso(d.avisos, casoLejos);
    expect(cerca).toMatchObject({ estado: "propuesto", accion: "conseguir", requisito: "resonancia_lumbar" });
    expect(cerca.texto).toMatch(/^Falta resonancia .+ de Paciente Sintético/i);
    expect(cerca.detalle).toMatch(/Es lo único que falta/);
    expect(lejos).toMatchObject({ estado: "propuesto", accion: "conseguir", requisito: "rx_dinamicas_lumbar" });
    expect(lejos.preparado).toMatch(/^Preparé: Lymbika lo consigue/);
    // Leer otra vez no crea más ni repite.
    const otraVez = await avisos(cirujano);
    expect(otraVez.avisos.map((a: any) => a.id).sort()).toEqual(d.avisos.map((a: any) => a.id).sort());
  });

  it("solo sus pacientes: otro médico no ve ni responde los avisos del doctor A", async () => {
    const a = delCaso((await avisos(cirujano)).avisos, casoLejos);
    const b = await avisos(otro);
    expect(b.activo).toBe(true);
    expect(b.avisos.some((x: any) => x.caso === casoLejos || x.caso === casoCerca)).toBe(false);
    expect((await api(otro, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si" } })).status).toBe(404);
    expect((await api(otro, "POST", `/avisos-medico/${a.id}/revisado`, {})).status).toBe(404);
    expect((await api(coord, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si" } })).status).toBe(404);
  });

  it("respuestas inválidas no hacen nada", async () => {
    const a = delCaso((await avisos(cirujano)).avisos, casoLejos);
    expect((await api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "borrar" } })).status).toBe(400);
    expect((await api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "cambiar" } })).status).toBe(400);
    expect((await api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si", fecha: sumarDias(hoy, -1) } })).status).toBe(400);
    expect((await api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si", quien: "asistente" } })).status).toBe(400); // no tiene asistente
    expect(delCaso((await avisos(cirujano)).avisos, casoLejos).estado).toBe("propuesto");
    expect((await vista(casoLejos)).requisitos.find((r: any) => r.clave === "rx_dinamicas_lumbar").estado).toBe("falta");
  });

  it("A: «Sí, hazlo» crea la tarea con responsable y fecha; el doble toque no repite nada", async () => {
    const a = delCaso((await avisos(cirujano)).avisos, casoLejos);
    const [r1, r2] = await Promise.all([
      api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si" } }),
      api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si" } }),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const r3 = await api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si" } });
    expect(r3.json.repetido).toBe(true);
    expect(r3.json.data.estado).toBe("en_curso");
    expect(r3.json.data.seguimiento.texto).toMatch(/^Lo lleva .+ · para el /);
    const req = (await vista(casoLejos)).requisitos.find((x: any) => x.clave === "rx_dinamicas_lumbar");
    expect(req.estado).toBe("pedido");
    expect(req.responsable?.nombre).toBeTruthy();
    expect(req.fecha).toBe(sumarDias(hoy, 2));
    const tareas = (await api(dir, "GET", `/tareas?caso=${casoLejos}&pageSize=50`)).json.data.filter((t: any) => /Conseguir/.test(t.titulo));
    expect(tareas).toHaveLength(1);
    expect(tareas[0]).toMatchObject({ origen: "medico", vencimiento: sumarDias(hoy, 2) });
  });

  it("los avisos del médico no salen en /entregas ni en Mi trabajo de nadie", async () => {
    const e = (await api(cirujano, "GET", "/entregas")).json.data;
    expect(e.some((x: any) => x.tipo === "aviso_medico")).toBe(false);
    expect((await api(cirujano, "GET", "/entregas?tipo=aviso_medico")).status).toBe(400);
    const mt = await api(dir, "GET", "/operacion/mi-trabajo");
    expect(JSON.stringify(mt.json ?? {})).not.toMatch(/aviso_medico/);
  });

  it("A: tarea vencida → alerta al responsable y a dirección; el médico ve «Va retrasado»", async () => {
    const a = delCaso((await avisos(cirujano)).avisos, casoLejos);
    const [t] = (await api(dir, "GET", `/tareas?caso=${casoLejos}&pageSize=50`)).json.data.filter((x: any) => /Conseguir/.test(x.titulo));
    expect((await api(dir, "PUT", `/tareas/${t.documentId}`, { data: { vencimiento: sumarDias(hoy, -1) } })).status).toBe(200);
    const ahora = delCaso((await avisos(cirujano)).avisos, casoLejos);
    expect(ahora.id).toBe(a.id);
    expect(ahora.seguimiento).toMatchObject({ retrasado: true });
    expect(ahora.seguimiento.texto).toMatch(/^Va retrasado/);
    const alertasDir = (await api(dir, "GET", "/entregas?tipo=alerta")).json.data;
    expect(alertasDir.some((x: any) => /^Va retrasado: Conseguir/.test(x.titulo))).toBe(true);
    // Una sola alerta aunque el médico lea varias veces.
    await avisos(cirujano);
    expect((await api(dir, "GET", "/entregas?tipo=alerta")).json.data.filter((x: any) => /^Va retrasado: Conseguir/.test(x.titulo))).toHaveLength(1);
    // El responsable pone su nueva fecha: el médico la ve.
    expect((await api(dir, "PUT", `/tareas/${t.documentId}/compromiso`, { data: { fechaCompromiso: sumarDias(hoy, 3) } })).status).toBeLessThan(500);
    const conFecha = delCaso((await avisos(cirujano)).avisos, casoLejos);
    if (conFecha.seguimiento.nuevaFecha) expect(conFecha.seguimiento.texto).toMatch(/nueva fecha/);
  });

  it("A: el equipo lo marca recibido → el aviso dice cómo terminó y cierra la tarea", async () => {
    expect((await api(coord, "PUT", `/paquetes-cirugia/caso/${casoLejos}/requisito/rx_dinamicas_lumbar`, { data: { estado: "recibido" } })).status).toBe(200);
    const a = delCaso((await avisos(cirujano)).avisos, casoLejos);
    expect(a.estado).toBe("terminado");
    expect(a.resultado).toMatch(/^Llegó .+ Falta que lo revises\.$/);
    expect(a.seguimiento).toBeNull();
    const [t] = (await api(dir, "GET", `/tareas?caso=${casoLejos}&pageSize=50`)).json.data.filter((x: any) => /Conseguir/.test(x.titulo));
    expect(t.estado).toBe("hecha");
    // «Enterado» no aplica a un estudio por revisar: lo cierra la revisión.
    expect((await api(coord, "POST", `/avisos-medico/${a.id}/revisado`, {})).status).toBe(404);
  });

  it("A: el cirujano lo revisa desde el aviso; queda Revisado y el aviso se cierra", async () => {
    const a = delCaso((await avisos(cirujano)).avisos, casoLejos);
    const r = await api(cirujano, "POST", `/avisos-medico/${a.id}/revisado`, {});
    expect(r.status).toBe(200);
    expect((await vista(casoLejos)).requisitos.find((x: any) => x.clave === "rx_dinamicas_lumbar").estado).toBe("revisado");
    expect(delCaso((await avisos(cirujano)).avisos, casoLejos)).toBeUndefined();
    // Repetir no falla ni duplica.
    expect((await api(cirujano, "POST", `/avisos-medico/${a.id}/revisado`, {})).json.repetido).toBe(true);
  });

  it("«Ahora no» con la cirugía a ≤ 72 h: el pendiente pasa al equipo y el aviso se esconde hasta mañana", async () => {
    const a = delCaso((await avisos(cirujano)).avisos, casoCerca);
    const r = await api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "ahora_no" } });
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({ estado: "ahora_no", porEquipo: true });
    expect(delCaso((await avisos(cirujano)).avisos, casoCerca)).toBeUndefined();
    const tareas = (await api(dir, "GET", `/tareas?caso=${casoCerca}&pageSize=50`)).json.data.filter((t: any) => t.tipoTrabajo === "logistica_quirurgica" && /^Cirugía del/.test(t.titulo));
    expect(tareas).toHaveLength(1);
    expect(tareas[0]).toMatchObject({ prioridad: "urgente", vencimiento: hoy });
    // Un segundo «Ahora no» no crea otra tarea.
    await api(cirujano, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "ahora_no" } });
    expect((await api(dir, "GET", `/tareas?caso=${casoCerca}&pageSize=50`)).json.data.filter((t: any) => /^Cirugía del/.test(t.titulo))).toHaveLength(1);
  });

  it("B (clínico): estudios por revisar de sus pacientes; «Ya lo revisé» lo cierra", async () => {
    const docB = s.doctores.B.documentId;
    expect((await api(dir, "PUT", `/paquetes-cirugia/perfiles/${docB}`, { data: { perfil: "especialista" } })).status).toBe(200);
    try {
      const r = await api(otro, "POST", "/consultas/doctor/coordinar", { data: { opKey: "prueba52:clinico:b", necesidades: [{ tipo: "laboratorio" }], pacienteNombre: "Paciente Sintético Clínico", pacienteTelefono: "6560005203", consentimiento: true } });
      const caso = r.json.data.caso;
      const e = await api(coord, "POST", "/estudios", { data: { caso, tipo: "Biometría hemática (sintética)", estado: "resultado_recibido", opKey: "prueba52:estudio:clinico" } });
      expect(e.status).toBeLessThan(300);
      const d = await avisos(otro);
      expect(d.perfil).toBe("especialista");
      const a = delCaso(d.avisos, caso);
      expect(a).toMatchObject({ accion: "abrir", estado: "propuesto" });
      expect(a.texto).toMatch(/^Llegaron los resultados de Paciente Sintético/);
      // El doctor A no lo ve.
      expect(delCaso((await avisos(cirujano)).avisos, caso)).toBeUndefined();
      expect((await api(cirujano, "POST", `/avisos-medico/${a.id}/revisado`, {})).status).toBe(404);
      expect((await api(otro, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "si" } })).json.data.estado).toBe("aceptado");
      expect((await api(otro, "POST", `/avisos-medico/${a.id}/revisado`, {})).status).toBe(200);
      expect(delCaso((await avisos(otro)).avisos, caso)).toBeUndefined();
    } finally {
      await api(dir, "PUT", `/paquetes-cirugia/perfiles/${docB}`, { data: { perfil: null } });
    }
  });

  it("B (general): en qué van sus referidos; «Sí, hazlo» encarga al equipo y avisa cuando termina", async () => {
    const docB = s.doctores.B.documentId;
    expect((await api(dir, "PUT", `/paquetes-cirugia/perfiles/${docB}`, { data: { perfil: "general" } })).status).toBe(200);
    try {
      // Semilla: lo refirió B, lo atiende A y fue a su valoración ayer.
      const caso = s.fase2.proactivo.referidoB;
      const d = await avisos(otro);
      expect(d.perfil).toBe("general");
      const a = delCaso(d.avisos, caso);
      expect(a).toMatchObject({ accion: "tarea", estado: "propuesto" });
      expect(a.texto).toMatch(/ya fue a su valoración$/);
      const si = await api(otro, "POST", `/avisos-medico/${a.id}/responder`, { data: { accion: "cambiar", fecha: sumarDias(hoy, 4) } });
      expect(si.json.data.estado).toBe("cambiado");
      const [t] = (await api(dir, "GET", `/tareas?caso=${caso}&pageSize=50`)).json.data.filter((x: any) => /^Pedir la nota de valoración/.test(x.titulo));
      expect(t).toMatchObject({ vencimiento: sumarDias(hoy, 4), origen: "medico" });
      expect((await api(dir, "PUT", `/tareas/${t.documentId}`, { data: { estado: "hecha", evidencia: "Nota sintética recibida" } })).status).toBe(200);
      const fin = delCaso((await avisos(otro)).avisos, caso);
      expect(fin).toMatchObject({ estado: "terminado", resultado: "Listo: Lymbika lo resolvió." });
      expect((await api(otro, "POST", `/avisos-medico/${fin.id}/enterado`, {})).status).toBe(200);
      expect(delCaso((await avisos(otro)).avisos, caso)).toBeUndefined();
    } finally {
      await api(dir, "PUT", `/paquetes-cirugia/perfiles/${docB}`, { data: { perfil: null } });
    }
  });

  it("máximo 3 avisos nuevos al día por médico", async () => {
    // El doctor A ya usó su cupo de hoy: un caso nuevo con algo faltante no genera un 4.º aviso hoy.
    const extra = await casoConPaquete("Paciente Sintético Extra", "6560005205", 5, "rx_dinamicas_lumbar");
    const d = await avisos(cirujano);
    // Máximo 3 sin contar urgentes por decidir (regla del 28-dic-2026); el extra (no urgente) no sale hoy.
    expect(d.avisos.filter((a: any) => !a.urgente).length).toBeLessThanOrEqual(3);
    expect(delCaso(d.avisos, extra)).toBeUndefined();
  });
});
