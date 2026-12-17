/**
 * Parte 1 (dic-2026), sin Strapi ni modelo:
 * - Rosa (nivel control) en supervisión + regulatorio: no recibe trabajo
 *   operativo del reparto ni de la siguiente tarea; sin captura diaria.
 * - Proyecto "Regulatorio Farma RC": existe sin capturar nada, sin trámites
 *   inventados, arriba del brief de supervisión y de dirección hasta cerrarse.
 * - Escalamiento de vencidos: 1 día recordatorio, 3 días resumen del equipo,
 *   7 días dirección + fecha de compromiso; días de atraso en todo; solo en horario.
 */

import { describe, expect, it } from "vitest";
import { elegirResponsable, puedeRecibir, type Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import { aplicaCaptura, candidataDelArea } from "../../../../src/api/operacion/utils/jornada.ts";
import { brief, resumenEquipo, supervision } from "../../../../src/api/operacion/utils/rutinas.ts";
import { combinarProyectos, estadoProyecto, itemsProyectos, PROYECTOS_INICIALES, puedeCapturarProyecto, responsableDelProyecto } from "../../../../src/api/operacion/utils/proyectos.ts";
import { avisoPendiente, avisoVencidosPersona, diasAtraso, pideCompromiso } from "../../../../src/api/operacion/utils/vencidos.ts";
import { momentoRutina } from "../../../../src/api/operacion/utils/reloj.ts";
import type { Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-10";
const AHORA = new Date("2026-12-10T16:00:00.000Z"); // 09:00 en Ciudad Juárez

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

const rosa = miembro(1, { nombre: "Rosa", areas: ["control", "regulatorio"], nivel: "control" });
const marco = miembro(2, { nombre: "Marco", areas: ["agenda", "seguimiento"] });
const omar = miembro(3, { nombre: "Omar", areas: ["cotizaciones"] });
const direccion = miembro(4, { nombre: "Dirección", areas: ["direccion"], nivel: "direccion", veConfidencial: true });
const EQUIPO = [rosa, marco, omar, direccion];

let n = 0;
const tarea = (extra: Partial<TareaOp>): TareaOp => ({
  documentId: `t${++n}`,
  titulo: `Tarea ${n}`,
  estado: "pendiente",
  tipo: "seguimiento",
  confidencial: false,
  prioridad: "normal",
  vencimiento: HOY,
  minutos: 30,
  responsableId: 2,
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

const snap = (extra: Partial<Snapshot>): Snapshot => ({
  casos: [],
  tareas: [],
  estudios: [],
  actividades: [],
  entregasHoy: [],
  facturas: [],
  proyectos: combinarProyectos(null),
  ...extra,
});

const vencida = (dias: number, extra: Partial<TareaOp> = {}) => {
  const d = new Date(`${HOY}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return tarea({ vencimiento: d.toISOString().slice(0, 10), ...extra });
};

describe("Rosa: supervisión + regulatorio", () => {
  it("solo recibe trabajo de control y regulatorio", () => {
    expect(puedeRecibir(rosa, "control")).toBe(true);
    expect(puedeRecibir(rosa, "regulatorio")).toBe(true);
    for (const tipo of ["seguimiento", "agenda", "cotizacion", "cita_especialidad", "administracion_apoyo"]) expect(puedeRecibir(rosa, tipo)).toBe(false);
    expect(puedeRecibir(marco, "agenda")).toBe(true);
  });

  it("el reparto nunca le manda una tarea operativa, aunque sea la preferida o la única con área", () => {
    const rosaConAgenda = { ...rosa, areas: [...rosa.areas, "agenda" as const] };
    expect(elegirResponsable([rosaConAgenda], [], "agenda", 15, { hoy: HOY }).responsable).toBeNull();
    expect(elegirResponsable([rosa, marco], [], "seguimiento", 15, { hoy: HOY, preferidoId: rosa.id }).responsable?.id).toBe(marco.id);
    expect(elegirResponsable(EQUIPO, [], "regulatorio", 45, { hoy: HOY }).responsable?.id).toBe(rosa.id);
    expect(elegirResponsable(EQUIPO, [], "control", 15, { hoy: HOY }).responsable?.id).toBe(rosa.id);
  });

  it("al terminar una tarea no le llega la siguiente operativa sin responsable", () => {
    const rosaConAgenda = { ...rosa, areas: [...rosa.areas, "agenda" as const] };
    const s = snap({ tareas: [tarea({ tipo: "agenda", responsableId: null }), tarea({ tipo: "regulatorio", responsableId: null, titulo: "Aviso de funcionamiento" })] });
    expect(candidataDelArea(rosaConAgenda, s)?.titulo).toBe("Aviso de funcionamiento");
  });

  it("no tiene captura diaria (revisa, no captura)", () => {
    expect(aplicaCaptura(rosa)).toBe(false);
    expect(aplicaCaptura(marco)).toBe(true);
  });
});

describe("Proyecto Regulatorio Farma RC", () => {
  it("existe desde el despliegue, abierto, sin requisitos inventados", () => {
    const [p] = PROYECTOS_INICIALES;
    expect(p).toMatchObject({ clave: "regulatorio-farma-rc", nombre: "Regulatorio Farma RC", estado: "abierto", tipo: "regulatorio" });
    expect(estadoProyecto(p, [], HOY)).toMatchObject({ total: 0, cerrable: false });
    expect(itemsProyectos(snap({}), HOY)[0].texto).toBe("Proyecto Regulatorio Farma RC: sin requisitos capturados");
  });

  it("lo guardado en ajustes cierra el proyecto; claves desconocidas se ignoran", () => {
    const l = combinarProyectos([{ clave: "regulatorio-farma-rc", estado: "cerrado", cerradoEn: "2026-12-09T00:00:00Z" }, { clave: "otro-proyecto", estado: "abierto" }]);
    expect(l.map((p) => p.clave)).not.toContain("otro-proyecto");
    expect(l.find((p) => p.clave === "regulatorio-farma-rc")!.estado).toBe("cerrado");
  });

  it("lo llevan supervisión (responsable) y dirección (también captura)", () => {
    expect(responsableDelProyecto(EQUIPO, PROYECTOS_INICIALES[0])?.id).toBe(rosa.id);
    expect(puedeCapturarProyecto(rosa)).toBe(true);
    expect(puedeCapturarProyecto(direccion)).toBe(true);
    expect(puedeCapturarProyecto(marco)).toBe(false);
  });

  const requisitos = () => [
    tarea({ proyecto: "regulatorio-farma-rc", tipo: "regulatorio", responsableId: 1, titulo: "Requisito A", vencimiento: "2026-12-08" }),
    tarea({ proyecto: "regulatorio-farma-rc", tipo: "regulatorio", responsableId: 1, titulo: "Requisito B", estado: "hecha", evidencia: null }),
    tarea({ proyecto: "regulatorio-farma-rc", tipo: "regulatorio", responsableId: 1, titulo: "Requisito C", estado: "hecha", evidencia: "Folio 123" }),
  ];

  it("avance con vencidos, sin evidencia y días de atraso", () => {
    const e = estadoProyecto(PROYECTOS_INICIALES[0], requisitos(), HOY);
    expect(e).toMatchObject({ total: 3, hechas: 2, abiertas: 1, vencidas: 1, sinEvidencia: 1, cerrable: false });
    expect(e.tareas[0]).toMatchObject({ titulo: "Requisito A", diasAtraso: 2 });
    expect(itemsProyectos(snap({ tareas: requisitos() }), HOY)[0]).toMatchObject({
      texto: "Proyecto Regulatorio Farma RC: 2 de 3 listos, 1 vencido, 1 sin evidencia",
      siguientePaso: "Requisito A (2 días de atraso)",
    });
  });

  it("va arriba del brief de Rosa y del de dirección; cerrado, ya no", () => {
    const s = snap({ tareas: requisitos() });
    expect(brief(rosa, s, HOY, AHORA, EQUIPO)!.items[0].texto).toMatch(/^Proyecto Regulatorio Farma RC/);
    expect(brief(direccion, s, HOY, AHORA, EQUIPO)!.items[0].texto).toMatch(/^Proyecto Regulatorio Farma RC/);
    expect(brief(marco, s, HOY, AHORA, EQUIPO)?.items.some((i) => i.texto.startsWith("Proyecto")) ?? false).toBe(false);
    const cerrado = snap({ tareas: requisitos(), proyectos: combinarProyectos([{ clave: "regulatorio-farma-rc", estado: "cerrado" }]) });
    expect(brief(direccion, cerrado, HOY, AHORA, EQUIPO)?.items.some((i) => i.texto.startsWith("Proyecto Regulatorio")) ?? false).toBe(false);
  });

  it("también encabeza la supervisión", () => {
    expect(supervision(rosa, snap({ tareas: requisitos() }), EQUIPO, HOY, AHORA).items[0].texto).toMatch(/^Proyecto Regulatorio Farma RC/);
  });
});

describe("escalamiento de vencidos", () => {
  it("días de atraso naturales desde el vencimiento; cerrada o sin fecha = 0", () => {
    expect(diasAtraso(vencida(1), HOY)).toBe(1);
    expect(diasAtraso(vencida(9), HOY)).toBe(9);
    expect(diasAtraso(vencida(9, { estado: "hecha" }), HOY)).toBe(0);
    expect(diasAtraso(tarea({ vencimiento: null }), HOY)).toBe(0);
    expect(diasAtraso(tarea({}), HOY)).toBe(0);
  });

  it("1 día: recordatorio una vez; 7 días: compromiso; compromiso pasado: otra vez", () => {
    expect(avisoPendiente(vencida(1), HOY)).toBe("recordatorio");
    expect(avisoPendiente(vencida(2, { avisoVencido: "recordatorio" }), HOY)).toBeNull();
    expect(avisoPendiente(vencida(7, { avisoVencido: "recordatorio" }), HOY)).toBe("compromiso");
    expect(avisoPendiente(vencida(12), HOY)).toBe("compromiso"); // si nunca se le avisó, va directo a lo que toca
    expect(avisoPendiente(vencida(8, { avisoVencido: "compromiso" }), HOY)).toBeNull();
    expect(avisoPendiente(vencida(8, { avisoVencido: "compromiso", fechaCompromiso: "2026-12-12" }), HOY)).toBeNull();
    expect(avisoPendiente(vencida(15, { avisoVencido: "compromiso", fechaCompromiso: "2026-12-09" }), HOY)).toBe("compromiso_vencido");
    expect(avisoPendiente(vencida(15, { avisoVencido: "compromiso_vencido", fechaCompromiso: "2026-12-09" }), HOY)).toBeNull();
  });

  it("se pide fecha de compromiso a los 7 días sin compromiso vigente", () => {
    expect(pideCompromiso(vencida(6), HOY)).toBe(false);
    expect(pideCompromiso(vencida(7), HOY)).toBe(true);
    expect(pideCompromiso(vencida(7, { fechaCompromiso: HOY }), HOY)).toBe(false);
    expect(pideCompromiso(vencida(9, { fechaCompromiso: "2026-12-09" }), HOY)).toBe(true);
  });

  it("aviso a la persona: solo sus tareas, con días de atraso, y lo que se marca", () => {
    const s = snap({ tareas: [vencida(1, { titulo: "Llamar al lab" }), vencida(8, { titulo: "Cotizar" }), vencida(3, { responsableId: 3 })] });
    const r = avisoVencidosPersona(marco, s, HOY)!;
    expect(r.items.map((i) => i.texto)).toEqual(["Cotizar — 8 días de atraso", "Llamar al lab — 1 día de atraso"]);
    expect(r.items[0].pregunta).toMatch(/fecha te comprometes/);
    expect((r.datos!.avisos as any[]).map((a) => a.aviso)).toEqual(["compromiso", "recordatorio"]);
    expect(avisoVencidosPersona(direccion, s, HOY)).toBeNull();
  });

  it("3 días: aviso en el resumen del equipo (supervisión), por persona y con el máximo de días", () => {
    const s = snap({ tareas: [vencida(2), vencida(4), vencida(9, { responsableId: 3 })] });
    const r = supervision(rosa, s, EQUIPO, HOY, AHORA);
    expect(r.items.map((i) => i.texto)).toContain("Vencidos de 3 días o más: 2 — Omar 1 (hasta 9 días); Marco 1 (hasta 4 días)");
    const g = resumenEquipo(s, EQUIPO, HOY);
    expect(g.vencidos3.map((p) => [p.persona, p.maxDias])).toEqual([["Omar", 9], ["Marco", 4]]);
    expect(g.personas.find((p) => p.persona === "Marco")).toMatchObject({ pendientes: 2, vencidas: 2 });
  });

  it("el resumen del equipo no da detalle de lo confidencial (lo lee todo el grupo)", () => {
    const s = snap({ tareas: [vencida(5, { titulo: "Pagar honorarios Dr. X", confidencial: true, tipo: "honorarios", folio: "LYM-1" })] });
    const g = resumenEquipo(s, EQUIPO, HOY);
    expect(JSON.stringify(g)).not.toMatch(/honorarios|LYM-1/);
  });

  it("7 días: a dirección en su brief, con si ya hay fecha de compromiso", () => {
    const s = snap({ proyectos: [], tareas: [vencida(7, { titulo: "Cotizar" }), vencida(10, { titulo: "Estudio", responsableId: 3, fechaCompromiso: "2026-12-15" }), vencida(5)] });
    const textos = brief(direccion, s, HOY, AHORA, EQUIPO)!.items.map((i) => i.texto);
    expect(textos).toEqual(["Vencida 10 días de atraso: Estudio (Omar) — compromiso: 2026-12-15", "Vencida 7 días de atraso: Cotizar (Marco) — sin fecha de compromiso"]);
  });

  it("el brief de la persona muestra los días de atraso", () => {
    const s = snap({ tareas: [vencida(4, { titulo: "Confirmar cita" })] });
    expect(brief(marco, s, HOY, AHORA, EQUIPO)!.items.map((i) => i.texto)).toContain("Vencida, 4 días de atraso: Confirmar cita");
  });

  it("el aviso de vencidos sale al empezar la jornada de cada quien (solo en horario)", () => {
    expect(momentoRutina(marco, "vencidos", 3)).toBe(9 * 60);
    expect(momentoRutina(miembro(9, { inicio: "15:00", fin: "19:00", bloque: true, horasJornada: 4 }), "vencidos", 3)).toBe(15 * 60);
    expect(momentoRutina(miembro(10, { horasJornada: 0 }), "vencidos", 3)).toBeNull();
  });
});
