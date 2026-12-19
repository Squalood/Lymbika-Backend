/** Tablero del Dr. Parra: conteos por frente y «sin dato» → preguntas a supervisión. */
import { describe, expect, it } from "vitest";
import { paraSupervision, calcularTablero, semanaDelTablero, textoTablero } from "../../../../src/api/operacion/utils/tablero.ts";
import type { Snapshot } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-21"; // lunes
const miembro = (id: number, nombre: string, nivel = "operativo") =>
  ({ id, documentId: `m${id}`, nombre, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false, areas: [], nivel, veConfidencial: false, whatsapp: null }) as any;
const equipo = [miembro(1, "Marco Pérez"), miembro(2, "Adilene Ruiz", "control"), miembro(3, "Omar Díaz"), miembro(9, "Dr. Parra", "direccion")];
const caso = (folio: string, extra: any = {}) =>
  ({ documentId: folio, folio, estado: "in_coordination", abierto: true, surgeryIndicated: "yes", intent: null, createdAt: "2026-12-15T18:00:00Z", updatedAt: "2026-12-15T18:00:00Z", ultimaActividad: null, nextActionDue: null, ...extra }) as any;
const tarea = (extra: any) => ({ documentId: Math.random().toString(36), titulo: "t", estado: "pendiente", tipo: "seguimiento", vencimiento: null, responsableId: null, createdAt: "2026-12-15T18:00:00Z", ...extra }) as any;

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return { casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: null, proyectos: [], ...over };
}

describe("tablero del Dr. Parra", () => {
  it("la semana es de lunes a domingo pasados", () => {
    expect(semanaDelTablero(HOY)).toEqual({ desde: "2026-12-14", hasta: "2026-12-20" });
  });

  it("cuenta llamadas, consultas y estudios contra la semana anterior", () => {
    const registros = [
      { tipo: "mensajes", dia: "2026-12-15", cantidad: 12, datos: {} },
      { tipo: "mensajes", dia: "2026-12-08", cantidad: 5, datos: {} },
      { tipo: "consulta", dia: "2026-12-16", cantidad: 1, datos: { estado: "realizada" } },
      { tipo: "consulta", dia: "2026-12-17", cantidad: 1, datos: { estado: "no_asistio" } },
      { tipo: "estudio", dia: "2026-12-18", cantidad: 2, datos: { estado: "agendado" } },
    ];
    const t = calcularTablero(snap(), equipo, { registros, productos: null, proveedores: null }, HOY);
    const at = t.frentes.find((f) => f.clave === "atencion")!;
    const texto = at.lineas.map((l) => l.texto).join("\n");
    expect(texto).toMatch(/Llamadas y mensajes atendidos: 12 \(semana anterior: 5\)/);
    expect(texto).toMatch(/Consultas: 2 \(1 realizada, 1 no asistio\)|Consultas: 2 \(1 no asistio, 1 realizada\)/);
    expect(texto).toMatch(/Estudios coordinados: 2 \(2 agendado\)/);
    expect(at.faltan).toEqual([]);
  });

  it("sin registros: «sin dato» y la pregunta para supervisión", () => {
    const t = calcularTablero(snap(), equipo, { registros: [], productos: null, proveedores: null }, HOY);
    const at = t.frentes.find((f) => f.clave === "atencion")!;
    expect(at.lineas.filter((l) => l.sinDato).length).toBe(3);
    expect(at.faltan.join(" ")).toMatch(/llamadas/);
    expect(textoTablero(t)).toMatch(/preguntas enviadas a supervisión/);
    // Supervisión solo recibe farmacia y regulatorio: lo de atención queda para dirección.
    expect(paraSupervision(t).some((x) => /llamadas/.test(x))).toBe(false);
    expect(textoTablero(t)).toMatch(/Para dirección: .*llamadas/);
  });

  it("prospectos: nuevos, sin seguimiento 7+ días y acción vencida", () => {
    const casos = [
      caso("LYM-1"),
      caso("LYM-2", { createdAt: "2026-11-01T18:00:00Z", updatedAt: "2026-11-01T18:00:00Z", ultimaActividad: "2026-12-01T18:00:00Z" }),
      caso("LYM-3", { nextActionDue: "2026-12-18" }),
      caso("LYM-4", { surgeryIndicated: "no" }), // no es prospecto
    ];
    const t = calcularTablero(snap({ casos }), equipo, { registros: [], productos: null, proveedores: null }, HOY);
    const texto = t.frentes[0].lineas.map((l) => l.texto).join("\n");
    expect(texto).toMatch(/Prospectos a cirugía: 3 abiertos, 2 nuevos/);
    expect(texto).toMatch(/1 sin contacto en 7\+ días \(LYM-2\); 1 con la siguiente acción vencida/);
  });

  it("control: requisitos de regulación, quién no tiene tareas; dirección no cuenta", () => {
    const proyectos = [{ clave: "reg", nombre: "Regulatorio Farma RC", area: "regulatorio", tipo: "regulatorio", estado: "abierto" }] as any;
    const tareas = [
      tarea({ proyecto: "reg", titulo: "Aviso de funcionamiento", estado: "hecha" }),
      tarea({ proyecto: "reg", titulo: "Licencia sanitaria", vencimiento: "2026-12-10", responsableId: 2 }),
      tarea({ responsableId: 1 }),
    ];
    const t = calcularTablero(snap({ tareas, proyectos }), equipo, { registros: [], productos: null, proveedores: null }, HOY);
    const c = t.frentes.find((f) => f.clave === "control")!;
    const texto = c.lineas.map((l) => l.texto).join("\n");
    expect(texto).toMatch(/Regulatorio Farma RC: 1 de 2 requisitos listos, 1 vencidos\. Falta: Licencia sanitaria/);
    expect(texto).toMatch(/Equipo: 2 de 3 con tareas/);
    expect(texto).toMatch(/Sin tareas: Omar/);
    expect(c.faltan.join(" ")).toMatch(/Puntos físicos/);
    expect(c.supervision).toEqual([]);
  });

  it("POS: productos sin precio", () => {
    const t = calcularTablero(snap(), equipo, { registros: [], productos: { total: 100, sinPrecio: 7, sinPrecioMiembro: 20 }, proveedores: 4 }, HOY);
    const pos = t.frentes.find((f) => f.clave === "pos")!;
    expect(pos.lineas[0].texto).toBe("Precios: 93 de 100 productos con precio; 20 sin precio de miembro");
    expect(pos.faltan[0]).toMatch(/7 productos sin precio/);
  });

  it("web: médicos sin perfil de clínica y clínicas sin diseño nuevo", () => {
    const t = calcularTablero(snap(), equipo, { registros: [], productos: null, proveedores: null, web: { medicos: 18, medicosConClinica: 12, clinicas: 10, clinicasDisenoNuevo: 2 } }, HOY);
    const w = t.frentes.find((f) => f.clave === "web")!;
    expect(w.lineas.map((l) => l.texto)).toEqual([
      "Perfiles de clínica: 12 de 18 médicos publicados tienen su perfil de clínica",
      "Clínicas con el diseño nuevo (clínica virtual): 2 de 10",
    ]);
    expect(w.faltan).toHaveLength(2);
  });
});
