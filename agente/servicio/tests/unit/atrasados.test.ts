/** «Ya lo atendí»: qué se cierra y qué deja de salir atrasado. Datos sintéticos. */
import { describe, expect, it } from "vitest";
import { marcaVigente, tareasPorCerrar, tareasPorMover } from "../../../../src/api/consulta/utils/atrasados.ts";
import { situacionDelCaso } from "../../../../src/api/consulta/utils/casos-medico.ts";

const HOY = "2027-01-01";
const AHORA = new Date("2027-01-01T20:00:00Z");
const t = (documentId: string, titulo: string, tipoTrabajo: string, vencimiento = "2026-12-20", extra = {}) => ({ documentId, titulo, tipoTrabajo, estado: "pendiente", vencimiento, ...extra });

describe("atrasados del médico", () => {
  const lista = [
    t("seg", "Dar seguimiento: revisión", "seguimiento"),
    t("cita", "Agendar valoración", "cita_especialidad"),
    t("futura", "Dar seguimiento: revisión", "seguimiento", "2027-01-20"),
    t("cot", "Seguimiento de la cotización", "seguimiento"),
    t("cobro", "Cobrar saldo", "pagos"),
    t("est", "Resultado de resonancia", "estudio"),
    t("conf", "Dar seguimiento", "seguimiento", "2026-12-20", { confidencial: true }),
    t("qx", "Programar cirugía", "logistica_quirurgica"),
  ];
  it("atendido cierra solo seguimientos y citas vencidos; operado, solo lo de antes de operar", () => {
    expect(tareasPorCerrar(lista, HOY, "atendido").map((x) => x.documentId)).toEqual(["seg", "cita"]);
    expect(tareasPorCerrar(lista, HOY, "operado").map((x) => x.documentId)).toEqual(["qx"]);
    expect(tareasPorMover(lista, HOY).map((x) => x.documentId)).toEqual(["seg", "cita", "cot", "est", "qx"]);
  });
  it("la marca quita el atraso de lo que ya existía, no de lo nuevo", () => {
    const caso = { documentId: "c", estado: "in_coordination", tareas: [{ titulo: "Preparar cotización", estado: "pendiente", vencimiento: "2026-12-20", createdAt: "2026-12-18T10:00:00.000Z" }] };
    expect(situacionDelCaso(caso, HOY, AHORA).atrasado).toEqual({ motivo: "Preparar cotización", desde: "2026-12-20", cirugia: false });
    const visto = situacionDelCaso({ ...caso, atendidoEn: "2026-12-31T20:00:00.000Z" }, HOY, AHORA);
    expect(visto).toMatchObject({ atrasado: null, atencion: false, resumen: "Ya lo atendiste" });
    const nueva = { titulo: "Dar seguimiento", estado: "pendiente", vencimiento: "2026-12-31", createdAt: "2026-12-31T21:00:00.000Z" };
    expect(situacionDelCaso({ ...caso, atendidoEn: "2026-12-31T20:00:00.000Z", tareas: [...caso.tareas, nueva] }, HOY, AHORA).atrasado?.motivo).toBe("Dar seguimiento");
  });
  it("cirugía con fecha pasada sale para resolver; registrada o cerrada, no", () => {
    const c = { documentId: "c", estado: "scheduled", surgeryDate: "2026-12-20T16:00:00.000Z" };
    expect(situacionDelCaso(c, HOY, AHORA)).toMatchObject({ atrasado: { desde: "2026-12-20", cirugia: true }, atencion: true });
    expect(situacionDelCaso({ ...c, cirugiaRealizadaEn: "2026-12-20" }, HOY, AHORA).atrasado).toBeNull();
    expect(situacionDelCaso({ ...c, estado: "closed_won" }, HOY, AHORA).atrasado).toBeNull();
  });
  it("marca vigente: la última sin deshacer, solo de ese médico", () => {
    const m = (que: any, en: string, x = {}) => ({ que, en, doctor: "d1", nombre: "A", tareas: [], ...x });
    expect(marcaVigente([m("atendido", "1"), m("mover", "2"), m("operado", "3", { deshecha: "4" })], "d1")?.que).toBe("mover");
    expect(marcaVigente([m("atendido", "1")], "d2")).toBeNull();
  });
});
