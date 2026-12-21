import { describe, expect, it } from "vitest";
import { quePedir } from "../../../../src/api/operacion/utils/que-pedir.ts";

// Datos sintéticos.
const HOY = "2026-12-21"; // lunes
const m = (id: number, nombre: string, x: Record<string, unknown> = {}) => ({ id, documentId: `m${id}`, nombre, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false, areas: [], nivel: "operativo", veConfidencial: false, whatsapp: "6561234567", ...x }) as any;
const tarea = (x: Record<string, unknown>) => ({ documentId: "t", titulo: "Tarea", estado: "pendiente", tipo: "otro", confidencial: false, prioridad: "normal", vencimiento: null, minutos: 30, responsableId: 1, sugeridoId: null, aceptacion: "aceptada", evidencia: null, completadaEn: null, bloqueadaDesde: null, iniciadaEn: null, origen: null, opKey: null, casoDocumentId: null, folio: null, createdAt: "2026-12-01T16:00:00.000Z", ...x }) as any;
const caso = (x: Record<string, unknown>) => ({ documentId: "c", folio: "LYM-2026-000001", estado: "in_decision", abierto: true, nextAction: "Llamar", ownerId: null, coordinadorId: 1, nextActionDue: null, surgeryDate: null, surgeryDateConfirmed: false, updatedAt: "2026-12-20T16:00:00.000Z", ultimaActividad: "2026-12-20T16:00:00.000Z", ...x }) as any;

function snap(x: Record<string, unknown> = {}) {
  return { casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: null, ...x } as any;
}

describe("qué pedirle a cada quien", () => {
  it("vencidas, bloqueadas, cerradas sin evidencia y confidenciales sin texto", () => {
    const s = snap({
      tareas: [
        tarea({ documentId: "a", titulo: "Mandar PNOs", vencimiento: "2026-12-15" }),
        tarea({ documentId: "b", titulo: "Secreto", vencimiento: "2026-12-18", confidencial: true }),
        tarea({ documentId: "c", titulo: "Licencia", estado: "bloqueada", bloqueadaDesde: "2026-12-17T16:00:00.000Z" }),
        tarea({ documentId: "d", titulo: "Libro de antibióticos", estado: "hecha", completadaEn: "2026-12-19T16:00:00.000Z" }),
      ],
    });
    const [p] = quePedir(s, [m(1, "Persona Uno")], HOY);
    const textos = p.pedidos.map((x) => x.que).join("\n");
    expect(textos).toContain("«Mandar PNOs»");
    expect(textos).toContain("una tarea confidencial");
    expect(textos).not.toContain("Secreto");
    expect(textos).toContain("Destraba «Licencia» hoy");
    // Máximo 3 por persona: lo más importante primero (la cerrada sin evidencia queda fuera).
    expect(p.pedidos).toHaveLength(3);
    expect(p.texto).toContain("\n\n*1.* ");
    expect(p.pedidos[0].porque).toMatch(/^6 días vencida/);
    expect(p.enlace).toMatch(/^https:\/\/wa\.me\/526561234567\?text=Hola%20Persona/);
  });

  it("casos: sin siguiente paso, cirugía pasada aún programada y cirugía sin confirmar; solo folio", () => {
    const s = snap({
      casos: [
        caso({ folio: "LYM-1", nextAction: null }),
        caso({ folio: "LYM-2", estado: "scheduled", surgeryDate: "2026-12-18T16:00:00.000Z" }),
        caso({ folio: "LYM-3", surgeryDate: "2026-12-24T16:00:00.000Z" }),
        caso({ folio: "LYM-4", coordinadorId: 2, nextAction: null }),
      ],
      actividades: [{ autorId: 1, fecha: "2026-12-20T16:00:00.000Z", tipo: "captura", casoDocumentId: "", folio: "" }],
    });
    const [p] = quePedir(s, [m(1, "Persona Uno")], HOY);
    const textos = p.pedidos.map((x) => x.que).join("\n");
    expect(textos).toContain("siguiente paso de LYM-1");
    expect(p.texto).toContain("sí o sí");
    expect(textos).toContain("etapa de LYM-2");
    expect(textos).toContain("la fecha de cirugía de LYM-3");
    expect(textos).not.toContain("LYM-4");
  });

  it("puntos: sin pedido de resurtido ni consultas, solo a sus encargados", () => {
    const puntos = [{ punto: "Punto Norte", responsables: [1], resurtido: { pedidos: { semana: 0 } }, consultas: { semana: 0 }, esperaPedidos: true }];
    const s = snap({ actividades: [{ autorId: 1, fecha: "2026-12-20T16:00:00.000Z", tipo: "captura", casoDocumentId: "", folio: "" }, { autorId: 2, fecha: "2026-12-20T16:00:00.000Z", tipo: "captura", casoDocumentId: "", folio: "" }] });
    const r = quePedir(s, [m(1, "Persona Uno"), m(2, "Persona Dos")], HOY, puntos);
    expect(r.map((x) => x.persona)).toEqual(["Persona Uno"]);
    expect(r[0].pedidos.map((x) => x.porque)).toEqual(["sin pedidos registrados en 7 días", "sin consultas registradas en 7 días"]);
  });

  it("nada en la semana se pide; dirección y quien no tiene jornada quedan fuera", () => {
    const r = quePedir(snap(), [m(1, "Persona Uno"), m(2, "Jefe", { nivel: "direccion" }), m(3, "Doctor", { horasJornada: 0 })], HOY);
    expect(r).toHaveLength(1);
    expect(r[0].pedidos[0].porque).toBe("0 registros y 0 tareas cerradas en 7 días");
  });
});
