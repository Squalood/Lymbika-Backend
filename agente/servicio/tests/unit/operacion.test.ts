/**
 * Pruebas unitarias de la operación (encargo LOS), sin Strapi ni modelo:
 * capacidad y sobrecarga, horarios, brief (≥5; datos ≤5), 13:30 sin
 * excepciones = nada, supervisión (≤10, por impacto, confidencial sin
 * detalle), WBR con ND y economía solo para quien ve lo confidencial,
 * detección (postoperatorio, riesgo por estudio) y contar_cirugias.
 */

import { describe, expect, it } from "vitest";
import { cargaMinutos, elegirResponsable, momentoDe, type Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import { brief, excepciones, supervision, wbr } from "../../../../src/api/operacion/utils/rutinas.ts";
import { hallazgos, resolverSolas } from "../../../../src/api/operacion/utils/deteccion.ts";
import { agruparCirugias } from "../../../../src/api/operacion/utils/cirugias.ts";
import { momentoRutina } from "../../../../src/api/operacion/utils/reloj.ts";
import type { CasoOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-02"; // miércoles
const AHORA = new Date("2026-12-02T16:00:00.000Z"); // 09:00 en Ciudad Juárez

const miembro = (id: number, extra: Partial<Miembro>): Miembro => ({
  id,
  documentId: `u${id}`,
  nombre: `Persona ${id}`,
  email: null,
  horasJornada: 8,
  inicio: "09:00",
  fin: "17:00",
  bloque: false,
  areas: [],
  nivel: "operativo",
  whatsapp: null,
  veConfidencial: false,
  ...extra,
});

const seguimiento = miembro(1, { areas: ["seguimiento"] });
const cotizaciones = miembro(2, { areas: ["cotizaciones"] });
const control = miembro(5, { areas: ["control"], nivel: "control", horasJornada: 2, inicio: "17:00", fin: "19:00", bloque: true });
const datos = miembro(6, { areas: ["datos"], nivel: "tecnico", horasJornada: 2, inicio: "09:00", fin: "11:00", bloque: true });
const dirMedica = miembro(4, { areas: ["direccion_medica", "administracion"], nivel: "direccion_medica", veConfidencial: true });
const direccion = miembro(7, { areas: ["direccion"], nivel: "direccion", horasJornada: 0, inicio: "09:00", fin: "09:00", veConfidencial: true });
const EQUIPO = [seguimiento, cotizaciones, control, datos, dirMedica, direccion];

let n = 0;
const caso = (extra: Partial<CasoOp>): CasoOp => ({
  id: ++n,
  documentId: `c${n}`,
  folio: `LYM-TEST-U${String(n).padStart(2, "0")}`,
  estado: "in_coordination",
  abierto: true,
  priority: "normal",
  emergencyFlag: false,
  nextAction: "Llamar",
  ownerId: 1,
  coordinadorId: null,
  nextActionDue: "2026-12-10",
  nextReviewDate: null,
  blocker: null,
  surgeryDate: null,
  surgeryDateConfirmed: false,
  quotePresented: false,
  surgeryIndicated: null,
  intent: null,
  channel: "whatsapp",
  closeReason: null,
  especialista: "Dr. A",
  hospital: "Hospital N",
  especialidad: "Ortopedia",
  createdAt: "2026-11-20T18:00:00.000Z",
  updatedAt: "2026-12-02T15:00:00.000Z",
  ultimaActividad: null,
  ...extra,
});

const tarea = (extra: Partial<TareaOp>): TareaOp => ({
  documentId: `t${++n}`,
  titulo: "Tarea",
  estado: "pendiente",
  tipo: "seguimiento",
  confidencial: false,
  prioridad: "normal",
  vencimiento: HOY,
  minutos: 30,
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

const snap = (extra: Partial<Snapshot>): Snapshot => ({ casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: [], ...extra });

describe("capacidad y sobrecarga", () => {
  it("asigna a quien tiene más tiempo libre del área", () => {
    const otro = miembro(3, { areas: ["seguimiento"] });
    const tareas = [{ responsableId: 1, minutos: 300, vencimiento: HOY, estado: "pendiente" }];
    const e = elegirResponsable([seguimiento, otro], tareas, "seguimiento", 30, { hoy: HOY });
    expect(e.responsable?.id).toBe(3);
  });
  it("no asigna por encima de la jornada: queda sugerido y marca sobrecarga", () => {
    const tareas = [{ responsableId: 6, minutos: 110, vencimiento: HOY, estado: "pendiente" }];
    const e = elegirResponsable(EQUIPO, tareas, "incidencia", 45, { hoy: HOY });
    expect(e.responsable).toBeNull();
    expect(e.sugerido?.id).toBe(6);
    expect(e.sobrecarga).toBe(true);
  });
  it("la carga solo cuenta tareas abiertas vencidas, de hoy o sin fecha", () => {
    const tareas = [
      { responsableId: 1, minutos: 30, vencimiento: HOY, estado: "pendiente" },
      { responsableId: 1, minutos: 30, vencimiento: "2026-12-09", estado: "pendiente" },
      { responsableId: 1, minutos: 30, vencimiento: HOY, estado: "hecha" },
      { responsableId: 1, minutos: 30, vencimiento: null, estado: "bloqueada" },
    ];
    expect(cargaMinutos(seguimiento, tareas, HOY)).toBe(60);
  });
  it("decisiones clínicas y de dirección siempre se asignan", () => {
    const lleno = [{ responsableId: 4, minutos: 999, vencimiento: HOY, estado: "pendiente" }];
    expect(elegirResponsable(EQUIPO, lleno, "decision_clinica", 15, { hoy: HOY }).responsable?.id).toBe(4);
    expect(elegirResponsable(EQUIPO, [], "decision_direccion", 15, { hoy: HOY }).responsable?.id).toBe(7);
  });
});

describe("horarios (regla 12)", () => {
  it("control (17–19) no recibe nada a las 13:30 y su pregunta sale a las 17:00", () => {
    expect(momentoDe(control, "excepciones")).toBeNull();
    expect(momentoDe(control, "pregunta_mediodia")).toBeNull();
    expect(momentoDe(control, "pregunta_tarde")).toBe(17 * 60);
    // "A las 5 para ver cómo andan los chavos".
    expect(momentoRutina(control, "supervision", 3)).toBe(17 * 60);
  });
  it("recordatorio: 2 h después de empezar; no a dirección ni a bloques cortos", () => {
    expect(momentoRutina(datos, "recordatorio", 3)).toBeNull(); // bloque de 2 h
    expect(momentoRutina(control, "recordatorio", 3)).toBeNull(); // bloque de 2 h
  });
  it("datos (9–11) recibe pregunta y reporte dentro de su bloque", () => {
    expect(momentoDe(datos, "brief")).toBe(9 * 60);
    expect(momentoDe(datos, "pregunta_tarde")).toBe(10 * 60 + 30);
    expect(momentoDe(datos, "reporte_dia")).toBe(10 * 60 + 45);
  });
  it("planeación solo lunes y WBR solo viernes", () => {
    expect(momentoRutina(control, "planeacion", 1)).not.toBeNull();
    expect(momentoRutina(control, "planeacion", 2)).toBeNull();
    expect(momentoRutina(direccion, "wbr", 5)).not.toBeNull();
    expect(momentoRutina(seguimiento, "wbr", 5)).toBeNull();
  });
});

describe("brief", () => {
  it("rellena con trabajo útil del área hasta al menos 5 puntos", () => {
    // Ya no rellena con «sin siguiente paso» (campo viejo de la tabla de operaciones): rellena con citas por confirmar.
    const agenda = miembro(3, { areas: ["agenda"] });
    const casos = Array.from({ length: 6 }, () => caso({ nextReviewDate: "2026-12-03" }));
    const r = brief(agenda, snap({ casos, tareas: [tarea({ titulo: "Llamar" })] }), HOY, AHORA)!;
    expect(r.items.length).toBeGreaterThanOrEqual(5);
    expect(r.items.length).toBeLessThanOrEqual(10);
  });
  it("datos/técnico: máximo 5 puntos", () => {
    const tareas = Array.from({ length: 8 }, (_, i) => tarea({ titulo: `Incidencia ${i}`, tipo: "incidencia", responsableId: 6 }));
    const r = brief(datos, snap({ tareas }), HOY, AHORA)!;
    expect(r.items.length).toBe(5);
  });
  it("dirección solo recibe decisiones de su nivel", () => {
    const s = snap({ tareas: [tarea({ responsableId: 7, tipo: "seguimiento" })] });
    expect(brief(direccion, s, HOY, AHORA)).toBeNull();
    const s2 = snap({ tareas: [tarea({ responsableId: 7, tipo: "decision_direccion", titulo: "Descuento 15%" })] });
    expect(brief(direccion, s2, HOY, AHORA)!.items).toHaveLength(1);
  });
  it("prospecto sin contacto en 3 días con siguiente paso sugerido", () => {
    const c = caso({ estado: "in_decision", quotePresented: true, surgeryIndicated: "yes", updatedAt: "2026-11-27T18:00:00.000Z" });
    const r = brief(seguimiento, snap({ casos: [c] }), HOY, AHORA)!;
    const item = r.items.find((i) => i.folio === c.folio && i.texto.startsWith("Prospecto"))!;
    expect(item.siguientePaso).toMatch(/cotización/);
  });
});

describe("13:30: solo excepciones", () => {
  it("sin excepciones no se manda nada", () => {
    expect(excepciones(seguimiento, snap({ tareas: [tarea({})] }), HOY)).toBeNull();
  });
  it("con una tarea bloqueada sí", () => {
    expect(excepciones(seguimiento, snap({ tareas: [tarea({ estado: "bloqueada" })] }), HOY)!.items).toHaveLength(1);
  });
});

describe("supervisión para control", () => {
  const conf = tarea({ titulo: "Conciliar depósitos", tipo: "conciliacion", confidencial: true, responsableId: 4, vencimiento: "2026-11-28" });
  const muchas = [
    conf,
    ...Array.from({ length: 6 }, (_, i) => tarea({ responsableId: 1, vencimiento: "2026-11-30", titulo: `Vencida ${i}`, folio: `LYM-TEST-V${i}` })),
    ...Array.from({ length: 6 }, (_, i) => tarea({ responsableId: i % 2 ? 2 : 1, estado: "bloqueada", bloqueadaDesde: "2026-11-30T10:00:00.000Z", titulo: `Bloq ${i}` })),
  ];
  const casos = [caso({ emergencyFlag: true }), ...Array.from({ length: 4 }, () => caso({ nextAction: null }))];
  const s = snap({ tareas: muchas, casos, entregasHoy: [{ tipo: "pregunta", destinatarioId: 2, respondida: false, respondidaEn: null, fecha: HOY }] });

  it("máximo 10 puntos, ordenados por impacto (urgencias primero)", () => {
    const r = supervision(control, s, EQUIPO, HOY, AHORA);
    expect(r.items.length).toBeLessThanOrEqual(10);
    expect(r.items[0].texto).toMatch(/Urgente/);
    for (let i = 1; i < r.items.length; i++) expect(r.items[i - 1].impacto).toBeGreaterThanOrEqual(r.items[i].impacto);
    expect(r.items.every((i) => i.pregunta)).toBe(true);
  });
  it("control no ve el detalle confidencial, solo que está vencida", () => {
    const texto = supervision(control, s, EQUIPO, HOY, AHORA).items.map((i) => i.texto).join("\n");
    expect(texto).not.toMatch(/Conciliar/);
    expect(texto).toMatch(/1 confidencial vencida/);
  });
  it("quien ve lo confidencial sí ve el detalle", () => {
    const texto = supervision(dirMedica, s, EQUIPO, HOY, AHORA).items.map((i) => i.texto).join("\n");
    expect(texto).toMatch(/Conciliar/);
  });
});

describe("WBR", () => {
  it("economía solo para quien ve lo confidencial, y lo que no está es ND", () => {
    const s = snap({ facturas: null });
    expect(wbr(control, s, HOY, AHORA).datos!.economia).toBeUndefined();
    const eco = wbr(direccion, s, HOY, AHORA).datos!.economia as any;
    expect(eco.facturasEmitidasSemana).toBe("ND");
    expect(eco.pagosPorConciliar).toBe("ND");
  });
  it("prospectos por especialidad", () => {
    const s = snap({ casos: [caso({ surgeryIndicated: "yes", especialidad: "Ortopedia" }), caso({ intent: "cost", especialidad: "Hernia" })] });
    const c = wbr(direccion, s, HOY, AHORA).datos!.crecimiento as any;
    expect(c.prospectosPorEspecialidad).toEqual({ Ortopedia: 1, Hernia: 1 });
  });
});

describe("detección", () => {
  // La fuente de verdad es el trabajo abierto, no los campos viejos de la tabla de operaciones.
  it("caso reciente que nadie trabaja → «Coordinar el caso» a coordinación médica (sin reglas viejas)", () => {
    const c = caso({ nextAction: null, ownerId: null });
    const h = hallazgos(snap({ casos: [c] }), HOY, AHORA, 9);
    expect(h.map((x) => x.prefijo.split(":")[1])).toEqual(["coordinar"]);
    expect(h[0].responsableFijoId).toBe(9);
    expect(h[0].titulo).not.toMatch(/LYM-/);
  });
  it("caso con trabajo abierto no genera nada aunque no tenga «siguiente paso» en la tabla", () => {
    const c = caso({ nextAction: null, ownerId: null });
    expect(hallazgos(snap({ casos: [c], tareas: [tarea({ casoDocumentId: c.documentId, folio: c.folio })] }), HOY, AHORA, 9)).toEqual([]);
  });
  it("caso quieto de antes (más de 48 h, sin trabajo) no genera tarea: va al brief de coordinación", () => {
    const c = caso({ createdAt: "2026-11-01T10:00:00.000Z", updatedAt: "2026-11-29T10:00:00.000Z" });
    expect(hallazgos(snap({ casos: [c] }), HOY, AHORA, 9)).toEqual([]);
  });
  it("postoperatorio día 1, 7 y 30 el día que toca, a coordinación médica", () => {
    const c1 = caso({ estado: "closed_won", abierto: false, surgeryDate: "2026-12-01T17:00:00.000Z" });
    const c7 = caso({ estado: "in_follow_up", surgeryDate: "2026-11-25T17:00:00.000Z", createdAt: "2026-11-01T10:00:00.000Z", updatedAt: "2026-11-01T10:00:00.000Z" });
    const c30 = caso({ estado: "closed_won", abierto: false, surgeryDate: "2026-11-02T17:00:00.000Z" });
    const h = hallazgos(snap({ casos: [c1, c7, c30] }), HOY, AHORA, 9);
    expect(h.map((x) => x.prefijo.split(":")[1])).toEqual(expect.arrayContaining(["postop1", "postop7", "postop30"]));
    expect(h.filter((x) => x.prefijo.startsWith("pac:postop")).every((x) => x.responsableFijoId === 9 && !x.preferidoId)).toBe(true);
  });
  it("cirugía en riesgo si un estudio requerido no tiene resultado 3 días antes", () => {
    const c = caso({ estado: "scheduled", surgeryDate: "2026-12-04T17:00:00.000Z", surgeryDateConfirmed: true });
    const estudios = [{ documentId: "e", tipo: "BH", estado: "solicitado", fechaPrometida: "2026-12-01", requerido: true, casoDocumentId: c.documentId, folio: c.folio, responsableId: 2 }];
    const h = hallazgos(snap({ casos: [c], estudios }), HOY, AHORA);
    expect(h.find((x) => x.prefijo.startsWith("est:riesgo"))?.prioridad).toBe("urgente");
    expect(h.find((x) => x.prefijo.startsWith("pac:preop"))?.tipo).toBe("logistica_quirurgica");
    // Los pendientes de cirugía van al área que le toca, no al responsable viejo del caso.
    expect(h.find((x) => x.prefijo.startsWith("pac:preop"))?.preferidoId).toBeUndefined();
  });
});

describe("Lymbika IA resuelve sola lo que ya no aplica", () => {
  const strapiFalso = () => {
    const cambios: Array<{ documentId: string; data: any }> = [];
    return { cambios, documents: () => ({ update: async (x: { documentId: string; data: any }) => void cambios.push(x) }) };
  };
  it("cancela las reglas viejas de la tabla de operaciones, con el motivo (no cuentan como hechas)", async () => {
    const c = caso({});
    const viejas = [
      tarea({ opKey: `det:sin_paso:${c.documentId}:2026-12-01`, casoDocumentId: c.documentId }),
      tarea({ opKey: `det:quieto:${c.documentId}:2026-12-01`, casoDocumentId: c.documentId }),
      tarea({ opKey: `det:sin_resp:${c.documentId}:2026-12-01`, casoDocumentId: c.documentId }),
      tarea({ opKey: "captura:sin_siguiente:u1:2026-12-02" }),
    ];
    const otra = tarea({ opKey: "captura:bitacora:u1:2026-12-02" });
    const st = strapiFalso();
    expect(await resolverSolas(st, snap({ casos: [c], tareas: [...viejas, otra] }))).toBe(4);
    expect(st.cambios.map((x) => x.documentId).sort()).toEqual(viejas.map((t) => t.documentId).sort());
    expect(st.cambios.every((x) => x.data.estado === "cancelada" && /Resuelto por Lymbika IA/.test(x.data.motivo))).toBe(true);
  });
  it("«Coordinar el caso» se cierra cuando alguien más ya trabaja el caso; si no, sigue abierta", async () => {
    const c = caso({});
    const coordinar = tarea({ opKey: `det:coordinar:${c.documentId}`, casoDocumentId: c.documentId });
    const st1 = strapiFalso();
    expect(await resolverSolas(st1, snap({ casos: [c], tareas: [coordinar] }))).toBe(0);
    const st2 = strapiFalso();
    const trabajo = tarea({ opKey: "coordinar:x", casoDocumentId: c.documentId });
    expect(await resolverSolas(st2, snap({ casos: [c], tareas: [coordinar, trabajo] }))).toBe(1);
    expect(st2.cambios[0]).toMatchObject({ documentId: coordinar.documentId, data: { estado: "cancelada" } });
  });
});

describe("coordinación médica", () => {
  const marco = miembro(9, { areas: ["coordinacion_medica"], nivel: "operativo" });
  it("las decisiones clínicas van a coordinación médica, no a dirección médica", () => {
    expect(elegirResponsable([...EQUIPO, marco], [], "decision_clinica", 15, { hoy: HOY }).responsable?.id).toBe(9);
  });
  it("sin nadie en coordinación médica, dirección médica es el respaldo", () => {
    expect(elegirResponsable(EQUIPO, [], "decision_clinica", 15, { hoy: HOY }).responsable?.id).toBe(dirMedica.id);
  });
  it("el brief de lo clínico y de casos sin nadie le llega a coordinación, no a dirección médica", () => {
    const quieto = caso({ createdAt: "2026-11-01T10:00:00.000Z", updatedAt: "2026-11-01T10:00:00.000Z", surgeryIndicated: "unsure" });
    const s = snap({ casos: [quieto] });
    const deMarco = brief(marco, s, HOY, AHORA, [...EQUIPO, marco])!.items.map((i) => i.texto).join(" | ");
    expect(deMarco).toMatch(/1 caso sin nadie trabajándolo/);
    const deDir = brief(dirMedica, s, HOY, AHORA, [...EQUIPO, marco])?.items.map((i) => i.texto).join(" | ") ?? "";
    expect(deDir).not.toMatch(/sin nadie trabajándolo|indicación quirúrgica/);
  });
});

describe("contar_cirugias", () => {
  it("por especialista y hospital, sin perdidos y por día local", () => {
    const filas = [
      { documentId: "a", caseNumber: "A", estado: "scheduled", surgeryDate: "2026-12-01T17:00:00.000Z", selected_doctor: { doctorName: "Dr. A" }, hospital: { hospitalName: "Norte" } },
      { documentId: "b", caseNumber: "B", estado: "closed_won", surgeryDate: "2026-12-03T17:00:00.000Z", surgeryDateConfirmed: true, selected_doctor: { doctorName: "Dr. A" }, hospital: null },
      { documentId: "c", caseNumber: "C", estado: "closed_lost", surgeryDate: "2026-12-02T17:00:00.000Z", selected_doctor: { doctorName: "Dr. B" } },
      // 01:00Z del día 8 = 18:00 del día 7 en Juárez: queda dentro de "hasta 7".
      { documentId: "d", caseNumber: "D", estado: "scheduled", surgeryDate: "2026-12-08T01:00:00.000Z", selected_doctor: { doctorName: "Dr. B" }, hospital: { hospitalName: "Sur" } },
    ];
    const r = agruparCirugias(filas, "2026-12-01", "2026-12-07");
    expect(r.total).toBe(3);
    expect(r.porEspecialista).toEqual({ "Dr. A": 2, "Dr. B": 1 });
    expect(r.porHospital).toEqual({ Norte: 1, "Sin hospital": 1, Sur: 1 });
  });
});
