import { describe, expect, it } from "vitest";
import { analizarAtrasadas } from "../../../../src/api/operacion/utils/atrasadas.ts";
import { avisosVencidosDelSistema } from "../../../../src/api/operacion/utils/deteccion.ts";

// Datos sintéticos.
const HOY = "2026-12-21"; // lunes
const m = (id: number, nombre: string, x: Record<string, unknown> = {}) => ({ id, documentId: `m${id}`, nombre, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false, areas: [], nivel: "operativo", veConfidencial: false, whatsapp: null, ...x }) as any;
const t = (documentId: string, x: Record<string, unknown>) => ({ documentId, titulo: documentId, estado: "pendiente", tipo: "otro", confidencial: false, prioridad: "normal", vencimiento: "2026-12-15", minutos: 15, responsableId: 2, sugeridoId: null, aceptacion: "aceptada", evidencia: null, completadaEn: null, bloqueadaDesde: null, iniciadaEn: null, origen: null, opKey: null, casoDocumentId: null, folio: null, createdAt: "2026-12-01T16:00:00.000Z", ...x }) as any;

const tareas = [
  t("plan-viejo", { opKey: "pm:sinplan:m2:2026-12-15", origen: "deteccion", responsableId: 3 }),
  t("plan-hoy", { opKey: "pm:sinplan:m2:2026-12-21", vencimiento: "2026-12-21", responsableId: 3 }),
  t("reporte-viejo", { opKey: "pm:sinreporte:m2:2026-12-16:12:30", responsableId: 3 }),
  t("captura-vieja", { opKey: "captura:registros:m2:2026-12-15" }),
  t("captura-ayer", { opKey: "captura:registros:m2:2026-12-20", vencimiento: "2026-12-20" }),
  t("tablero-viejo", { opKey: "tablero:falta:2026-12-14:abc", responsableId: 3 }),
  t("tablero-hoy", { opKey: "tablero:falta:2026-12-21:abc", vencimiento: "2026-12-20", responsableId: 3 }),
  t("farmacia", { opKey: "farm:f1:sinventas:2026-12-14", responsableId: 3 }),
  t("real", { titulo: "Mandar PNOs" }),
  t("seguimiento", { titulo: "Llamar paciente", tipo: "seguimiento", casoDocumentId: "c1", folio: "LYM-1" }),
  t("decision", { titulo: "Aprobar precio", tipo: "decision_direccion", responsableId: 1 }),
  t("secreto", { titulo: "Secreto", confidencial: true }),
  t("sin-dueno", { titulo: "Revisar contrato", responsableId: null }),
];
const s = { casos: [], tareas, estudios: [], actividades: [], entregasHoy: [], facturas: null } as any;
const equipo = [m(1, "Dirección Uno", { nivel: "direccion" }), m(2, "Persona Dos"), m(3, "Supervisión Tres", { nivel: "control" })];

describe("atrasadas: el asistente resuelve, no cuenta", () => {
  it("avisos del sistema de días o semanas pasadas se depuran; los de hoy y las tareas de personas no", () => {
    const ids = avisosVencidosDelSistema(s, HOY).map((x) => x.documentId).sort();
    expect(ids).toEqual(["captura-vieja", "plan-viejo", "reporte-viejo", "tablero-viejo"]);
  });

  it("separa depurables, avisos vigentes y trabajo de personas con la acción del asistente", () => {
    const r = analizarAtrasadas(s, equipo, HOY, equipo[0], true);
    expect(r.total).toBe(12);
    expect(r.depurables).toBe(4);
    expect(r.automaticas.total).toBe(3); // captura de ayer, tablero de esta semana, farmacia
    expect(r.dePersonas.total).toBe(5);
    const dos = r.dePersonas.porPersona.find((g) => g.persona === "Persona Dos")!;
    expect(dos.tareas.map((x) => x.titulo)).toContain("Tarea confidencial");
    expect(dos.tareas.find((x) => x.documentId === "seguimiento")!.accion).toMatch(/mensaje para el paciente de LYM-1/);
    expect(r.dePersonas.porPersona.find((g) => g.persona === "Dirección Uno")!.tareas[0].accion).toMatch(/Te toca decidir/);
    expect(r.dePersonas.porPersona.find((g) => g.persona === "Sin responsable")!.tareas[0].accion).toMatch(/asigno/);
  });

  it("una persona sin nivel de dirección solo ve las suyas", () => {
    const r = analizarAtrasadas(s, equipo, HOY, equipo[1], false);
    expect(r.dePersonas.porPersona.map((g) => g.persona)).toEqual(["Persona Dos"]);
  });
});
