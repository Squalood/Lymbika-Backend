/**
 * Ritmo de la jornada y captura diaria (jornada.ts) con horas fijas, sin Strapi:
 * avance, 90 min / 3 h sin avance, siguiente tarea de su área, capturas para
 * llegar a 5 pendientes, falta de captura, cumplimiento, contactos por persona
 * y canal, casos sin movimiento, correo de las rutinas y día del cierre.
 */

import { describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import type { CasoOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";
import {
  avanceDelDia,
  candidataDelArea,
  capturasPorCrear,
  casosSinMovimiento,
  claveCaptura,
  contactosDelDia,
  cumplimientoPorPersona,
  esUrgente,
  faltaDeCaptura,
  listaRosa,
  minutosSinAvance,
  opKeyCaptura,
  planCaptura,
  siguienteTarea,
} from "../../../../src/api/operacion/utils/jornada.ts";
import { correoActivo } from "../../../../src/api/operacion/utils/entregar.ts";
import { diaDelCierre } from "../../../../src/api/operacion/utils/reloj.ts";

const HOY = "2026-12-02"; // miércoles; Juárez UTC−7
const a = (hhmm: string, dia = HOY) => {
  const [y, mo, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, Number(hhmm.slice(0, 2)) + 7, Number(hhmm.slice(3))));
};

const miembro = (id: number, extra: Partial<Miembro> = {}): Miembro => ({
  id,
  documentId: `u${id}`,
  nombre: `Persona ${id}`,
  email: null,
  horasJornada: 8,
  inicio: "09:00",
  fin: "17:00",
  bloque: false,
  areas: ["agenda"],
  nivel: "operativo",
  veConfidencial: false,
  whatsapp: null,
  ...extra,
});

let n = 0;
const tarea = (extra: Partial<TareaOp> = {}): TareaOp => ({
  documentId: `t${++n}`,
  titulo: `Tarea ${n}`,
  estado: "pendiente",
  tipo: "agenda",
  confidencial: false,
  prioridad: "normal",
  vencimiento: HOY,
  minutos: 15,
  responsableId: 1,
  sugeridoId: null,
  aceptacion: "aceptada",
  evidencia: null,
  completadaEn: null,
  bloqueadaDesde: null,
  iniciadaEn: null,
  origen: null,
  opKey: null,
  casoDocumentId: null,
  folio: null,
  createdAt: "2026-12-01T18:00:00.000Z",
  ...extra,
});
const caso = (extra: Partial<CasoOp> = {}): CasoOp => ({
  id: ++n,
  documentId: `c${n}`,
  folio: `LYM-TEST-J${n}`,
  estado: "in_coordination",
  abierto: true,
  priority: "normal",
  emergencyFlag: false,
  nextAction: "Llamar",
  ownerId: 1,
  coordinadorId: null,
  nextActionDue: null,
  nextReviewDate: null,
  blocker: null,
  surgeryDate: null,
  surgeryDateConfirmed: false,
  quotePresented: false,
  surgeryIndicated: null,
  intent: null,
  channel: "whatsapp",
  closeReason: null,
  especialista: null,
  hospital: null,
  especialidad: null,
  createdAt: "2026-11-20T18:00:00.000Z",
  updatedAt: "2026-11-30T18:00:00.000Z",
  ultimaActividad: null,
  ...extra,
});
const snap = (extra: Partial<Snapshot> = {}): Snapshot => ({ casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: [], ...extra });

describe("avance y siguiente tarea", () => {
  const m = miembro(1);
  it("90 min sin avance cuentan desde el inicio de su jornada o su último registro; fuera de jornada, nada", () => {
    expect(minutosSinAvance(m, snap(), HOY, a("10:30"))).toBe(90);
    const s = snap({ tareas: [tarea({ iniciadaEn: a("10:00").toISOString(), estado: "en_curso" })] });
    expect(minutosSinAvance(m, s, HOY, a("10:30"))).toBe(30);
    expect(minutosSinAvance(m, snap(), HOY, a("18:00"))).toBeNull();
    expect(minutosSinAvance(miembro(1, { horasJornada: 0 }), snap(), HOY, a("10:00"))).toBeNull();
  });

  it("siguiente tarea: urgente primero, sin bloqueadas ni por aceptar", () => {
    const s = snap({
      tareas: [
        tarea({ titulo: "normal" }),
        tarea({ titulo: "bloqueada", prioridad: "urgente", estado: "bloqueada" }),
        tarea({ titulo: "por aceptar", prioridad: "urgente", aceptacion: "pendiente_aceptacion" }),
        tarea({ titulo: "alta", prioridad: "alta" }),
      ],
    });
    expect(siguienteTarea(m, s, HOY)?.titulo).toBe("alta");
  });

  it("al completar, la candidata es la sin responsable de su área (sugerida primero) y respeta lo confidencial", () => {
    const s = snap({
      tareas: [
        tarea({ titulo: "de otra área", responsableId: null, tipo: "cotizacion", prioridad: "urgente" }),
        tarea({ titulo: "de su área", responsableId: null, tipo: "agenda" }),
        tarea({ titulo: "sugerida", responsableId: null, tipo: "farmacia", sugeridoId: 1 }),
        tarea({ titulo: "confidencial", responsableId: null, tipo: "agenda", confidencial: true, prioridad: "urgente" }),
      ],
    });
    expect(candidataDelArea(m, s)?.titulo).toBe("sugerida");
    expect(candidataDelArea(miembro(9), snap({ tareas: s.tareas.filter((t) => t.titulo !== "sugerida") }))?.titulo).toBe("de su área");
  });

  it("avance del día: completadas contra la meta (mínimo 5)", () => {
    const s = snap({
      tareas: [
        tarea({ estado: "hecha", completadaEn: a("10:00").toISOString(), evidencia: "Llamada hecha", folio: "LYM-TEST-1" }),
        tarea({ estado: "hecha", completadaEn: a("11:00").toISOString() }),
        tarea(),
      ],
    });
    expect(avanceDelDia(m, s, HOY)).toMatchObject({ completadas: 2, meta: 5, faltan: 3, porcentaje: 40 });
    expect(avanceDelDia(m, s, HOY).evidencia[0]).toEqual({ titulo: expect.any(String), folio: "LYM-TEST-1", evidencia: "Llamada hecha" });
  });
});

describe("nunca sin pendientes: captura", () => {
  it("con menos de 5 pendientes en jornada, completa con la captura de su área; una vez por tipo y día", () => {
    const m = miembro(1, { areas: ["agenda"] });
    const s = snap({ tareas: [tarea(), tarea()], casos: [caso({ nextAction: null })] });
    const crear = capturasPorCrear(m, s, HOY, a("09:30"));
    expect(crear.map((i) => i.clave)).toEqual(["whatsapp_hoy", "whatsapp_ayer", "importar_hoy"]);
    // Las de hoy (abiertas o hechas) no se repiten.
    const yaHecha = tarea({ estado: "hecha", completadaEn: a("09:40").toISOString(), opKey: opKeyCaptura("whatsapp_hoy", m, HOY) });
    expect(capturasPorCrear(m, snap({ ...s, tareas: [...s.tareas, yaHecha] }), HOY, a("10:00")).map((i) => i.clave)).toEqual(["whatsapp_ayer", "importar_hoy", "sin_siguiente"]);
    expect(capturasPorCrear(m, s, HOY, a("20:00"))).toEqual([]); // fuera de jornada
    expect(claveCaptura(opKeyCaptura("bitacora", m, HOY))).toBe("bitacora");
  });

  it("meta por área: cotizaciones registra cotizaciones y estudios; dirección y control no reciben captura", () => {
    expect(planCaptura(miembro(2, { areas: ["cotizaciones"] }), snap()).map((i) => [i.clave, i.accion])).toEqual([
      ["cotizaciones", "registrar_cotizacion"],
      ["estudios", "registrar_estudio"],
      ["bitacora", "bitacora"],
    ]);
    expect(planCaptura(miembro(3, { nivel: "direccion", areas: ["direccion"] }), snap())).toEqual([]);
    expect(planCaptura(miembro(4, { nivel: "control", areas: ["control"] }), snap())).toEqual([]);
  });

  it("falta de captura: terminó su jornada sin ningún registro", () => {
    const m = miembro(1);
    expect(faltaDeCaptura(m, snap(), HOY, a("17:30"))).toBe(true);
    expect(faltaDeCaptura(m, snap(), HOY, a("12:00"))).toBe(false);
    const conNota = snap({ actividades: [{ casoDocumentId: "c1", folio: "F", autorId: 1, tipo: "nota", fecha: a("11:00").toISOString(), cambios: null }] });
    expect(faltaDeCaptura(m, conNota, HOY, a("17:30"))).toBe(false);
  });
});

describe("lista de Rosa y dirección", () => {
  const equipo = [miembro(1, { nombre: "Mario" }), miembro(2, { nombre: "Omar", areas: ["cotizaciones"], inicio: "08:00", fin: "12:00", horasJornada: 4 }), miembro(5, { nombre: "Rosa", areas: ["control"], nivel: "control" })];

  it("3 h sin avance en jornada y falta de captura al terminar; control no se vigila a sí misma", () => {
    const s = snap({ tareas: [tarea({ titulo: "Llamar a LYM-TEST-X", responsableId: 1 })] });
    const r = listaRosa(equipo, s, HOY, a("12:15"));
    expect(r.map((x) => x.persona)).toEqual(["Mario", "Omar"]);
    expect(r[0]).toMatchObject({ persona: "Mario", motivo: "3 h 15 min sin avance", siguiente: "Llamar a LYM-TEST-X" });
    expect(r[1].motivo).toMatch(/falta de captura/);
  });

  it("cumplimiento por persona, contactos por persona y canal, y casos sin movimiento", () => {
    const s = snap({
      tareas: [tarea({ responsableId: 1, estado: "hecha", completadaEn: a("10:00").toISOString(), evidencia: "ok" })],
      casos: [
        caso({ createdAt: a("10:00").toISOString(), channel: "whatsapp", documentId: "nuevo1" }),
        caso({ createdAt: a("11:00").toISOString(), channel: "phone", coordinadorId: 2, documentId: "nuevo2" }),
        caso({ documentId: "viejo" }),
      ],
      actividades: [{ casoDocumentId: "nuevo1", folio: "F1", autorId: 1, tipo: "captura", fecha: a("10:00").toISOString(), cambios: { alta: "asistente" } }],
    });
    const c = cumplimientoPorPersona(equipo, s, HOY, a("18:00"));
    expect(c.find((x) => x.persona === "Mario")).toMatchObject({ completadas: 1, meta: 5, porcentaje: 20, faltaCaptura: false });
    expect(contactosDelDia(equipo, s, HOY)).toEqual({
      total: 2,
      porCanal: { WhatsApp: 1, Llamada: 1 },
      porPersona: [
        { persona: "Mario", total: 1, canales: { WhatsApp: 1 } },
        { persona: "Omar", total: 1, canales: { Llamada: 1 } },
      ],
    });
    expect(casosSinMovimiento(s, HOY).map((x) => x.documentId)).toEqual(["viejo"]);
  });

  it("notificación: urgente, escalamiento de WhatsApp o cirugía en riesgo", () => {
    expect(esUrgente({ origen: "whatsapp", tipo: "agenda", prioridad: "alta", titulo: "WhatsApp: atender contacto" })).toBe(true);
    expect(esUrgente({ origen: "estudio", tipo: "estudio", prioridad: "urgente", titulo: "Cirugía en riesgo LYM-1: falta estudio" })).toBe(true);
    expect(esUrgente({ origen: "agente", tipo: "agenda", prioridad: "normal", titulo: "Importar chats" })).toBe(false);
  });
});

describe("correo de las rutinas y día del cierre", () => {
  it("OPERACION_CORREO=false o el ajuste apagado: sin correo; las alertas siempre salen", () => {
    expect(correoActivo("brief", undefined, true)).toBe(true);
    expect(correoActivo("brief", "false", true)).toBe(false);
    expect(correoActivo("supervision", "true", false)).toBe(false);
    expect(correoActivo("alerta", "false", false)).toBe(true);
  });

  it("el cierre reporta el mismo día desde las 18:00; antes, el día hábil anterior", () => {
    expect(diaDelCierre(HOY, a("18:30"))).toBe(HOY);
    expect(diaDelCierre(HOY, a("09:00"))).toBe("2026-12-01");
    expect(diaDelCierre("2026-11-30", a("09:00", "2026-11-30"))).toBe("2026-11-27"); // lunes → viernes
  });
});
