/** Citas en el dashboard: acciones por estado, pestañas y mensaje de WhatsApp (api/cita/utils/panel). */
import { describe, expect, it } from "vitest";
import { accionesDe, esAccion, filtroDeVista, inicioDeHoy, mensajeWhatsapp, motivoDeRechazo } from "../../../../src/api/cita/utils/panel.ts";

const AHORA = new Date("2026-12-26T18:00:00Z"); // 11:00 en Juárez
const FUTURA = new Date("2026-12-29T22:00:00Z");
const PASADA = new Date("2026-12-26T17:00:00Z");

describe("citas en el panel: qué se puede hacer", () => {
  it("antes de la hora se confirma o se cancela, no se anota asistencia", () => {
    expect(accionesDe("apartada", FUTURA, AHORA)).toEqual(["confirmar", "cancelar"]);
    expect(accionesDe("confirmada", FUTURA, AHORA)).toEqual(["cancelar"]);
  });
  it("pasada la hora solo se anota si vino, y se puede corregir", () => {
    expect(accionesDe("apartada", PASADA, AHORA)).toEqual(["asistio", "no_asistio"]);
    expect(accionesDe("asistio", PASADA, AHORA)).toEqual(["no_asistio"]);
  });
  it("una cancelada no revive y el rechazo se explica", () => {
    expect(accionesDe("cancelada", FUTURA, AHORA)).toEqual([]);
    expect(motivoDeRechazo("cancelada", FUTURA, AHORA)).toMatch(/cancelada/);
    expect(motivoDeRechazo("confirmada", FUTURA, AHORA)).toMatch(/ya está confirmada/);
    expect(motivoDeRechazo("apartada", PASADA, AHORA)).toMatch(/ya pasó/);
  });
  it("solo acepta acciones conocidas", () => {
    expect(esAccion("confirmar")).toBe(true);
    for (const a of ["confirmada", "toString", "", null, 1]) expect(esAccion(a)).toBe(false);
  });
});

describe("citas en el panel: pestañas", () => {
  it("el día empieza a medianoche de Juárez", () => {
    expect(inicioDeHoy(AHORA).toISOString()).toBe("2026-12-26T07:00:00.000Z");
    expect(inicioDeHoy(new Date("2026-12-27T05:00:00Z")).toISOString()).toBe("2026-12-26T07:00:00.000Z");
  });
  it("cada cita cae en una sola pestaña", () => {
    const cumple = (f: any, c: { estado: string; inicio: string }): boolean =>
      f.$or
        ? f.$or.some((x: any) => cumple(x, c))
        : Object.entries(f).every(([campo, op]: [string, any]) => {
            const v = (c as any)[campo];
            return op.$eq ? v === op.$eq : op.$in ? op.$in.includes(v) : op.$gte ? v >= op.$gte : v < op.$lt;
          });
    for (const estado of ["apartada", "confirmada", "cancelada", "asistio", "no_asistio"])
      for (const inicio of ["2026-12-25T20:00:00.000Z", PASADA.toISOString(), FUTURA.toISOString()]) {
        const en = (["por_confirmar", "proximas", "anteriores"] as const).filter((v) => cumple(filtroDeVista(v, AHORA), { estado, inicio }));
        expect(en, `${estado} ${inicio}`).toHaveLength(1);
      }
  });
});

describe("citas en el panel: WhatsApp", () => {
  const c = { paciente: "Luis Prueba", doctor: "Dra. Prueba", cuando: "martes 29 de diciembre, 3:00 p. m.", lugar: "Consultorio 1", folio: "CITA-2026-000009" };
  it("lleva quién, cuándo, dónde y folio, y nunca el motivo clínico", () => {
    const t = mensajeWhatsapp({ ...c, estado: "confirmada" });
    for (const x of [c.paciente, c.doctor, c.cuando, c.lugar, c.folio, "confirmada"]) expect(t).toContain(x);
    expect(mensajeWhatsapp({ ...c, estado: "confirmada", lugar: null })).not.toMatch(/Lugar|null/);
    expect(mensajeWhatsapp({ ...c, estado: "cancelada" })).toMatch(/Se canceló/);
    expect(mensajeWhatsapp({ ...c, estado: "apartada" })).not.toMatch(/confirmada/);
  });
});
