/** «Lo que Lymbika resuelve por ti»: situación de los casos del médico, sin inventar nada. */
import { describe, expect, it } from "vitest";
import { casosDelMedico, situacionDelCaso } from "../../../../src/api/consulta/utils/casos-medico.ts";

const AHORA = new Date("2026-12-22T18:00:00Z");
const HOY = "2026-12-22";
const ana = { firstName: "Ana María", username: "ana" };

describe("casos del médico", () => {
  it("encargos con quién y para cuándo; oculta confidenciales y canceladas", () => {
    const s = situacionDelCaso(
      {
        documentId: "c1", caseNumber: "LYM-2026-000001", fullName: " Paciente Uno ", estado: "in_coordination",
        tareas: [
          { titulo: "Programar laboratorio: BH", estado: "pendiente", aceptacion: "aceptada", vencimiento: "2026-12-23", responsable: ana },
          { titulo: "Preparar cotización", estado: "pendiente", aceptacion: "pendiente_aceptacion", vencimiento: "2026-12-21" },
          { titulo: "Nota privada", estado: "pendiente", confidencial: true },
          { titulo: "Viejo", estado: "cancelada" },
        ],
      },
      HOY,
      AHORA,
    );
    expect(s.paciente).toBe("Paciente Uno");
    expect(s.encargos.map((e) => [e.que, e.estado, e.quien, e.atrasado])).toEqual([
      ["Preparar cotización", "por_aceptar", null, true],
      ["Programar laboratorio: BH", "en_curso", "Ana", false],
    ]);
    expect(s.cotizacion).toEqual({ estado: "en_preparacion", monto: null, vigencia: null });
    expect(s.resumen).toBe("Atrasado: preparar cotización");
    expect(s.atencion).toBe(true);
  });

  it("monto solo si la cotización ya se presentó", () => {
    const sin = situacionDelCaso({ documentId: "c2", estado: "in_decision", quoteAmount: "45000" }, HOY, AHORA);
    expect(sin.cotizacion).toBeNull();
    const con = situacionDelCaso({ documentId: "c2", estado: "in_decision", quoteAmount: "45000", quotePresented: true, quoteValidUntil: "2027-01-10" }, HOY, AHORA);
    expect(con.cotizacion).toEqual({ estado: "presentada", monto: 45000, vigencia: "2027-01-10" });
    expect(con.resumen).toBe("Cotización presentada al paciente");
  });

  it("cirugía sin confirmar pide atención; todo listo se dice así", () => {
    const cx = situacionDelCaso({ documentId: "c3", estado: "scheduled", surgeryDate: "2026-12-28T15:00:00Z" }, HOY, AHORA);
    expect(cx.resumen).toBe("Cirugía programada, falta confirmar");
    expect(cx.atencion).toBe(true);
    const listo = situacionDelCaso({ documentId: "c4", estado: "in_follow_up", tareas: [{ titulo: "Surtir", estado: "hecha", completadaEn: "2026-12-21T10:00:00Z", responsable: ana }] }, HOY, AHORA);
    expect(listo.resumen).toBe("Todo lo que pediste está listo");
    expect(listo.encargos[0]).toMatchObject({ estado: "listo", para: "2026-12-21T10:00:00Z", atrasado: false });
  });

  it("deja fuera citas de la página sin nada más y cerrados viejos; atención primero", () => {
    const lista = casosDelMedico(
      [
        { documentId: "cita", source: "farmacia_cita", estado: "new", citaConsulta: "2026-12-23T16:00:00Z", updatedAt: "2026-12-22T10:00:00Z" },
        { documentId: "viejo", estado: "closed_won", updatedAt: "2026-11-01T10:00:00Z" },
        { documentId: "reciente", estado: "in_coordination", updatedAt: "2026-12-22T12:00:00Z", tareas: [{ titulo: "Agendar", estado: "pendiente", responsable: ana, aceptacion: "aceptada" }] },
        { documentId: "urgente", estado: "in_coordination", updatedAt: "2026-12-20T12:00:00Z", tareas: [{ titulo: "Cotizar", estado: "bloqueada", responsable: ana }] },
      ],
      HOY,
      AHORA,
    );
    expect(lista.map((s) => s.caso)).toEqual(["urgente", "reciente"]);
    expect(lista[0].resumen).toBe("Detenido: cotizar");
  });
});
