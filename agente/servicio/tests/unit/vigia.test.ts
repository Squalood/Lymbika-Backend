/**
 * Vigía (operacion/utils/vigia.ts): reglas puras, sin Strapi ni modelo.
 * Datos sintéticos.
 */
import { describe, expect, it } from "vitest";
import {
  hallazgosVigia,
  horasVigia,
  modoVigia,
  reglaCron,
  reporteVigia,
  vigiaResueltas,
  type ExtrasVigia,
} from "../../../../src/api/operacion/utils/vigia.ts";
import { textoBorrador } from "../../../../src/api/operacion/utils/trabajo.ts";
import type { ActividadOp, CasoOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-02";
const AHORA = new Date("2026-12-02T19:30:00.000Z"); // 12:30 en Ciudad Juárez
const haceHoras = (h: number) => new Date(AHORA.getTime() - h * 3_600_000).toISOString();

let n = 0;
const caso = (extra: Partial<CasoOp> = {}): CasoOp => {
  n++;
  return {
    id: n,
    documentId: `c${n}`,
    folio: `LYM-TEST-V${String(n).padStart(2, "0")}`,
    estado: "new",
    abierto: true,
    priority: "normal",
    emergencyFlag: false,
    nextAction: null,
    ownerId: null,
    coordinadorId: null,
    nextActionDue: null,
    nextReviewDate: null,
    blocker: null,
    surgeryDate: null,
    surgeryDateConfirmed: false,
    quotePresented: false,
    surgeryIndicated: null,
    intent: null,
    channel: "web",
    closeReason: null,
    especialista: null,
    hospital: null,
    especialidad: null,
    createdAt: haceHoras(3),
    updatedAt: haceHoras(3),
    ultimaActividad: null,
    ...extra,
  };
};

const tarea = (extra: Partial<TareaOp> = {}): TareaOp => {
  n++;
  return {
    documentId: `t${n}`,
    titulo: `Tarea ${n}`,
    estado: "pendiente",
    tipo: "seguimiento",
    confidencial: false,
    prioridad: "normal",
    vencimiento: HOY,
    minutos: 10,
    responsableId: 1,
    sugeridoId: null,
    aceptacion: "aceptada",
    evidencia: null,
    completadaEn: null,
    bloqueadaDesde: null,
    iniciadaEn: null,
    origen: "manual",
    opKey: null,
    casoDocumentId: null,
    folio: null,
    createdAt: haceHoras(1),
    ...extra,
  };
};

const foto = (p: Partial<Snapshot> = {}): Snapshot => ({ casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: [], ...p });
const sinExtras: ExtrasVigia = { escalados: [], correosFallidos: 0, stripeFallidos: 0, preguntasSinRespuesta: 0 };
const act = (c: CasoOp, extra: Partial<ActividadOp> = {}): ActividadOp => ({ casoDocumentId: c.documentId, folio: c.folio, autorId: 1, tipo: "nota", fecha: haceHoras(1), cambios: null, ...extra });

describe("modo y horario", () => {
  it("apagado por defecto; solo sombra o activo lo encienden", () => {
    expect(modoVigia(undefined)).toBe("apagado");
    expect(modoVigia("")).toBe("apagado");
    expect(modoVigia("si")).toBe("apagado");
    expect(modoVigia(" Sombra ")).toBe("sombra");
    expect(modoVigia("activo")).toBe("activo");
  });
  it("horas por defecto 9:30, 12:30 y 16:30; ignora las inválidas", () => {
    expect(horasVigia(undefined)).toEqual(["09:30", "12:30", "16:30"]);
    expect(horasVigia("8:00, 25:00, 14:15, 8:00")).toEqual(["08:00", "14:15"]);
    expect(horasVigia("nada")).toEqual(["09:30", "12:30", "16:30"]);
    expect(reglaCron("09:30")).toBe("30 9 * * *");
  });
});

describe("atención", () => {
  it("caso nuevo sin contacto en 2 h → primer contacto, con tarea de contacto ligada al caso", () => {
    const c = caso({ createdAt: haceHoras(3), ownerId: 9 });
    const [h] = hallazgosVigia(foto({ casos: [c] }), sinExtras, HOY, AHORA);
    expect(h.frente).toBe("atencion");
    expect(h.texto).toContain(c.folio);
    expect(h.tarea).toMatchObject({ opKey: `vig:primer:${c.documentId}`, casoDocumentId: c.documentId, tipo: "seguimiento", prioridad: "alta", preferidoId: 9 });
    expect(h.siguientePaso).toMatch(/Importar chat/);
  });
  it("no avisa si es reciente, si alguien ya registró algo o si alguien ya lo está contactando", () => {
    const reciente = caso({ createdAt: haceHoras(1) });
    const conNota = caso();
    const conTarea = caso();
    const s = foto({
      casos: [reciente, conNota, conTarea],
      actividades: [act(conNota)],
      tareas: [tarea({ casoDocumentId: conTarea.documentId, tipo: "agenda" })],
    });
    expect(hallazgosVigia(s, sinExtras, HOY, AHORA)).toEqual([]);
  });
  it("una actividad del sistema (sin autor) no cuenta como contacto; la tarea de coordinar tampoco", () => {
    const c = caso();
    const s = foto({
      casos: [c],
      actividades: [act(c, { autorId: null, tipo: "sistema" })],
      tareas: [tarea({ casoDocumentId: c.documentId, tipo: "control", opKey: `det:coordinar:${c.documentId}` })],
    });
    expect(hallazgosVigia(s, sinExtras, HOY, AHORA)).toHaveLength(1);
  });
  it("más de 24 h sin contacto sube a urgente", () => {
    const c = caso({ createdAt: haceHoras(30) });
    const [h] = hallazgosVigia(foto({ casos: [c] }), sinExtras, HOY, AHORA);
    expect(h.tarea?.prioridad).toBe("urgente");
    expect(h.impacto).toBe(5);
  });
  it("escalado sin resolver 4 h → aviso con folio y tiempo, sin tarea nueva ni motivo", () => {
    const c = caso({ estado: "in_coordination" });
    const s = foto({ casos: [c], actividades: [act(c, { autorId: null, tipo: "sistema", fecha: haceHoras(5), cambios: { estadoContacto: { de: null, a: "escalado" } } })] });
    const [h] = hallazgosVigia(s, { ...sinExtras, escalados: [{ documentId: c.documentId, folio: c.folio }] }, HOY, AHORA);
    expect(h.texto).toBe(`${c.folio}: contacto escalado sin resolver desde hace 5 h.`);
    expect(h.tarea).toBeUndefined();
  });
  it("escalado reciente no avisa", () => {
    const c = caso({ estado: "in_coordination" });
    const s = foto({ casos: [c], actividades: [act(c, { fecha: haceHoras(1), cambios: { estadoContacto: { a: "escalado" } } })] });
    expect(hallazgosVigia(s, { ...sinExtras, escalados: [{ documentId: c.documentId, folio: c.folio }] }, HOY, AHORA)).toEqual([]);
  });
});

describe("proceso", () => {
  it("bloqueada 24 h → tarea de control; confidencial sin título", () => {
    const t = tarea({ estado: "bloqueada", bloqueadaDesde: haceHoras(30), titulo: "Pagar honorarios", confidencial: true });
    const [h] = hallazgosVigia(foto({ tareas: [t] }), sinExtras, HOY, AHORA);
    expect(h.frente).toBe("proceso");
    expect(h.texto).not.toContain("honorarios");
    expect(h.tarea).toMatchObject({ opKey: `vig:bloq:${t.documentId}`, tipo: "control" });
  });
  it("sin responsable 4 h → tarea de control para asignarla", () => {
    const t = tarea({ responsableId: null, createdAt: haceHoras(5) });
    const [h] = hallazgosVigia(foto({ tareas: [t] }), sinExtras, HOY, AHORA);
    expect(h.tarea?.opKey).toBe(`vig:asignar:${t.documentId}`);
  });
  it("se cierran solas cuando dejan de aplicar", () => {
    const desbloqueada = tarea({ estado: "en_curso" });
    const asignada = tarea({ responsableId: 3 });
    const sigueBloqueada = tarea({ estado: "bloqueada" });
    const s = foto({
      tareas: [
        desbloqueada,
        asignada,
        sigueBloqueada,
        tarea({ tipo: "control", opKey: `vig:bloq:${desbloqueada.documentId}` }),
        tarea({ tipo: "control", opKey: `vig:asignar:${asignada.documentId}` }),
        tarea({ tipo: "control", opKey: `vig:bloq:${sigueBloqueada.documentId}` }),
      ],
    });
    expect(vigiaResueltas(s)).toHaveLength(2);
  });
});

describe("sistema y plataforma", () => {
  it("correos y Stripe fallidos → incidencia; preguntas sin respuesta → plataforma sin tarea", () => {
    const l = hallazgosVigia(foto(), { ...sinExtras, correosFallidos: 2, stripeFallidos: 1, preguntasSinRespuesta: 4 }, HOY, AHORA);
    expect(l.map((h) => h.frente)).toEqual(["sistema", "sistema", "plataforma"]); // Stripe (5) antes que correo (3)
    expect(l[0].tarea).toMatchObject({ opKey: `vig:stripe:${HOY}`, tipo: "incidencia", prioridad: "urgente" });
    expect(l[2].tarea).toBeUndefined();
  });
  it("lo que no se pudo leer (null) no se reporta", () => {
    expect(hallazgosVigia(foto(), { escalados: [], correosFallidos: null, stripeFallidos: null, preguntasSinRespuesta: null }, HOY, AHORA)).toEqual([]);
  });
});

describe("reporte y mensaje", () => {
  it("sin hallazgos no hay reporte; en sombra lo dice", () => {
    expect(reporteVigia([], "sombra", "12:30")).toBeNull();
    const c = caso();
    const r = reporteVigia(hallazgosVigia(foto({ casos: [c] }), sinExtras, HOY, AHORA), "sombra", "12:30")!;
    expect(r.titulo).toBe("Vigía 12:30");
    expect(r.items[0].texto).toMatch(/^Atención · /);
    expect(r.notas?.join(" ")).toMatch(/Modo sombra/);
  });
  it("el reporte no lleva nombre ni teléfono del paciente", () => {
    const c = caso();
    const r = reporteVigia(hallazgosVigia(foto({ casos: [c] }), sinExtras, HOY, AHORA), "activo", "09:30")!;
    expect(JSON.stringify(r)).not.toMatch(/\d{10}/);
  });
  it("el borrador de primer contacto no es clínico y lo envía una persona", () => {
    const texto = textoBorrador({ titulo: "Primer contacto con el paciente", tipoTrabajo: "seguimiento", caso: { fullName: "Ana Prueba", medical_service: { name: "Valoración" } } }, "Carla");
    expect(texto).toBe("Hola Ana, te escribe Carla de Lymbika. Recibimos tu solicitud sobre Valoración y queremos ayudarte. ¿Prefieres que te llamemos o seguimos por aquí? ¿Qué horario te acomoda?");
  });
});

describe("corte (TAREAS_DESDE)", () => {
  it("casos y tareas creados antes del corte no se reportan", () => {
    const viejo = caso({ createdAt: "2026-11-01T15:00:00.000Z" });
    const bloqueadaVieja = tarea({ estado: "bloqueada", bloqueadaDesde: haceHoras(100), createdAt: "2026-11-01T15:00:00.000Z" });
    const s = foto({ casos: [viejo], tareas: [bloqueadaVieja] });
    expect(hallazgosVigia(s, sinExtras, HOY, AHORA, null, "2026-11-30")).toEqual([]);
    expect(hallazgosVigia(s, sinExtras, HOY, AHORA, null, null)).toHaveLength(2);
  });
});
