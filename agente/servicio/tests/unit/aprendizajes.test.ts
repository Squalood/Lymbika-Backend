/**
 * Aprendizajes (memoria con aprobación): sin datos de pacientes y alcance.
 */
import { describe, expect, it } from "vitest";
import { activosPara, datoDePaciente, MAX_ACTIVOS, type AprendizajeActivo } from "../../../../src/api/aprendizaje/utils/aprendizajes.ts";

describe("sin datos de pacientes", () => {
  const nombres = ["María Fernanda López Ruiz", "Juan Pérez"];
  it("deja pasar una regla de trabajo", () => {
    expect(datoDePaciente("Cuando confirmes una cita, manda el recordatorio un día antes por la mañana.", nombres)).toBeNull();
    expect(datoDePaciente("A Omar pásale primero las cotizaciones de cirugía de rodilla.", nombres)).toBeNull();
  });
  it("rechaza teléfono, correo, folio, nombre de paciente y datos clínicos", () => {
    expect(datoDePaciente("Llama al 656 123 4567 antes de las 10", nombres)).toMatch(/teléfono/);
    expect(datoDePaciente("Escribe a paciente@correo.com", nombres)).toMatch(/correo/);
    expect(datoDePaciente("En LYM-2026-000012 no ofrezcas descuento", nombres)).toMatch(/folio/);
    expect(datoDePaciente("Con maría fernanda confirma siempre por llamada", nombres)).toMatch(/nombre de un paciente/);
    expect(datoDePaciente("Con Juan Pérez confirma siempre por llamada", nombres)).toMatch(/nombre de un paciente/);
    expect(datoDePaciente("Si el paciente tiene fiebre, avisa", nombres)).toMatch(/clínico/);
    expect(datoDePaciente("Cuando el diagnóstico sea dudoso, espera", nombres)).toMatch(/clínico/);
  });
});

describe("alcance de los aprobados", () => {
  const a = (i: number, extra: Partial<AprendizajeActivo>): AprendizajeActivo => ({
    documentId: `a${i}`, texto: `Regla ${i}`, alcance: "equipo", area: null, personaId: null, aprobadoEn: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T10:00:00.000Z`, ...extra,
  });
  it("equipo para todos; persona solo para ella; área solo para quien la tiene", () => {
    const lista = [a(1, {}), a(2, { alcance: "persona", personaId: 7 }), a(3, { alcance: "area", area: "agenda" }), a(4, { alcance: "persona", personaId: 8 })];
    expect(activosPara(lista, { id: 7, areas: ["agenda"] }).map((x) => x.documentId).sort()).toEqual(["a1", "a2", "a3"]);
    expect(activosPara(lista, { id: 9, areas: ["seguimiento"] }).map((x) => x.documentId)).toEqual(["a1"]);
  });
  it(`máximo ${MAX_ACTIVOS}, los más recientes primero`, () => {
    const lista = Array.from({ length: 60 }, (_, i) => a(i, { aprobadoEn: new Date(Date.UTC(2026, 10, 1) + i * 3600_000).toISOString() }));
    const r = activosPara(lista, { id: 1, areas: [] });
    expect(r).toHaveLength(MAX_ACTIVOS);
    expect(r[0].documentId).toBe("a59");
  });
});

import { resumenMejoras, temaDe, type DatosMejoras } from "../../../../src/api/aprendizaje/utils/mejoras.ts";
import { momentoRutina } from "../../../../src/api/operacion/utils/reloj.ts";
import { paraCorreo } from "../../../../src/api/operacion/utils/modo-correo.ts";

describe("rutina de mejoras (viernes 9:00, dirección)", () => {
  const miembro = (nivel: string, areas: string[] = []) => ({ nivel, areas, inicio: "08:00", fin: "16:00", horasJornada: 8 }) as any;
  it("solo viernes y solo direccion / direccion_medica", () => {
    expect(momentoRutina(miembro("direccion"), "mejoras", 5)).toBe(9 * 60);
    expect(momentoRutina(miembro("direccion_medica"), "mejoras", 5)).toBe(9 * 60);
    expect(momentoRutina(miembro("direccion"), "mejoras", 4)).toBeNull();
    expect(momentoRutina(miembro("operativo", ["control"]), "mejoras", 5)).toBeNull();
  });

  const base: DatosMejoras = { desde: "2026-12-01", hasta: "2026-12-07", aprendizajes: [], sugerencias: [] };
  it("semana sin nada: no se manda", () => {
    expect(resumenMejoras(base)).toBeNull();
  });

  it("agrupa por tema y separa aprobar con un clic de necesita código", () => {
    const a = (documentId: string, origen: any, tema: any, extra: any = {}) => ({ documentId, texto: `Regla ${documentId} sobre ${tema}`, origen, tema, estado: "propuesta" as const, requiereCodigo: false, propuestoPor: "Vera", ...extra });
    const r = resumenMejoras({
      ...base,
      aprendizajes: [
        a("r1", "rechazo", "citas"),
        a("r2", "rechazo", "citas"),
        a("q1", "pregunta_sin_respuesta", "cotizaciones", { requiereCodigo: true }),
        a("c1", "correccion", "citas", { estado: "aprobada" }),
        a("x1", "rechazo", "tareas", { estado: "retirada" }),
      ],
      sugerencias: [{ documentId: "s1", texto: "Que el resumen de la mañana traiga las citas de mañana del paciente Juan", tipo: "idea", autor: "Omar" }],
    })!;
    expect(r.items).toHaveLength(3);
    // Citas junta 3 señales vivas + la sugerencia de citas: lo primero es aprobar una regla de citas.
    expect(r.items[0].texto).toMatch(/^Aprobar con un clic · Citas/);
    expect(r.items.some((i) => /^Necesita código/.test(i.texto))).toBe(true);
    const d = r.datos as any;
    expect(d.rechazosPorTema).toEqual({ Citas: ["Regla r1 sobre citas", "Regla r2 sobre citas"] }); // la retirada no cuenta
    expect(d.preguntasSinRespuesta).toEqual(["Regla q1 sobre cotizaciones"]);
    expect(d.aprobarConUnClic.map((x: any) => x.documentId)).toEqual(["r1", "r2"]);
    expect(d.necesitanCodigo.map((x: any) => x.documentId).sort()).toEqual(["q1", "s1"]);
    expect(r.notas!.join(" ")).toMatch(/Sugerencias de la semana: 1\..*rechazadas o editadas: 2 · Citas \(2\).*no supe responder: 1/);
  });

  it("en el correo las sugerencias van sin su texto (C10)", () => {
    const d = { ...base, sugerencias: [{ documentId: "s1", texto: "La cita de Juan Pérez salió mal", tipo: "error" as const, autor: "Omar" }] };
    const r = paraCorreo(() => resumenMejoras(d))!;
    expect(JSON.stringify(r)).not.toMatch(/Juan|Pérez/);
    expect(r.items[0].texto).toBe("Necesita código · Citas: Falla reportada sobre citas");
    expect(temaDe("No me deja mandar el WhatsApp")).toBe("whatsapp");
  });
});
