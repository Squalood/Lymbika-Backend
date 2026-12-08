/**
 * Planeador con IA (parte 2, dic-2026), sin Strapi ni modelo: qué recibe el
 * modelo por persona (solo lo que esa persona puede ver, sin pacientes) y
 * cómo se valida lo que devuelve (objetivo del contexto, cabe en sus horas,
 * fecha en 7 días, nada clínico ni de pacientes). Datos sintéticos.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import type { Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";
import { combinarProyectos } from "../../../../src/api/operacion/utils/proyectos.ts";
import { capacidad, entradaPara, planSimulado, recibePlan, textoUsuario, validarPlan, type EntradaPlan } from "../../../../src/api/operacion/utils/planeador.ts";
import { costoEstimadoUsd, ModeloNoDisponible, pedirJson } from "../../../../src/api/operacion/utils/modelo.ts";

const HOY = "2026-12-10";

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
  tipo: "seguimiento",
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
  origen: null,
  opKey: null,
  casoDocumentId: null,
  folio: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  ...extra,
});

const snap = (extra: Partial<Snapshot> = {}): Snapshot => ({ casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: [], proyectos: combinarProyectos(null), ...extra });

const contexto = {
  version: 3,
  actualizado: "2026-12-09T10:00:00.000Z",
  secciones: [
    { clave: "rumbo", texto: "- Red de médicos generales: 40 activos al 31 de marzo\n- Audiencia de la clínica digital: 5,000 seguidores", confidencial: false },
    { clave: "compromisos", texto: "- Página de la clínica digital · Vera · 2026-12-19", confidencial: false },
    { clave: "quien", texto: "Vera lleva agenda.", confidencial: false },
    { clave: "reglas", texto: "- Inversión sintética confidencial en campañas: tope mensual", confidencial: true },
  ],
} as any;

const entrada = (extra: Partial<EntradaPlan> = {}): EntradaPlan => ({
  ...entradaPara(miembro(2), snap(), contexto, HOY)!,
  ...extra,
});

const tareaOk = (extra: Record<string, unknown> = {}) => ({
  titulo: "Llamar a 5 médicos generales de la lista",
  objetivo: "Red de médicos generales: 40 activos al 31 de marzo",
  criterio: "5 llamadas registradas con su siguiente paso",
  minutos: 60,
  vence: "2026-12-11",
  tipo: "comercial",
  ...extra,
});

describe("quién recibe plan y cuánto le cabe", () => {
  it("el equipo con jornada y dirección general (aunque no tenga jornada); quien no tiene horas no", () => {
    expect(recibePlan(miembro(1))).toBe(true);
    expect(recibePlan(miembro(1, { nivel: "direccion", horasJornada: 0 }))).toBe(true);
    expect(recibePlan(miembro(1, { horasJornada: 0 }))).toBe(false);
  });

  it("dirección general: 90 minutos de estrategia al día y su enfoque (contratos, médicos, campañas, inversión)", () => {
    const dr = miembro(1, { nivel: "direccion", horasJornada: 0, veConfidencial: true });
    expect(capacidad(dr, snap({ tareas: [tarea({ responsableId: 1, minutos: 600 })] }), HOY)).toBe(90);
    const e = entradaPara(dr, snap(), contexto, HOY)!;
    expect(e.capacidadMin).toBe(90);
    expect(textoUsuario(e)).toMatch(/# Enfoque de dirección\nEstrategia, no operación\. .*contratos .*médicos .*campañas .*inversión/);
    expect(textoUsuario(entrada())).not.toContain("Enfoque de dirección");
  });

  it("supervisión solo recibe tareas de su tipo (regulatorio o control)", () => {
    const e = entradaPara(miembro(2, { nivel: "control", areas: ["control", "regulatorio"] }), snap(), contexto, HOY)!;
    const p = validarPlan({ linea: "Hoy tu parte es lo regulatorio de la clínica.", tareas: [tareaOk(), tareaOk({ tipo: "regulatorio", titulo: "Revisar el aviso de funcionamiento de la clínica" })] }, e);
    expect(p.tareas.map((t) => t.tipo)).toEqual(["regulatorio"]);
    expect(p.descartadas[0]).toMatch(/tipo que esa persona no recibe/);
  });

  it("capacidad: la mitad de su jornada como tope, menos lo que ya tiene vencido o para hoy", () => {
    const m = miembro(2);
    expect(capacidad(m, snap(), HOY)).toBe(240);
    const s = snap({ tareas: [tarea({ minutos: 300 }), tarea({ minutos: 60, vencimiento: "2026-12-08" }), tarea({ minutos: 500, vencimiento: "2026-12-12" }), tarea({ minutos: 500, estado: "hecha" })] });
    expect(capacidad(m, s, HOY)).toBe(120);
    expect(capacidad(m, snap({ tareas: [tarea({ minutos: 600 })] }), HOY)).toBe(0);
  });
});

describe("lo que recibe el modelo", () => {
  it("sin acceso a lo confidencial no recibe esas secciones; con acceso sí", () => {
    const vera = entradaPara(miembro(2), snap(), contexto, HOY)!;
    expect(vera.contexto).not.toContain("Inversión sintética");
    expect(vera.objetivos).toEqual(["Red de médicos generales: 40 activos al 31 de marzo", "Audiencia de la clínica digital: 5,000 seguidores", "Página de la clínica digital · Vera · 2026-12-19"]);
    const delia = entradaPara(miembro(2, { veConfidencial: true }), snap(), contexto, HOY)!;
    expect(delia.contexto).toContain("Inversión sintética");
    // Las reglas son contexto, no objetivos: los objetivos salen solo de rumbo y compromisos.
    expect(delia.objetivos).toEqual(vera.objetivos);
  });

  it("sin objetivos visibles no hay plan", () => {
    const soloConf = { ...contexto, secciones: [{ clave: "rumbo", texto: "- Meta confidencial", confidencial: true }] };
    expect(entradaPara(miembro(2), snap(), soloConf, HOY)).toBeNull();
  });

  it("tareas de casos van sin paciente ni folio; las confidenciales sin título; cuenta lo que cerró en 7 días", () => {
    const s = snap({
      tareas: [
        tarea({ titulo: "Llamar a Paciente Sintético Uno", casoDocumentId: "c1", folio: "LYM-001", tipo: "agenda" }),
        tarea({ titulo: "Secreto sintético", confidencial: true }),
        tarea({ titulo: "Página de ortopedia lista", estado: "hecha", completadaEn: "2026-12-08T15:00:00.000Z" }),
        tarea({ titulo: "Algo de otra persona", responsableId: 9 }),
      ],
    });
    const e = entradaPara(miembro(2), s, contexto, HOY)!;
    const texto = textoUsuario(e);
    expect(texto).toContain("Tarea de un caso (agenda)");
    expect(texto).not.toContain("Paciente Sintético");
    expect(texto).not.toContain("LYM-001");
    expect(texto).not.toContain("Secreto sintético");
    expect(texto).not.toContain("Algo de otra persona");
    expect(e.cerradas[0]).toContain("Página de ortopedia lista");
    expect(e.foto).toMatchObject({ tareasAbiertasEquipo: 3, tareasCerradasUltimos7Dias: 1 });
  });
});

describe("validación del plan", () => {
  it("acepta una tarea concreta, ligada a un objetivo, que cabe y vence en la semana", () => {
    const p = validarPlan({ linea: "La red de médicos va 22 de 40; hoy tu parte es sumar contactos.", tareas: [tareaOk()] }, entrada());
    expect(p.tareas).toHaveLength(1);
    expect(p.tareas[0]).toMatchObject({ objetivo: "Red de médicos generales: 40 activos al 31 de marzo", minutos: 60 });
    expect(p.descartadas).toEqual([]);
  });

  it("el objetivo se reconoce sin importar acentos ni mayúsculas, y se guarda como está en el contexto", () => {
    const p = validarPlan({ linea: "Hoy tu parte es la red de médicos.", tareas: [tareaOk({ objetivo: "red de MEDICOS generales: 40 activos al 31 de marzo" })] }, entrada());
    expect(p.tareas[0].objetivo).toBe("Red de médicos generales: 40 activos al 31 de marzo");
  });

  it("descarta, con motivo, lo que no cumple", () => {
    const p = validarPlan(
      {
        linea: "Hoy tu parte es la red de médicos.",
        tareas: [
          tareaOk({ objetivo: "Un objetivo inventado" }),
          tareaOk({ minutos: 500 }),
          tareaOk({ vence: "2026-12-30" }),
          tareaOk({ vence: "2026-12-09" }),
          tareaOk({ titulo: "Subir la meta de cirugías programadas del mes" }),
          tareaOk({ titulo: "Convencer a la paciente de operarse pronto" }),
          tareaOk({ criterio: "x" }),
          tareaOk({ tipo: "cirugia" }),
        ],
      },
      entrada(),
    );
    expect(p.tareas).toEqual([]);
    expect(p.descartadas.map((d) => d.split(": ").pop())).toEqual([
      "objetivo que no está en el contexto",
      "no cabe en sus horas",
      "fecha fuera de los próximos 7 días",
      "fecha fuera de los próximos 7 días",
      "meta clínica o de cirugía",
      "meta clínica o de cirugía",
      "sin criterio de terminado",
      "tipo inválido",
    ]);
  });

  it("nunca acepta datos de pacientes ni más de 2 tareas ni repetir lo que ya tiene", () => {
    const e = entrada({ abiertas: ["Diseñar el brochure de la clínica digital · vence 2026-12-12"] });
    const p = validarPlan(
      {
        linea: "Hoy tu parte es la red de médicos.",
        tareas: [
          tareaOk({ titulo: "Llamar a Paciente Sintético Uno para invitarlo" }),
          tareaOk({ titulo: "Escribir al 656 123 4567 del médico", criterio: "Mensaje enviado al 656 123 4567" }),
          tareaOk({ titulo: "Diseñar el brochure de la clínica digital" }),
          tareaOk({ minutos: 30 }),
          tareaOk({ minutos: 30, titulo: "Preparar lista de 10 médicos para la campaña" }),
          tareaOk({ minutos: 30, titulo: "Una tercera tarea que sobra" }),
        ],
      },
      e,
      ["Paciente Sintético Uno"],
    );
    expect(p.tareas.map((t) => t.titulo)).toEqual(["Llamar a 5 médicos generales de la lista", "Preparar lista de 10 médicos para la campaña"]);
    expect(p.descartadas.map((d) => d.split(": ").pop())).toEqual(["datos de pacientes", "datos de pacientes", "repetida", "más de 2 tareas"]);
  });

  it("sin capacidad, sin tareas (pero la línea sí)", () => {
    const p = validarPlan({ linea: "Hoy tu día va lleno con la operación; sin tarea de construcción.", tareas: [tareaOk({ minutos: 15 })] }, entrada({ capacidadMin: 0 }));
    expect(p.tareas).toEqual([]);
    expect(p.linea).toMatch(/va lleno/);
  });

  it("una línea vacía, con pacientes o clínica tira el plan entero", () => {
    expect(() => validarPlan({ linea: "", tareas: [tareaOk()] }, entrada())).toThrow(ModeloNoDisponible);
    expect(() => validarPlan(null, entrada())).toThrow(ModeloNoDisponible);
    expect(() => validarPlan({ linea: "Hoy hay que lograr la indicación quirúrgica del mes", tareas: [] }, entrada())).toThrow(/metas clínicas/);
    expect(() => validarPlan({ linea: "Hoy tu parte es llamar a Paciente Sintético Uno", tareas: [] }, entrada(), ["Paciente Sintético Uno"])).toThrow(/pacientes/);
  });

  it("el plan simulado (pruebas) pasa la validación", () => {
    const e = entrada();
    expect(validarPlan(planSimulado(e), e).tareas).toHaveLength(1);
  });
});

describe("el modelo", () => {
  const antes = { a: process.env.ANTHROPIC_API_KEY, p: process.env.PLANEADOR_ANTHROPIC_API_KEY };
  afterEach(() => {
    process.env.ANTHROPIC_API_KEY = antes.a;
    process.env.PLANEADOR_ANTHROPIC_API_KEY = antes.p;
    if (antes.a === undefined) delete process.env.ANTHROPIC_API_KEY;
    if (antes.p === undefined) delete process.env.PLANEADOR_ANTHROPIC_API_KEY;
  });

  it("sin clave falla con ModeloNoDisponible (sin llamar a nada): el correo sale sin plan", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.PLANEADOR_ANTHROPIC_API_KEY;
    await expect(pedirJson("s", "u", { type: "object" })).rejects.toBeInstanceOf(ModeloNoDisponible);
  });

  it("estima el costo por plan", () => {
    expect(costoEstimadoUsd({ modelo: "claude-opus-5-5", entrada: 8000, salida: 2500, cacheLeida: 0, cacheEscrita: 0, ms: 1 })).toBe(0.082);
    expect(costoEstimadoUsd({ modelo: "otro", entrada: 1, salida: 1, cacheLeida: 0, cacheEscrita: 0, ms: 1 })).toBeNull();
  });
});

describe("fechas no son teléfonos", () => {
  it("una tarea con fecha ISO no se toma como dato de paciente; un teléfono sí", () => {
    const p = validarPlan({ linea: "Hoy tu parte es la página del 2026-12-19.", tareas: [tareaOk({ criterio: "Página publicada antes del 2026-12-19" })] }, entrada());
    expect(p.tareas).toHaveLength(1);
    const q = validarPlan({ linea: "Hoy tu parte es la red de médicos.", tareas: [tareaOk({ criterio: "Mensaje al 656 123 4567 enviado" })] }, entrada());
    expect(q.descartadas[0]).toMatch(/datos de pacientes/);
  });
});
