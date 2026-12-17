/** Archivar tareas viejas: selección, motivo reversible y conteo. */
import { describe, expect, it } from "vitest";
import { fechaValida, leerMotivo, motivoArchivo, nuevoLote, resumen, seleccionar } from "../../../../src/api/operacion/utils/archivar.ts";

const t = (id: string, estado: string, creada: string, tipoTrabajo = "seguimiento", responsable: string | null = "Vera") =>
  ({ documentId: id, estado, tipoTrabajo, createdAt: creada, responsable });

describe("archivar tareas viejas", () => {
  const tareas = [
    t("a", "pendiente", "2026-12-01T18:00:00Z"),
    t("b", "en_curso", "2026-12-10T18:00:00Z", "comercial", "Mario"),
    t("c", "bloqueada", "2026-12-12T18:00:00Z"),
    t("d", "hecha", "2026-12-01T18:00:00Z"), // cerrada: no se toca
    t("e", "cancelada", "2026-12-01T18:00:00Z"),
    t("f", "pendiente", "2026-12-14T18:00:00Z"), // de esta semana
    t("g", "pendiente", "2026-12-02T18:00:00Z", "decision_clinica"),
    t("h", "pendiente", "2026-12-14T05:00:00Z"), // 13 dic 22:00 en Juárez: entra
  ];

  it("solo abiertas, creadas (día local) antes del corte, sin lo clínico", () => {
    expect(seleccionar(tareas, "2026-12-14").map((x) => x.documentId)).toEqual(["a", "b", "c", "h"]);
    expect(seleccionar(tareas, "2026-12-14", true).map((x) => x.documentId)).toEqual(["a", "b", "c", "g", "h"]);
  });

  it("el motivo guarda lote y estado anterior para deshacer", () => {
    const lote = nuevoLote(new Date("2026-12-17T16:05:00Z"));
    expect(lote).toBe("arch-20261217-1605");
    expect(leerMotivo(motivoArchivo(lote, "2026-12-14", "bloqueada"))).toEqual({ lote, estado: "bloqueada" });
    expect(leerMotivo("Ya no aplica")).toBeNull();
    expect(leerMotivo(null)).toBeNull();
  });

  it("conteo por persona y por tipo", () => {
    const r = resumen(seleccionar(tareas, "2026-12-14"));
    expect(r.total).toBe(4);
    expect(r.porPersona).toEqual([{ nombre: "Vera", n: 3 }, { nombre: "Mario", n: 1 }]);
    expect(r.porTipo[0]).toEqual({ nombre: "seguimiento", n: 3 });
  });

  it("fecha válida", () => {
    expect(fechaValida("2026-12-14")).toBe(true);
    expect(fechaValida("14/12/2026")).toBe(false);
    expect(fechaValida(undefined)).toBe(false);
  });
});
