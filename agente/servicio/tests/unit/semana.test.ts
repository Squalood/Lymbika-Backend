/**
 * La semana de construir empresa (parte 3), sin Strapi ni modelo: validación
 * del reparto del lunes (equipo, objetivos que cada quien puede ver, horas,
 * nada clínico ni de pacientes), avance por objetivo para el WBR y las
 * propuestas del viernes. Datos sintéticos.
 */
import { describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import type { Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";
import { combinarProyectos } from "../../../../src/api/operacion/utils/proyectos.ts";
import {
  avanceObjetivos,
  construccionSemana,
  horasSemana,
  itemsAvance,
  itemsConstruccion,
  reporteReparto,
  repartoSimulado,
  textoReparto,
  validarPersona,
  validarPropuestas,
  validarReparto,
} from "../../../../src/api/operacion/utils/semana.ts";
import { ModeloNoDisponible } from "../../../../src/api/operacion/utils/modelo.ts";

const HOY = "2026-12-11"; // viernes

const miembro = (id: number, extra: Partial<Miembro> = {}): Miembro => ({
  id,
  documentId: `u${id}`,
  nombre: `Persona ${id}`,
  email: null,
  horasJornada: 8,
  inicio: "09:00",
  fin: "17:00",
  bloque: false,
  areas: ["comercial"],
  nivel: "operativo",
  whatsapp: null,
  veConfidencial: false,
  ...extra,
});

let n = 0;
const tarea = (extra: Partial<TareaOp>): TareaOp => ({
  documentId: `t${++n}`,
  titulo: `Tarea ${n}`,
  estado: "pendiente",
  tipo: "comercial",
  confidencial: false,
  prioridad: "normal",
  vencimiento: HOY,
  minutos: 30,
  responsableId: 2,
  sugeridoId: null,
  aceptacion: "aceptada",
  evidencia: null,
  completadaEn: null,
  bloqueadaDesde: null,
  iniciadaEn: null,
  origen: "planeador",
  opKey: null,
  casoDocumentId: null,
  folio: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  ...extra,
});
const snap = (tareas: TareaOp[] = []): Snapshot => ({ casos: [], tareas, estudios: [], actividades: [], entregasHoy: [], facturas: [], proyectos: combinarProyectos(null) });

const RED = "Red de médicos generales: 40 activos al 31 de marzo";
const PAGINA = "Página de la clínica digital · Vera · 2026-12-19";
const INVERSION = "Inversión sintética en campañas: tope mensual";
const contexto = {
  version: 4,
  actualizado: null,
  secciones: [
    { clave: "rumbo", texto: `- ${RED}`, confidencial: false },
    { clave: "compromisos", texto: `- ${PAGINA}`, confidencial: false },
    { clave: "quien", texto: "Vera lleva agenda.", confidencial: false },
    { clave: "reglas", texto: `- ${INVERSION}`, confidencial: true },
  ],
} as any;
// Lo confidencial con objetivo: un rumbo confidencial.
const conConfidencial = { ...contexto, secciones: [...contexto.secciones.slice(0, 3), { clave: "reglas", texto: "x", confidencial: false }, { clave: "rumbo", texto: `- ${INVERSION}`, confidencial: true }] } as any;

const vera = miembro(2, { nombre: "Vera Sintética" });
const delia = miembro(3, { nombre: "Delia Sintética", veConfidencial: true, nivel: "direccion_medica" });
const ariel = miembro(4, { nombre: "Ariel Sintético", horasJornada: 2 });

describe("reparto del lunes", () => {
  it("horas de la semana: la mitad de 5 jornadas", () => {
    expect(horasSemana(vera)).toBe(20);
    expect(horasSemana(ariel)).toBe(5);
  });

  it("acepta persona del equipo, objetivos que puede ver y horas que caben", () => {
    const r = validarReparto({ resumen: "La red va lenta; esta semana el foco es contactar médicos.", personas: [{ persona: "vera sintetica", objetivos: [RED, "inventado"], enfoque: "Contactar 10 médicos generales", horas: 6 }] }, [vera], contexto, "2026-12-07");
    expect(r.personas).toEqual([{ personaId: 2, documentId: "u2", nombre: "Vera Sintética", objetivos: [RED], enfoque: "Contactar 10 médicos generales", horas: 6 }]);
  });

  it("descarta con motivo: fuera del equipo, sin objetivos que pueda ver, horas de más, clínico, repetida", () => {
    const r = validarReparto(
      {
        resumen: "Semana de red de médicos.",
        personas: [
          { persona: "Alguien Más", objetivos: [RED], enfoque: "Contactar médicos generales", horas: 2 },
          { persona: "Vera Sintética", objetivos: [INVERSION], enfoque: "Revisar la inversión en campañas", horas: 2 },
          { persona: "Ariel Sintético", objetivos: [RED], enfoque: "Base de datos de médicos", horas: 6 },
          { persona: "Delia Sintética", objetivos: [INVERSION], enfoque: "Subir la meta de cirugías programadas", horas: 2 },
          { persona: "Delia Sintética", objetivos: [INVERSION], enfoque: "Revisar la inversión en campañas", horas: 2 },
          { persona: "Delia Sintética", objetivos: [RED], enfoque: "Revisar la inversión en campañas", horas: 2 },
        ],
      },
      [vera, delia, ariel],
      conConfidencial,
      "2026-12-07",
    );
    expect(r.personas.map((p) => [p.nombre, p.objetivos])).toEqual([["Delia Sintética", [INVERSION]]]);
    expect(r.descartadas.map((d) => d.split(": ").pop())).toEqual(["no está en el equipo", "sin objetivos que pueda recibir", "no cabe en sus horas", "meta clínica o de cirugía", "repetida"]);
  });

  it("un resumen vacío, clínico o con pacientes tira el reparto", () => {
    expect(() => validarReparto({ resumen: "", personas: [] }, [vera], contexto, "2026-12-07")).toThrow(ModeloNoDisponible);
    expect(() => validarReparto({ resumen: "Hablar con Paciente Sintético Uno esta semana", personas: [] }, [vera], contexto, "2026-12-07", ["Paciente Sintético Uno"])).toThrow(/pacientes/);
  });

  it("lo editado por dirección pasa por la misma validación", () => {
    expect(validarPersona(vera, { objetivos: [PAGINA], enfoque: "Publicar la página de la clínica", horas: 21 }, contexto)).toBe("no cabe en sus horas");
    expect(validarPersona(vera, { objetivos: [PAGINA], enfoque: "Publicar la página de la clínica", horas: 3 }, contexto)).toMatchObject({ objetivos: [PAGINA], horas: 3 });
  });

  it("al modelo le dice quién no puede recibir lo confidencial; el correo a quien no lo ve lo tapa", () => {
    const t = textoReparto([vera, delia], snap(), conConfidencial, "2026-12-07");
    expect(t).toContain(`${INVERSION} [confidencial]`);
    expect(t).toMatch(/Vera Sintética .* NO puede recibir objetivos \[confidencial\]/);
    const r = validarReparto(repartoSimulado([vera, delia], conConfidencial), [vera, delia], conConfidencial, "2026-12-07");
    const conInv = { ...r, personas: r.personas.map((p) => (p.personaId === 3 ? { ...p, objetivos: [INVERSION] } : p)) };
    const sinVer = reporteReparto(conInv, {}, miembro(9, { nivel: "direccion" }), conConfidencial);
    expect(JSON.stringify(sinVer.items)).not.toContain("Inversión");
    expect(JSON.stringify(sinVer.items)).toContain("(objetivo confidencial)");
    expect(sinVer.datos?.firma).toMatch(/^[0-9a-f]{16}$/);
    expect(sinVer.datos?.estado).toBe("propuesta");
  });
});

describe("resumen de estrategia del lunes", () => {
  it("avance por objetivo primero (lo atrasado arriba) y lo confidencial solo a quien lo ve", () => {
    const avance = [
      { objetivo: RED, hechas: 2, abiertas: 1, vencidas: 0, estado: "avanzó" as const },
      { objetivo: PAGINA, hechas: 0, abiertas: 1, vencidas: 1, estado: "atrasado" as const },
      { objetivo: INVERSION, hechas: 0, abiertas: 0, vencidas: 0, estado: "sin movimiento" as const },
    ];
    expect(itemsAvance(avance).map((i) => i.texto.split(":")[0])).toEqual([`Avance · Página de la clínica digital · Vera · 2026-12-19`, `Avance · ${INVERSION.split(":")[0]}`, `Avance · Red de médicos generales`]);
    const r = { semana: "2026-12-07", resumen: "Semana de red de médicos.", personas: [], descartadas: [] };
    const conVer = reporteReparto(r, {}, miembro(9, { nivel: "direccion", veConfidencial: true }), conConfidencial, avance);
    expect(conVer.titulo).toBe("Estrategia y reparto de la semana · 2026-12-07");
    expect(conVer.items[0].texto).toMatch(/^Avance · Página .*: atrasado \(0 hechas, 1 vencidas, 1 abiertas\)$/);
    expect(JSON.stringify(conVer.items)).toContain("Inversión");
    const sinVer = reporteReparto(r, {}, miembro(9, { nivel: "direccion" }), conConfidencial, avance);
    expect(JSON.stringify(sinVer)).not.toContain("Inversión");
  });
});

describe("WBR: construir empresa", () => {
  it("avance por objetivo: avanzó, atrasado o sin movimiento", () => {
    const s = snap([
      tarea({ objetivo: RED, estado: "hecha", completadaEn: "2026-12-09T18:00:00.000Z", titulo: "Llamar a 5 médicos" }),
      tarea({ objetivo: PAGINA, vencimiento: "2026-12-09" }),
      tarea({ objetivo: INVERSION, estado: "hecha", completadaEn: "2026-12-10T18:00:00.000Z", titulo: "Tope de campañas" }),
      tarea({ objetivo: RED, origen: "manual", estado: "hecha", completadaEn: "2026-12-10T18:00:00.000Z" }),
    ]);
    expect(avanceObjetivos(s, [RED, PAGINA, "Otro objetivo"], "2026-12-05", HOY).map((a) => a.estado)).toEqual(["avanzó", "atrasado", "sin movimiento"]);
    const c = construccionSemana(s, [RED, PAGINA], HOY);
    // Solo lo que el lector ve: la tarea de un objetivo confidencial no aparece.
    expect(c.hechas).toEqual([{ titulo: "Llamar a 5 médicos", objetivo: RED }]);
    expect(c.vencidas).toBe(1);
    const items = itemsConstruccion(c, [{ id: 0, texto: "Fijar fechas a los compromisos", tipo: "contexto", seccion: "compromisos", cambio: "- x", estado: "propuesta" }]);
    expect(items[0].texto).toMatch(/^Construir empresa: 1 tareas hechas, 1 vencidas\. Avanzaron: Red de médicos.*Atrasados: Página de la clínica/);
    expect(items[1].texto).toBe("Propuesta: Fijar fechas a los compromisos (cambio al contexto)");
  });
});

describe("propuestas del viernes", () => {
  const ok = (extra = {}) => ({ texto: "Fijar responsable a cada compromiso", tipo: "contexto", seccion: "compromisos", cambio: "- Página de ortopedia · Vera · 2026-12-19", ...extra });

  it("máximo 3; contexto necesita sección; nada clínico ni de pacientes", () => {
    const r = validarPropuestas(
      {
        propuestas: [
          ok(),
          ok({ seccion: "ninguna" }),
          ok({ tipo: "aprendizaje", seccion: "ninguna", cambio: "Cuando propongas una tarea, pon el entregable en el título." }),
          ok({ texto: "Más metas de cirugías programadas por semana" }),
          ok({ cambio: "- Llamar a Paciente Sintético Uno el lunes" }),
          ok({ texto: "Otra válida para el contexto" }),
          ok({ texto: "La cuarta válida sobra" }),
        ],
      },
      ["Paciente Sintético Uno"],
    );
    expect(r.propuestas.map((p) => [p.id, p.tipo, p.seccion])).toEqual([
      [0, "contexto", "compromisos"],
      [1, "aprendizaje", null],
      [2, "contexto", "compromisos"],
    ]);
    expect(r.descartadas.map((d) => d.split(": ").pop())).toEqual(["sin sección", "meta clínica o de cirugía", "datos de pacientes", "más de 3"]);
  });

  it("sin ninguna válida, no hay propuestas (el WBR sale igual)", () => {
    expect(() => validarPropuestas({ propuestas: [] })).toThrow(ModeloNoDisponible);
  });
});
