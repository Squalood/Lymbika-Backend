/**
 * Prueba 19 — Panel "Hoy" como centro de trabajo, ritmo de la jornada,
 * captura diaria, avisos, correo de las rutinas, cierre para dirección y
 * configuración para dirección. Strapi local con datos sintéticos (fase 2).
 *
 * La persona de prueba se da de alta por la configuración con jornada de todo
 * el día (00:00–23:59) para que el resultado no dependa de la hora de la
 * corrida. Lo que depende de la hora (90 min, 3 h, fin de jornada) lo cubre
 * tests/unit/jornada.test.ts con horas fijas.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, exigirStrapi, semilla } from "../ayuda.ts";

let s: any;
let dir: string; // nivel direccion
let mario: string; // operativo, seguimiento
let ramona: { jwt: string; documentId: string };
const marca = Date.now();

async function entrar(identifier: string, password: string) {
  const r = await fetch(`${STRAPI_URL}/api/auth/local`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier, password }) });
  return ((await r.json()) as any).jwt as string;
}

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  mario = s.fase2.equipo.seguimiento.jwt;
});

// Limpieza: Ramona sale del equipo al terminar, para que el reparto por carga de las
// demás pruebas (agenda → Vera) no dependa del orden en que corren los archivos.
afterAll(async () => {
  if (ramona?.documentId) await api(dir, "PUT", `/operacion/configuracion/equipo/${ramona.documentId}`, { data: { activo: false } });
});

describe("prueba 19: configuración, panel Hoy, ritmo y avisos", () => {
  it("configuración: solo dirección; lee equipo, agendas, médicos, triage y rutinas", async () => {
    expect((await api(mario, "GET", "/operacion/configuracion")).status).toBe(403);
    const r = await api(dir, "GET", "/operacion/configuracion");
    expect(r.status).toBe(200);
    const c = r.json.data;
    expect(c.equipo.find((p: any) => p.email === "seguimiento@prueba.invalid")).toMatchObject({ nombre: "Mario", areas: ["seguimiento"], activo: true, whatsapp: "6560000102" });
    expect(c.agendas.map((a: any) => a.tipo).sort()).toEqual(["doctoralia", "google", "whatsapp"]);
    expect(c.doctores.length).toBeGreaterThanOrEqual(3);
    expect(c.triage).toMatchObject({ configurado: true, responsable: s.fase2.equipo.agenda.documentId, respaldo: s.fase2.equipo.seguimiento.documentId });
    expect(c.rutinas.lista).toContain("cierre");
    expect(c.roles.length).toBeGreaterThanOrEqual(1);
  });

  it("alta de una persona nueva: contraseña temporal una vez, entra y su panel nunca está vacío (4 capturas con botón)", async () => {
    const roles = (await api(dir, "GET", "/operacion/configuracion")).json.data.roles;
    const alta = await api(dir, "POST", "/operacion/configuracion/equipo", {
      data: {
        email: `ramona.${marca}@prueba.invalid`,
        nombre: "Ramona",
        apellido: "Ritmo",
        rol: roles[0].id,
        whatsapp: "656 000 0999",
        horasJornada: 8,
        bloqueInicio: "00:00",
        bloqueFin: "23:59",
        areas: ["agenda"],
        nivel: "operativo",
        veConfidencial: false,
        // Campos que no se aceptan desde aquí se ignoran:
        membershipActive: true,
        password: "no-se-usa",
      },
    });
    expect(alta.status).toBe(200);
    expect(alta.json.data).toMatchObject({ creado: true, persona: { nombreCompleto: "Ramona Ritmo", areas: ["agenda"], whatsapp: "6560000999", activo: true } });
    expect(alta.json.data.contrasenaTemporal).toMatch(/^[A-Za-z0-9_-]{12}$/);
    const jwt = await entrar(`ramona.${marca}@prueba.invalid`, alta.json.data.contrasenaTemporal);
    expect(jwt).toBeTruthy();
    ramona = { jwt, documentId: alta.json.data.persona.documentId };

    const hoy = (await api(jwt, "GET", "/operacion/hoy")).json.data;
    expect(hoy.persona).toMatchObject({ nombre: "Ramona Ritmo", enJornada: true });
    const capturas = hoy.hoy.filter((t: any) => t.captura);
    // WhatsApp hoy y ayer, importar chats y bitácora («Definir siguiente paso» ya no es captura: lo delega coordinación médica).
    expect(capturas.length).toBe(4);
    expect(capturas.map((t: any) => t.accion)).toContain("atender_whatsapp");
    expect(hoy.avance).toMatchObject({ completadas: 0, meta: 5, faltan: 5, porcentaje: 0 });
    expect(hoy.captura.length).toBeGreaterThan(0);
    // Otra vez: no se duplican.
    expect((await api(jwt, "GET", "/operacion/hoy")).json.data.hoy.filter((t: any) => t.captura).length).toBe(4);

    // La bitácora de configuración dice quién la dio de alta, sin contraseña.
    const bit = (await api(dir, "GET", "/operacion/configuracion")).json.data.bitacora;
    const linea = bit.find((b: any) => b.texto.includes(`ramona.${marca}@prueba.invalid`));
    expect(linea).toMatchObject({ autor: "Dr. Darío Sintético" });
    expect(JSON.stringify(bit)).not.toContain(alta.json.data.contrasenaTemporal);
  });

  it("validaciones: WhatsApp de 10 dígitos, bloque válido, nadie se desactiva a sí mismo", async () => {
    const yo = (await api(dir, "GET", "/operacion/configuracion")).json.data.equipo.find((p: any) => p.email === "direccion@prueba.invalid");
    expect((await api(dir, "PUT", `/operacion/configuracion/equipo/${ramona.documentId}`, { data: { whatsapp: "123" } })).status).toBe(400);
    expect((await api(dir, "PUT", `/operacion/configuracion/equipo/${ramona.documentId}`, { data: { bloqueInicio: "17:00", bloqueFin: "09:00" } })).status).toBe(400);
    expect((await api(dir, "PUT", `/operacion/configuracion/equipo/${yo.documentId}`, { data: { activo: false } })).status).toBe(400);
    const ok = await api(dir, "PUT", `/operacion/configuracion/equipo/${ramona.documentId}`, { data: { whatsapp: "6560000998" } });
    expect(ok.json.data.persona.whatsapp).toBe("6560000998");
    // La bitácora anota solo lo que cambió (no el updatedAt que Strapi agrega al guardar).
    const bit = (await api(dir, "GET", "/operacion/configuracion")).json.data.bitacora;
    expect(bit[0].texto).toMatch(/: whatsapp$/);
  });

  it("al completar una tarea se asigna la siguiente sin responsable de su área, por prioridad", async () => {
    const libre = await api(mario, "POST", "/tareas", {
      data: { titulo: `Confirmar cita de LYM-TEST-F08 (libre ${marca})`, tipoTrabajo: "agenda", caso: s.casos.F08, prioridad: "urgente", vencimiento: s.fase2.hoy, opKey: `prueba19:libre:${marca}` },
    });
    expect(libre.status).toBeLessThan(300);
    expect(libre.json.data.responsable).toBeNull();
    const hoy = (await api(ramona.jwt, "GET", "/operacion/hoy")).json.data;
    const una = hoy.hoy.find((t: any) => t.captura);
    const r = await api(ramona.jwt, "PUT", `/tareas/${una.documentId}`, { data: { estado: "hecha", evidencia: "Registré 3 pacientes (prueba)" } });
    expect(r.status).toBe(200);
    expect(r.json.meta?.siguiente?.titulo).toContain(`(libre ${marca})`);
    const despues = (await api(ramona.jwt, "GET", "/operacion/hoy")).json.data;
    expect(despues.avance).toMatchObject({ completadas: 1 });
    expect(despues.escalados.concat(despues.hoy, despues.vencidas).some((t: any) => t.titulo.includes(`(libre ${marca})`))).toBe(true);
  });

  it("avisos: lo nuevo desde una marca, con lo urgente marcado; con el nombre completo del paciente (la notificación del sistema no lo lleva)", async () => {
    const desde = new Date(Date.now() - 1000).toISOString();
    const urgente = await api(mario, "POST", "/tareas", {
      data: { titulo: `Revisar LYM-TEST-F08 urgente (${marca})`, tipoTrabajo: "agenda", caso: s.casos.F08, prioridad: "urgente", responsable: ramona.documentId, vencimiento: s.fase2.hoy, opKey: `prueba19:urgente:${marca}` },
    });
    expect(urgente.status).toBeLessThan(300);
    const r = await api(ramona.jwt, "GET", `/operacion/avisos?desde=${encodeURIComponent(desde)}`);
    expect(r.status).toBe(200);
    const d = r.json.data;
    expect(d.enJornada).toBe(true);
    expect(d.pendientes).toBeGreaterThanOrEqual(5);
    const nuevo = d.nuevos.find((n: any) => n.titulo.includes(`urgente (${marca})`));
    expect(nuevo).toMatchObject({ urgente: true, folio: "LYM-TEST-F08" });
    // Nombre completo, sin abreviar (identificación correcta del paciente).
    expect(nuevo.paciente).toBe("PacienteF08 Prueba Sintética");
    const panel = (await api(ramona.jwt, "GET", "/operacion/hoy")).json.data;
    const enPanel = [...panel.vencidas, ...panel.hoy, ...(panel.escalados ?? []), ...panel.porAceptar].find((t: any) => t.titulo.includes(`urgente (${marca})`));
    expect(enPanel?.caso?.paciente).toBe(nuevo.paciente);
  });

  it("correo de las rutinas: apagado desde la configuración, la rutina se genera y queda en el panel sin correo", async () => {
    try {
      expect((await api(dir, "PUT", "/operacion/configuracion/rutinas", { data: { correoRutinas: false } })).status).toBe(200);
      const r = await api(dir, "POST", "/operacion/rutinas/brief", { forzar: true, repetir: true, destinatario: ramona.documentId });
      expect(r.status).toBe(200);
      expect(r.json.data.resultados[0]).toMatchObject({ entregada: true, correo: "apagado" });
      const hoy = (await api(ramona.jwt, "GET", "/operacion/hoy")).json.data;
      expect(hoy.ultimoBrief).toBeTruthy();
    } finally {
      await api(dir, "PUT", "/operacion/configuracion/rutinas", { data: { correoRutinas: true } });
    }
    const c = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    expect(c.rutinas.correoRutinas).toBe(true);
    expect(c.rutinas.ultimaRevision.brief).toBeTruthy();
    expect(c.bitacora.some((b: any) => /correo de las rutinas apagado/.test(b.texto))).toBe(true);
  });

  it("dirección general: resumen del día (ya no el cierre), con cumplimiento, contactos y casos sin movimiento en su panel", async () => {
    const cierre = await api(dir, "POST", "/operacion/rutinas/cierre", { forzar: true, repetir: true, destinatario: s.fase2.equipo.direccion.documentId });
    expect(cierre.status).toBe(200);
    expect(cierre.json.data.resultados).toEqual([]); // el cierre queda para dirección médica
    const r = await api(dir, "POST", "/operacion/rutinas/resumen_dia", { forzar: true, repetir: true, destinatario: s.fase2.equipo.direccion.documentId });
    expect(r.status).toBe(200);
    expect(r.json.data.resultados[0]).toMatchObject({ entregada: true });
    const hoy = (await api(dir, "GET", "/operacion/hoy")).json.data;
    expect(hoy.cierre.titulo).toMatch(/^Resumen del día · \d{4}-\d{2}-\d{2}$/);
    expect(JSON.stringify(hoy.cierre.contenido)).toMatch(/Casos nuevos: \d+/);
    expect(hoy.direccion.cumplimiento.some((c: any) => c.persona === "Ramona Ritmo")).toBe(true);
    expect(hoy.direccion.contactos).toHaveProperty("porCanal");
    expect(hoy.direccion.sinMovimiento.total).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(hoy.direccion)).not.toMatch(/Paciente[A-Z]\d+ Prueba/);
  });

  it("agendas y triage desde la configuración, con validación", async () => {
    const c = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    const google = c.agendas.find((a: any) => a.tipo === "google");
    expect((await api(dir, "POST", "/operacion/configuracion/agendas", { data: { doctor: google.doctor.documentId, tipo: "whatsapp", whatsapp: "6560001111" } })).status).toBe(400); // ya tiene
    expect((await api(dir, "PUT", `/operacion/configuracion/agendas/${google.documentId}`, { data: { horario: { lun: [["14:00", "09:00"]] } } })).status).toBe(400);
    const doctoralia = c.agendas.find((a: any) => a.tipo === "doctoralia");
    expect((await api(dir, "PUT", `/operacion/configuracion/agendas/${doctoralia.documentId}`, { data: { enlaceDoctoralia: "https://otro-sitio.com/x" } })).status).toBe(400);
    expect((await api(dir, "PUT", `/operacion/configuracion/agendas/${google.documentId}`, { data: { duracionMin: 30 } })).status).toBe(200);
    // Triage: el respaldo no puede ser la misma persona; con los mismos valores, queda igual.
    expect((await api(dir, "PUT", "/operacion/configuracion/triage", { data: { responsable: c.triage.responsable, respaldo: c.triage.responsable } })).status).toBe(400);
    const t = await api(dir, "PUT", "/operacion/configuracion/triage", { data: { responsable: c.triage.responsable, respaldo: c.triage.respaldo } });
    expect(t.json.data).toEqual({ responsable: c.triage.responsable, respaldo: c.triage.respaldo });
  });
});

describe("citas de especialidad: dueño fijo desde Configuración", () => {
  it("toda tarea cita_especialidad sin responsable le llega a quien coordina las citas, aunque no sea de agenda", async () => {
    const c = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    const mario = c.equipo.find((p: any) => p.email === "seguimiento@prueba.invalid");
    expect(c.citas).toBeTruthy();
    expect((await api(s.fase2.equipo.seguimiento.jwt, "PUT", "/operacion/configuracion/citas", { data: { responsable: mario.documentId } })).status).toBe(403);
    const g = await api(dir, "PUT", "/operacion/configuracion/citas", { data: { responsable: mario.documentId } });
    expect(g.json.data).toEqual({ responsable: mario.documentId, respaldo: null });
    expect((await api(dir, "GET", "/operacion/configuracion")).json.data.citas.responsable).toBe(mario.documentId);
    // Mario es de seguimiento, no de agenda: aun así la cita es suya.
    const t = await api(dir, "POST", "/tareas", { data: { titulo: "Confirmar consulta con el ortopedista", tipoTrabajo: "cita_especialidad", opKey: `cita-esp-${marca}` } });
    expect([200, 201]).toContain(t.status);
    expect(t.json.data.responsable?.documentId).toBe(mario.documentId);
    expect(t.json.data.tipoTrabajo).toBe("cita_especialidad");
  });
});

describe("perfiles: dirección no recibe contacto con pacientes", () => {
  it("aunque la Dra. tenga agenda y seguimiento en su perfil, el reparto no le sugiere citas ni seguimiento y su panel no lo cuenta como su área", async () => {
    const c = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    const delia = c.equipo.find((p: any) => p.nombre?.startsWith("Dra. Delia") || p.email === "direccionmedica@prueba.invalid");
    expect(delia).toBeTruthy();
    const antes = delia.areas;
    expect((await api(dir, "PUT", `/operacion/configuracion/equipo/${delia.documentId}`, { data: { areas: [...new Set([...antes, "agenda", "seguimiento"])] } })).status).toBe(200);
    try {
      const op = `perfiles-${Date.now()}`;
      const t1 = await api(dir, "POST", "/tareas", { data: { titulo: `Confirmar cita de LYM-TEST-F05 (${op})`, tipoTrabajo: "agenda", caso: s.casos.F05, opKey: `${op}-a` } });
      const t2 = await api(dir, "POST", "/tareas", { data: { titulo: `Seguimiento de LYM-TEST-F05 (${op})`, tipoTrabajo: "seguimiento", caso: s.casos.F05, opKey: `${op}-b` } });
      const r = await api(dir, "POST", "/tareas/reparto", { data: { tareas: [t1.json.data.documentId, t2.json.data.documentId] } });
      expect(r.status).toBe(200);
      for (const sug of r.json.data) expect(sug.persona?.documentId).not.toBe(delia.documentId);
      // Lo capturado en Configuración no se borra.
      const despues = (await api(dir, "GET", "/operacion/configuracion")).json.data.equipo.find((p: any) => p.documentId === delia.documentId);
      expect(despues.areas).toEqual(expect.arrayContaining(["agenda", "seguimiento"]));
    } finally {
      await api(dir, "PUT", `/operacion/configuracion/equipo/${delia.documentId}`, { data: { areas: antes } });
    }
  });
});
