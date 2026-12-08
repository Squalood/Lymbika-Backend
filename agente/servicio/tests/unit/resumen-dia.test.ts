/**
 * Resumen del día para dirección general (dic-2026): datos sintéticos, sin
 * modelo. En el panel, nombre completo del paciente; en el correo, nombre de
 * pila y folio. Nunca datos clínicos; dinero solo a quien ve lo confidencial.
 */
import { describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import type { CasoOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";
import { paraCorreo } from "../../../../src/api/operacion/utils/modo-correo.ts";
import { nombrar, resumenDia, type ExtrasResumen } from "../../../../src/api/operacion/utils/resumen-dia.ts";
import { horaResumenDia, momentoRutina } from "../../../../src/api/operacion/utils/reloj.ts";

const HOY = "2026-12-02"; // miércoles
const AYER = "2026-12-01";
const a = (hhmm: string, dia = HOY) => {
  const [y, mo, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d, Number(hhmm.slice(0, 2)) + 7, Number(hhmm.slice(3))));
};
const miembro = (id: number, extra: Partial<Miembro> = {}): Miembro => ({
  id, documentId: `u${id}`, nombre: `Persona ${id}`, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false,
  areas: ["agenda"], nivel: "operativo", veConfidencial: false, whatsapp: null, ...extra,
});
let n = 0;
const tarea = (extra: Partial<TareaOp> = {}): TareaOp => ({
  documentId: `t${++n}`, titulo: `Tarea ${n}`, estado: "pendiente", tipo: "agenda", confidencial: false, prioridad: "normal", vencimiento: HOY,
  minutos: 15, responsableId: 1, sugeridoId: null, aceptacion: "aceptada", evidencia: null, completadaEn: null, bloqueadaDesde: null,
  iniciadaEn: null, origen: null, opKey: null, casoDocumentId: null, folio: null, createdAt: "2026-12-01T18:00:00.000Z", ...extra,
});
const caso = (extra: Partial<CasoOp> = {}): CasoOp => ({
  id: ++n, documentId: `c${n}`, folio: `LYM-TEST-R${n}`, estado: "in_coordination", abierto: true, priority: "normal", emergencyFlag: false,
  nextAction: "Llamar", ownerId: 1, coordinadorId: null, nextActionDue: null, nextReviewDate: null, blocker: null, surgeryDate: null,
  surgeryDateConfirmed: false, quotePresented: false, surgeryIndicated: "Rodilla derecha", intent: null, channel: "whatsapp", closeReason: null,
  especialista: null, hospital: null, especialidad: null, createdAt: "2026-11-20T18:00:00.000Z", updatedAt: "2026-11-30T18:00:00.000Z",
  ultimaActividad: null, ...extra,
});

const direccion = miembro(9, { nombre: "Dr. Sintético", nivel: "direccion", horasJornada: 0, veConfidencial: true, areas: [] });
const operativa = miembro(1, { nombre: "Ramona Prueba" });
const nuevo = caso({ channel: "web", createdAt: a("11:00").toISOString() });
const avanzo = caso({ estado: "quoted" });
const cirugia = caso({ surgeryDate: a("08:00", "2026-12-04").toISOString(), surgeryDateConfirmed: true });
const s: Snapshot = {
  casos: [nuevo, avanzo, cirugia],
  tareas: [
    tarea({ estado: "hecha", completadaEn: a("12:00").toISOString(), origen: "planeador", titulo: "Revisar convenio con aseguradora" }),
    tarea({ estado: "hecha", completadaEn: a("13:00").toISOString(), origen: "compromiso" }),
    tarea({ vencimiento: AYER }),
  ],
  estudios: [],
  actividades: [
    { casoDocumentId: avanzo.documentId, folio: avanzo.folio, autorId: 1, tipo: "cambio_etapa", fecha: a("10:00").toISOString(), cambios: { estado: { de: "in_coordination", a: "quoted" } } },
    { casoDocumentId: nuevo.documentId, folio: nuevo.folio, autorId: 1, tipo: "captura", fecha: a("11:30").toISOString(), cambios: null },
  ],
  entregasHoy: [],
  facturas: null,
};
const x: ExtrasResumen = {
  nombres: new Map([
    [nuevo.documentId, "María  Sintética López"],
    [avanzo.documentId, "José Prueba Ruiz"],
    [cirugia.documentId, "Ana Ficticia"],
  ]),
  construccion: null,
  preguntasSinRespuesta: 2,
};
const ahora = a("19:00");

describe("resumen del día", () => {
  it("nombrar: completo en el panel; nombre de pila y folio en el correo; folio si no hay nombre", () => {
    expect(nombrar(nuevo, x.nombres)).toBe("María Sintética López");
    expect(paraCorreo(() => nombrar(nuevo, x.nombres))).toBe(`María · ${nuevo.folio}`);
    expect(nombrar(caso({ folio: "LYM-SIN" }), x.nombres)).toBe("LYM-SIN");
  });

  it("panel: casos nuevos por canal, avances de etapa, cirugías, equipo, construir empresa y asistente", () => {
    const r = resumenDia(direccion, [operativa, direccion], s, HOY, AYER, ahora, x);
    const texto = r.items.map((i) => i.texto).join("\n");
    expect(r.titulo).toBe(`Resumen del día · ${HOY}`);
    expect(r.notas?.[0]).toMatch(/^Hoy: 1 casos nuevos \(ayer 0\), 1 avanzaron de etapa, 2 tareas cerradas \(ayer 0\), 0 cirugías\.$/);
    expect(texto).toContain("Casos nuevos: 1 (Landing 1): María Sintética López");
    expect(texto).toMatch(/Avanzaron de etapa: 1 — José Prueba Ruiz \(En coordinación → /);
    expect(texto).toMatch(/1 en los próximos 7 días: Ana Ficticia 12-04/);
    expect(texto).toMatch(/Equipo: 2 tareas cerradas hoy, 1 vencidas, 0 bloqueadas/);
    expect(texto).toContain("1 tareas del planeador hechas (Revisar convenio con aseguradora)");
    expect(texto).toContain("compromisos: 0 nuevos, 1 cumplidos");
    expect(texto).toContain("Asistente: 1 registros aprobados en casos; preguntas sin respuesta: 2");
    expect(texto).toMatch(/Dinero: facturas emitidas hoy ND; pendientes de pago ND/);
  });

  it("correo: nombre de pila y folio, sin apellidos ni datos clínicos", () => {
    const r = paraCorreo(() => resumenDia(direccion, [operativa, direccion], s, HOY, AYER, ahora, x));
    const texto = JSON.stringify(r);
    expect(texto).toContain(`María · ${nuevo.folio}`);
    expect(texto).toContain(`José · ${avanzo.folio}`);
    expect(texto).not.toMatch(/Sintética López|Prueba Ruiz|Ficticia/);
    expect(texto).not.toContain("Rodilla");
  });

  it("sin dato de preguntas es ND, y sin ver lo confidencial no hay dinero", () => {
    const r = resumenDia({ ...direccion, veConfidencial: false }, [operativa], s, HOY, AYER, ahora, { ...x, preguntasSinRespuesta: null });
    const texto = r.items.map((i) => i.texto).join("\n");
    expect(texto).toContain("preguntas sin respuesta: ND");
    expect(texto).not.toContain("Dinero");
  });

  it("solo para dirección general, a las 19:00 por defecto (RESUMEN_DIA_HORA la cambia); el cierre queda para dirección médica", () => {
    expect(horaResumenDia(undefined)).toBe(19 * 60);
    expect(horaResumenDia("20:30")).toBe(20 * 60 + 30);
    expect(momentoRutina(direccion, "resumen_dia", 3)).toBe(19 * 60);
    expect(momentoRutina(operativa, "resumen_dia", 3)).toBeNull();
    expect(momentoRutina(miembro(5, { nivel: "direccion_medica" }), "resumen_dia", 3)).toBeNull();
    expect(momentoRutina(direccion, "cierre", 3)).toBeNull();
    expect(momentoRutina(miembro(5, { nivel: "direccion_medica" }), "cierre", 3)).not.toBeNull();
  });
});
