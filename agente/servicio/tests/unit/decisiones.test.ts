/**
 * "¿Qué decido hoy?" (utils/decisiones.ts), sin Strapi ni modelo: el reparto
 * entre dirección médica (día a día del equipo) y dirección (el camino), el
 * orden por lo que más cuesta si espera, lo confidencial y lo que no cuenta.
 */

import { describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import { diasEntre, motivoDeTitulo, quienTeEspera, type SugerenciaOp } from "../../../../src/api/operacion/utils/decisiones.ts";
import type { CasoOp, EstudioOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-02";
const AHORA = new Date("2026-12-02T16:00:00.000Z"); // 09:00 en Ciudad Juárez

const miembro = (id: number, nombre: string, extra: Partial<Miembro>): Miembro => ({
  id,
  documentId: `u${id}`,
  nombre,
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

const parra = miembro(1, "Dr. Parra", { areas: ["direccion"], nivel: "direccion", horasJornada: 0, veConfidencial: true });
const calleros = miembro(2, "Dra. Calleros", { areas: ["direccion_medica", "administracion"], nivel: "direccion_medica" });
const omar = miembro(3, "Omar", { areas: ["cotizaciones"] });
const marco = miembro(4, "Marco", { areas: ["agenda"] });
const adilene = miembro(5, "Adilene", { areas: ["control", "comercial", "regulatorio"], nivel: "control" });
const EQUIPO = [parra, calleros, omar, marco, adilene];

let n = 0;
const caso = (extra: Partial<CasoOp>): CasoOp => ({
  id: ++n,
  documentId: `c${n}`,
  folio: `LYM-TEST-D${String(n).padStart(2, "0")}`,
  estado: "in_coordination",
  abierto: true,
  priority: "normal",
  emergencyFlag: false,
  nextAction: "Llamar",
  ownerId: 4,
  coordinadorId: null,
  nextActionDue: "2026-12-10",
  nextReviewDate: null,
  blocker: null,
  surgeryDate: null,
  surgeryDateConfirmed: true,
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
  responsableId: 4,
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
  autorId: null,
  ...extra,
});

const estudio = (c: CasoOp, extra: Partial<EstudioOp> = {}): EstudioOp => ({
  documentId: `e${++n}`,
  tipo: "Biometría hemática",
  estado: "solicitado",
  fechaPrometida: null,
  requerido: true,
  casoDocumentId: c.documentId,
  folio: c.folio,
  responsableId: 3,
  ...extra,
});

const snap = (extra: Partial<Snapshot>): Snapshot => ({ casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: [], ...extra });

/** Escenario con un poco de todo: lo usan varias pruebas. */
function escenario() {
  const operaPasado = caso({ surgeryDate: "2026-12-04T17:00:00.000Z", surgeryDateConfirmed: false }); // en 2 días
  const conPlanDePago = caso({ surgeryDate: "2026-12-07T17:00:00.000Z" }); // en 5 días
  const sinPaso = caso({ nextAction: null, ownerId: null, createdAt: "2026-11-10T18:00:00.000Z" });
  const pregunta = tarea({
    titulo: `Decisión de dirección en ${conPlanDePago.folio}: El paciente pide pagar en 3 mensualidades.`,
    tipo: "decision_direccion",
    origen: "escalamiento",
    prioridad: "alta",
    responsableId: parra.id,
    autorId: omar.id,
    casoDocumentId: conPlanDePago.documentId,
    folio: conPlanDePago.folio,
    createdAt: "2026-11-30T18:00:00.000Z",
  });
  const bloqueoMarco = tarea({ titulo: "Confirmar cita con el Dr. B", tipo: "agenda", estado: "bloqueada", responsableId: marco.id, bloqueadaDesde: "2026-11-30T17:00:00.000Z" });
  const bloqueoReciente = tarea({ titulo: "Llamar al laboratorio", tipo: "estudio", estado: "bloqueada", responsableId: omar.id, bloqueadaDesde: "2026-12-02T14:00:00.000Z" });
  const atrasoOmar = tarea({ titulo: "Cotización hospital norte", tipo: "cotizacion", responsableId: omar.id, vencimiento: "2026-11-28" });
  const atrasoMarco = tarea({ titulo: "Reagendar consulta", tipo: "agenda", responsableId: marco.id, vencimiento: "2026-11-27" });
  const proyecto = tarea({ titulo: "Brochure clínicas virtuales", tipo: "comercial", responsableId: adilene.id, autorId: parra.id, vencimiento: "2026-11-29" });
  const captura = tarea({ titulo: "Registrar contactos", tipo: "seguimiento", responsableId: marco.id, vencimiento: "2026-11-25", opKey: "captura:contactos:x" });
  const s = snap({
    casos: [operaPasado, conPlanDePago, sinPaso],
    estudios: [estudio(operaPasado)],
    tareas: [pregunta, bloqueoMarco, bloqueoReciente, atrasoOmar, atrasoMarco, proyecto, captura],
  });
  return { s, operaPasado, conPlanDePago, sinPaso, pregunta, bloqueoMarco, bloqueoReciente, atrasoOmar, atrasoMarco, proyecto };
}

const SUGERENCIAS: SugerenciaOp[] = [
  { autorId: marco.id, tipo: "idea", texto: "Que el asistente me recuerde   las citas de mañana", createdAt: "2026-12-01T20:00:00.000Z" },
  { autorId: omar.id, tipo: "error", texto: "Vieja", createdAt: "2026-11-01T20:00:00.000Z" },
];

describe("¿Qué decido hoy? — dirección crea el camino", () => {
  it("recibe lo que le escalaron, sus proyectos detenidos y lo digital; no el día a día", () => {
    const e = escenario();
    const r = quienTeEspera(parra, e.s, EQUIPO, HOY, AHORA, SUGERENCIAS);
    expect(r.items.map((i) => i.clase)).toEqual(["pregunta", "proyecto", "digital"]);
    const [p, proy, dig] = r.items;
    expect(p).toMatchObject({ espera: "Omar", avisarA: { documentId: "u3", nombre: "Omar" }, que: "El paciente pide pagar en 3 mensualidades.", tarea: e.pregunta.documentId, dias: 2, clinica: false });
    expect(p.datos[0]).toBe("Cirugía 2026-12-07 (en 5 días)");
    expect(proy).toMatchObject({ espera: "Adilene", tarea: e.proyecto.documentId, que: "Brochure clínicas virtuales — venció 2026-11-29", datos: ["Lo pediste tú"] });
    // Solo lo de los últimos 7 días, con el texto limpio.
    expect(dig.que).toBe("1 sugerencia nueva del equipo para el asistente esta semana");
    expect(dig.datos).toEqual(["Marco (idea): Que el asistente me recuerde las citas de mañana"]);
    expect(r.porClase).toMatchObject({ cirugia: 0, bloqueo: 0, atraso: 0, aprobar: 0 });
  });

  it("sin nadie de dirección médica en el equipo, recibe también el día a día", () => {
    const e = escenario();
    const r = quienTeEspera(parra, e.s, EQUIPO.filter((m) => m !== calleros), HOY, AHORA);
    expect(new Set(r.items.map((i) => i.clase))).toEqual(new Set(["cirugia", "pregunta", "bloqueo", "atraso", "aprobar", "proyecto"]));
  });
});

describe("¿Qué decido hoy? — dirección médica, el día a día del equipo", () => {
  it("ordena por lo que más cuesta si espera: cirugía, bloqueo, atraso, casos por aprobar", () => {
    const e = escenario();
    const r = quienTeEspera(calleros, e.s, EQUIPO, HOY, AHORA, SUGERENCIAS);
    expect(r.items.map((i) => i.clase)).toEqual(["cirugia", "bloqueo", "atraso", "aprobar"]);
    const [cir, blo, atr, apr] = r.items;
    expect(cir).toMatchObject({ espera: "paciente", folio: e.operaPasado.folio, avisarA: { nombre: "Marco" } });
    expect(cir.que).toBe("Cirugía en 2 días (2026-12-04): falta Biometría hemática sin resultado; fecha sin confirmar");
    // Bloqueo de más de un día de cualquier área; el de hoy todavía es de coordinación.
    expect(blo).toMatchObject({ espera: "Marco", tarea: e.bloqueoMarco.documentId, dias: 2 });
    expect(r.items.some((i) => i.tarea === e.bloqueoReciente.documentId)).toBe(false);
    // Atrasos solo de su dominio (cotizaciones sí, agenda no); la captura no cuenta.
    expect(atr).toMatchObject({ espera: "Omar", tarea: e.atrasoOmar.documentId, dias: 4 });
    expect(r.items.some((i) => i.tarea === e.atrasoMarco.documentId)).toBe(false);
    // Casos sin nadie trabajándolos (sin tarea abierta), del más antiguo al más nuevo.
    expect(apr.datos[0]).toMatch(new RegExp(`^Los más antiguos: ${e.sinPaso.folio}`));
    // Ni proyectos ni lo digital: eso es el camino de dirección.
    expect(r.porClase).toMatchObject({ proyecto: 0, digital: 0, pregunta: 0 });
  });

  it("una decisión clínica va sin recomendación y absorbe la cirugía del mismo paciente", () => {
    const e = escenario();
    const clinica = tarea({
      titulo: `Decisión clínica en ${e.operaPasado.folio}: ¿Se opera sin el resultado?`,
      tipo: "decision_clinica",
      origen: "escalamiento",
      responsableId: calleros.id,
      autorId: omar.id,
      casoDocumentId: e.operaPasado.documentId,
      folio: e.operaPasado.folio,
      createdAt: "2026-12-02T15:00:00.000Z",
    });
    const r = quienTeEspera(calleros, { ...e.s, tareas: [...e.s.tareas, clinica] }, EQUIPO, HOY, AHORA);
    const p = r.items[0];
    expect(p).toMatchObject({ clase: "pregunta", clinica: true, espera: "Omar", que: "¿Se opera sin el resultado?" });
    expect(p.datos[0]).toBe("Cirugía 2026-12-04 (en 2 días): falta Biometría hemática sin resultado; fecha sin confirmar");
    expect(r.items.filter((i) => i.folio === e.operaPasado.folio)).toHaveLength(1);
  });

  it("lo confidencial no aparece para quien no lo ve", () => {
    const nomina = tarea({ titulo: "Nómina de la quincena", tipo: "nomina", confidencial: true, responsableId: omar.id, vencimiento: "2026-11-25" });
    const r = quienTeEspera(calleros, snap({ tareas: [nomina] }), EQUIPO, HOY, AHORA);
    expect(r.total).toBe(0);
    const conAcceso = quienTeEspera({ ...calleros, veConfidencial: true }, snap({ tareas: [nomina] }), EQUIPO, HOY, AHORA);
    expect(conAcceso.items[0]).toMatchObject({ clase: "atraso", espera: "Omar" });
  });

  it("sin nada pendiente devuelve una lista vacía, no relleno", () => {
    const r = quienTeEspera(calleros, snap({}), EQUIPO, HOY, AHORA);
    expect(r).toMatchObject({ total: 0, items: [] });
  });
});

describe("utilidades", () => {
  it("diasEntre y motivoDeTitulo", () => {
    expect(diasEntre("2026-11-28", HOY)).toBe(4);
    expect(diasEntre("2026-12-05", HOY)).toBe(0);
    expect(motivoDeTitulo("Decisión de dirección en sin caso: Porcentaje para médicos nuevos")).toBe("Porcentaje para médicos nuevos");
    expect(motivoDeTitulo("Otra cosa")).toBe("Otra cosa");
  });
});
