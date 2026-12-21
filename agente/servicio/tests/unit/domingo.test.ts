import { describe, expect, it } from "vitest";
import { hechosDomingo, prioridadesRespaldo, reporteDomingo, validarLectura } from "../../../../src/api/operacion/utils/domingo.ts";
import { htmlSemana } from "../../../../src/api/operacion/utils/entregar.ts";

// Datos sintéticos.
const HOY = "2026-12-27"; // domingo
const AHORA = new Date("2026-12-28T01:00:00.000Z");
const m = (id: number, nombre: string, x: Record<string, unknown> = {}) => ({ id, documentId: `m${id}`, nombre, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false, areas: [], nivel: "operativo", veConfidencial: false, whatsapp: null, ...x }) as any;
const caso = (x: Record<string, unknown>) => ({ documentId: "c", folio: "LYM-1", estado: "scheduled", abierto: true, nextAction: "Llamar", ownerId: null, coordinadorId: 2, nextActionDue: null, surgeryDate: null, surgeryDateConfirmed: false, createdAt: "2026-12-23T16:00:00.000Z", updatedAt: "2026-12-26T16:00:00.000Z", ultimaActividad: "2026-12-26T16:00:00.000Z", ...x }) as any;
const dir = m(1, "Dirección Uno", { nivel: "direccion", horasJornada: 0 });

function snap() {
  return {
    casos: [caso({ folio: "LYM-1", surgeryDate: "2026-12-29T16:00:00.000Z" }), caso({ folio: "LYM-2", surgeryDate: "2026-12-30T16:00:00.000Z", surgeryDateConfirmed: true }), caso({ folio: "LYM-3", createdAt: "2026-12-15T16:00:00.000Z" })],
    tareas: [{ documentId: "t1", titulo: "Aviso de funcionamiento", estado: "pendiente", tipo: "regulatorio", confidencial: false, prioridad: "normal", vencimiento: "2026-12-30", minutos: 30, responsableId: 2, sugeridoId: null, aceptacion: "aceptada", evidencia: null, completadaEn: null, bloqueadaDesde: null, iniciadaEn: null, origen: null, opKey: null, casoDocumentId: null, folio: null, createdAt: "2026-12-01T16:00:00.000Z", proyecto: "regulatorio" }],
    estudios: [], actividades: [], entregasHoy: [], facturas: null,
  } as any;
}

describe("la semana de dirección (domingo)", () => {
  it("hechos: cierre contra la semana anterior, cirugías por confirmar y requisitos que vencen", () => {
    const h = hechosDomingo(dir, snap(), [dir, m(2, "Persona Dos")], HOY, AHORA, { consultas: ["2026-12-24T16:00:00.000Z", "2026-12-17T16:00:00.000Z"], puntos: ["Punto: consultas 1"] });
    expect(h.semana).toEqual({ desde: "2026-12-28", hasta: "2027-01-03" });
    expect(h.cierre.casosNuevos).toEqual({ semana: 2, anterior: 1 });
    expect(h.cierre.consultas).toEqual({ semana: 1, anterior: 1 });
    expect(h.viene).toMatchObject({ cirugias: 2, sinConfirmar: ["LYM-1"], requisitos: [{ titulo: "Aviso de funcionamiento", vence: "2026-12-30" }] });
    expect(JSON.stringify(h)).not.toMatch(/fullName|phone/);
  });

  it("sin modelo: 3 prioridades por reglas y el correo sale igual", () => {
    const h = hechosDomingo(dir, snap(), [dir, m(2, "Persona Dos")], HOY, AHORA);
    const p = prioridadesRespaldo(h);
    expect(p.length).toBeGreaterThan(0);
    expect(p.some((x) => x.que.includes("LYM-1"))).toBe(true);
    const r = reporteDomingo(h, null);
    expect(r.datos?.conModelo).toBe(false);
    const html = htmlSemana(r, "Dirección");
    expect(html).toContain("Lo que te recomiendo esta semana");
    expect(html).toContain("empezar=semana");
  });

  it("valida lo del modelo: descarta vacío o con teléfono", () => {
    expect(validarLectura({ frase: "Buena semana.", prioridades: [{ que: "Confirma LYM-1", porque: "opera el martes", quien: "Coordinación" }] })).not.toBeNull();
    expect(validarLectura({ frase: "", prioridades: [] })).toBeNull();
    expect(validarLectura({ frase: "Llama al 656 123 4567", prioridades: [{ que: "x", porque: "y", quien: "z" }] })).toBeNull();
  });
});
