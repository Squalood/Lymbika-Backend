/**
 * Seguimiento de cotizaciones y resultado de cirugías (25-dic-2026): reglas puras,
 * sin Strapi ni modelo. Datos sintéticos.
 */
import { describe, expect, it } from "vitest";
import { diasDeSeguimiento, hallazgos, resolverSolas, seguimientosDeCotizacion, sumarHabiles } from "../../../../src/api/operacion/utils/deteccion.ts";
import { agruparCirugias } from "../../../../src/api/operacion/utils/cirugias.ts";
import { reporteOrigen, type CasoResumen } from "../../../../src/api/resumen/utils/calculo.ts";
import type { CasoOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

// Lunes 7 de diciembre de 2026, mediodía en Juárez.
const PRESENTADA = "2026-12-07T19:00:00.000Z";

const caso = (extra: Partial<CasoOp> = {}): CasoOp => ({
  id: 1,
  documentId: "c1",
  folio: "LYM-TEST-C1",
  estado: "in_decision",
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
  quotePresented: true,
  quoteValidUntil: null,
  cotizacionPresentadaEn: PRESENTADA,
  surgeryIndicated: null,
  intent: null,
  channel: "web",
  closeReason: null,
  especialista: null,
  hospital: null,
  especialidad: null,
  createdAt: "2026-12-01T17:00:00.000Z",
  updatedAt: PRESENTADA,
  ultimaActividad: null,
  ...extra,
});

const foto = (casos: CasoOp[], tareas: TareaOp[] = []): Snapshot =>
  ({ casos, tareas, estudios: [], actividades: [], entregasHoy: [], facturas: [] }) as unknown as Snapshot;

const claves = (s: Snapshot, hoy: string) => seguimientosDeCotizacion(s, hoy).map((h) => h.opKey);

describe("días hábiles", () => {
  it("salta sábado y domingo", () => {
    expect(sumarHabiles("2026-12-10", 2)).toBe("2026-12-14"); // jueves + 2 = lunes
    expect(sumarHabiles("2026-12-07", 5)).toBe("2026-12-14");
  });
  it("recorre el seguimiento si la cotización vence antes", () => {
    expect(diasDeSeguimiento("2026-12-07", null)).toEqual({ primero: "2026-12-09", segundo: "2026-12-14" });
    expect(diasDeSeguimiento("2026-12-07", "2026-12-09")).toEqual({ primero: "2026-12-08", segundo: "2026-12-09" });
    expect(diasDeSeguimiento("2026-12-07", "2026-12-08")).toEqual({ primero: "2026-12-09", segundo: null });
  });
});

describe("seguimiento de cotizaciones", () => {
  it("primero a los 2 hábiles, segundo a los 5, aviso al vencer", () => {
    const s = foto([caso({ quoteValidUntil: "2026-12-18" })]);
    expect(claves(s, "2026-12-08")).toEqual([]);
    expect(claves(s, "2026-12-09")).toEqual(["cot:seg1:c1"]);
    expect(claves(s, "2026-12-14")).toEqual(["cot:seg2:c1"]);
    expect(claves(s, "2026-12-18")).toEqual(["cot:seg2:c1"]);
    expect(claves(s, "2026-12-19")).toEqual(["cot:vencida:c1"]);
  });

  it("nada sin fecha de presentación, sin presentar, decidido o cerrado", () => {
    const hoy = "2026-12-15";
    expect(claves(foto([caso({ cotizacionPresentadaEn: null })]), hoy)).toEqual([]);
    expect(claves(foto([caso({ quotePresented: false })]), hoy)).toEqual([]);
    expect(claves(foto([caso({ estado: "scheduled" })]), hoy)).toEqual([]);
    expect(claves(foto([caso({ estado: "closed_lost", abierto: false })]), hoy)).toEqual([]);
  });

  it("entra en las reglas de detección", () => {
    const h = hallazgos(foto([caso()]), "2026-12-09", new Date("2026-12-09T19:00:00Z"));
    expect(h.map((x) => x.opKey)).toContain("cot:seg1:c1");
  });

  it("se cancela sola cuando el caso avanza", async () => {
    const t = { documentId: "t1", estado: "pendiente", opKey: "cot:seg1:c1", casoDocumentId: "c1" } as unknown as TareaOp;
    const cambios: any[] = [];
    const strapi = { documents: () => ({ update: async (x: any) => cambios.push(x) }) };
    await resolverSolas(strapi, foto([caso({ estado: "scheduled" })], [t]), "2026-12-10");
    expect(cambios.map((c) => c.documentId)).toEqual(["t1"]);
    cambios.length = 0;
    await resolverSolas(strapi, foto([caso()], [t]), "2026-12-10");
    expect(cambios).toEqual([]);
  });
});

describe("resultado de cirugías y referente", () => {
  it("contar_cirugias dice cuáles se hicieron y quién refirió", () => {
    const filas = [
      { documentId: "a", caseNumber: "A", estado: "closed_won", surgeryDate: "2026-12-02T17:00:00.000Z", cirugiaRealizadaEn: "2026-12-02", selected_doctor: { doctorName: "Cirujano" }, doctorReferente: { doctorName: "Dra. General" } },
      { documentId: "b", caseNumber: "B", estado: "scheduled", surgeryDate: "2026-12-04T17:00:00.000Z", selected_doctor: { doctorName: "Cirujano" } },
    ];
    const r = agruparCirugias(filas, "2026-12-01", "2026-12-07");
    expect(r.realizadas).toBe(1);
    expect(r.porReferente).toEqual({ "Dra. General": 1, "Sin médico referente": 1 });
  });

  it("reporte de origen por médico referente", () => {
    const base = { estado: "new", caseNumber: null, fullName: null, updatedAt: "2026-12-02T17:00:00.000Z", createdAt: "2026-12-02T17:00:00.000Z" };
    const casos = [
      { ...base, documentId: "1", referente: "Dra. General", cirugiaRealizadaEn: "2026-12-20" },
      { ...base, documentId: "2", referente: "Dra. General" },
      { ...base, documentId: "3" },
    ] as CasoResumen[];
    const o = reporteOrigen(casos, { desde: "2026-12-01", hasta: "2026-12-31" });
    expect(o.porReferente).toEqual({ "Dra. General": 2, sin_referente: 1 });
    expect(o.cirugiasRealizadas).toBe(1);
  });
});
