/**
 * Parte B (dic-2026), sin Strapi ni modelo: correo de las 7:30 por persona con
 * sus 5 tareas (folio y botón), cómo le fue ayer y una meta semanal que sube
 * poco a poco (registros, seguimientos, prospectos, brochures; nunca
 * indicación quirúrgica). Quien lo recibe ya no recibe el brief por correo.
 */

import { describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import {
  cincoTareas,
  comoTeFueAyer,
  correoManana,
  horaManana,
  lunesDe,
  metaSemanal,
  metasDeLaSemana,
  METRICAS,
  recibeCorreoManana,
  textoAyer,
  textoTareaCorreo,
  type RegistroDia,
} from "../../../../src/api/operacion/utils/manana.ts";
import { diaHabilAnterior, momentoRutina } from "../../../../src/api/operacion/utils/reloj.ts";
import { aHtml } from "../../../../src/api/operacion/utils/entregar.ts";
import { aTexto } from "../../../../src/api/operacion/utils/rutinas.ts";
import { combinarProyectos } from "../../../../src/api/operacion/utils/proyectos.ts";
import type { Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-10"; // jueves
const AYER = "2026-12-09";

const miembro = (id: number, extra: Partial<Miembro> = {}): Miembro => ({
  id,
  documentId: `u${id}`,
  nombre: `Persona ${id}`,
  email: null,
  horasJornada: 8,
  inicio: "09:00",
  fin: "17:00",
  bloque: false,
  areas: [],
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

const snap = (extra: Partial<Snapshot>): Snapshot => ({
  casos: [],
  tareas: [],
  estudios: [],
  actividades: [],
  entregasHoy: [],
  facturas: [],
  proyectos: combinarProyectos(null),
  ...extra,
});

const reg = (dia: string, tipo: string, extra: Partial<RegistroDia> = {}): RegistroDia => ({ autorId: 2, tipo, dia, cantidad: 1, brochure: false, ...extra });

const marco = miembro(2, { nombre: "Marco Pérez", email: "marco@example.test", areas: ["comercial", "seguimiento"] });

describe("a quién y a qué hora", () => {
  it("8:00 para el equipo con jornada y para dirección (pedido del 21-dic-2026)", () => {
    expect(horaManana(undefined)).toBe(8 * 60);
    expect(horaManana("08:15")).toBe(8 * 60 + 15);
    expect(horaManana("off")).toBeNull();
    expect(recibeCorreoManana(marco, undefined)).toBe(true);
    expect(recibeCorreoManana(miembro(9, { nivel: "direccion", horasJornada: 0 }), undefined)).toBe(true);
    expect(recibeCorreoManana(miembro(9, { horasJornada: 0 }), undefined)).toBe(false);
    expect(recibeCorreoManana(marco, "off")).toBe(false);
    // Antes de su horario (09:00): es lo que lee al llegar.
    expect(momentoRutina(marco, "manana", 4)).toBe(8 * 60);
    expect(momentoRutina(miembro(9, { nivel: "direccion" }), "manana", 4)).toBe(8 * 60);
  });

  it("ayer = día hábil anterior (el lunes, el viernes)", () => {
    expect(diaHabilAnterior("2026-12-10")).toBe("2026-12-09");
    expect(diaHabilAnterior("2026-12-07")).toBe("2026-12-04");
    expect(lunesDe("2026-12-10")).toBe("2026-12-07");
    expect(lunesDe("2026-12-07")).toBe("2026-12-07");
    expect(lunesDe("2026-12-13")).toBe("2026-12-07");
  });
});

describe("sus 5 tareas con folio", () => {
  it("vencidas primero (la más atrasada arriba), luego hoy, luego lo demás; máximo 5", () => {
    const ts = [
      tarea({ documentId: "futura", vencimiento: "2026-12-15" }),
      tarea({ documentId: "hoy" }),
      tarea({ documentId: "v1", vencimiento: "2026-12-09" }),
      tarea({ documentId: "v5", vencimiento: "2026-12-05" }),
      tarea({ documentId: "sinfecha", vencimiento: null }),
      tarea({ documentId: "otra-persona", responsableId: 3 }),
      tarea({ documentId: "hecha", estado: "hecha" }),
      tarea({ documentId: "hoy-urgente", prioridad: "urgente" }),
    ];
    expect(cincoTareas(marco, snap({ tareas: ts }), HOY).map((t) => t.documentId)).toEqual(["v5", "v1", "hoy-urgente", "hoy", "futura"]);
  });

  it("folio y tipo; el título libre solo sin caso y sin confidencial (C10)", () => {
    expect(textoTareaCorreo(tarea({ folio: "LYM-2026-000123", titulo: "Llamar a María López por sangrado", casoDocumentId: "c1" }), HOY)).toBe("LYM-2026-000123 · Seguimiento · vence hoy");
    expect(textoTareaCorreo(tarea({ titulo: "Nómina de diciembre", confidencial: true, tipo: "nomina" }), HOY)).toBe("Tarea confidencial · vence hoy");
    expect(textoTareaCorreo(tarea({ titulo: "Preparar brochure de hernia", tipo: "comercial", vencimiento: "2026-12-07" }), HOY)).toBe("Preparar brochure de hernia · vencida, 3 días de atraso");
    expect(textoTareaCorreo(tarea({ titulo: "x", vencimiento: null }), HOY)).toBe("x · sin fecha");
  });
});

describe("cómo le fue ayer", () => {
  it("tareas cerradas y registros por tipo", () => {
    const s = snap({
      tareas: [
        tarea({ estado: "hecha", completadaEn: "2026-12-09T18:00:00.000Z" }),
        tarea({ estado: "hecha", completadaEn: "2026-12-09T20:00:00.000Z" }),
        tarea({ estado: "hecha", completadaEn: "2026-12-08T18:00:00.000Z" }),
      ],
    });
    const regs = [reg(AYER, "prospecto", { cantidad: 3 }), reg(AYER, "mensajes", { cantidad: 12 }), reg(AYER, "prospecto", { autorId: 7 })];
    const a = comoTeFueAyer(marco, s, regs, AYER);
    expect(a).toMatchObject({ tareas: 2, registros: 2 });
    expect(textoAyer(a)).toBe("Ayer cerraste 2 tareas y dejaste 2 registros (12 registros de mensajes, 3 prospectos).");
    expect(textoAyer(comoTeFueAyer(marco, snap({}), [], AYER))).toMatch(/^Ayer no quedó nada registrado/);
  });
});

describe("meta semanal que sube poco a poco", () => {
  it("~10 % sobre el promedio de 4 semanas y al menos +1", () => {
    expect(metaSemanal([10, 10, 10, 10])).toBe(11);
    expect(metaSemanal([2, 3, 2, 3])).toBe(3);
    expect(metaSemanal([40, 40, 40, 40])).toBe(44);
    expect(metaSemanal([1, 0, 0, 0])).toBe(1);
    expect(metaSemanal([0, 0, 0, 0])).toBeNull();
    expect(metaSemanal([0, 0, 0, 0], 5)).toBe(5);
  });

  it("solo registros, seguimientos, prospectos y brochures; nunca indicación quirúrgica ni cirugías", () => {
    expect([...METRICAS]).toEqual(["registros", "seguimientos", "prospectos", "brochures"]);
    expect(METRICAS.some((x) => /cirug|indicaci|quir/i.test(x))).toBe(false);
  });

  it("con historial: lleva lo de esta semana hasta ayer; brochures solo los prospectos con brochure", () => {
    const regs: RegistroDia[] = [
      // 4 semanas anteriores: 2 prospectos por semana, 1 con brochure.
      ...[1, 2, 3, 4].flatMap((k) => {
        const d = new Date(`2026-12-08T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() - 7 * k);
        const dia = d.toISOString().slice(0, 10);
        return [reg(dia, "prospecto", { brochure: true }), reg(dia, "prospecto")];
      }),
      // Esta semana (lunes 7 a ayer 9): 1 prospecto con brochure.
      reg("2026-12-08", "prospecto", { brochure: true }),
      // Hoy no cuenta todavía.
      reg(HOY, "prospecto", { brochure: true }),
    ];
    const metas = metasDeLaSemana(marco, snap({}), regs, HOY);
    const por = Object.fromEntries(metas.map((x) => [x.metrica, x]));
    expect(por.prospectos).toMatchObject({ meta: 3, llevas: 1, semanaPasada: 2 });
    expect(por.brochures).toMatchObject({ meta: 2, llevas: 1, semanaPasada: 1 });
    expect(por.registros).toMatchObject({ meta: 3, llevas: 1 });
    // Seguimiento es su área: sin historial arranca en 1.
    expect(por.seguimientos).toMatchObject({ meta: 1, llevas: 0 });
  });

  it("sin el área ni historial, no se le pone esa meta", () => {
    const omar = miembro(3, { areas: ["cotizaciones"] });
    expect(metasDeLaSemana(omar, snap({}), [], HOY).map((x) => x.metrica)).toEqual(["registros"]);
  });
});

describe("el correo", () => {
  it("tareas con folio y botón, ayer, metas y el botón para entrar; sin títulos de caso", () => {
    const s = snap({
      tareas: [
        tarea({ folio: "LYM-2026-000123", casoDocumentId: "caso123", titulo: "Llamar a María López por sangrado" }),
        tarea({ titulo: "Nómina", confidencial: true, casoDocumentId: "caso9", folio: "LYM-2026-000009" }),
      ],
    });
    const r = correoManana(marco, s, [reg(AYER, "prospecto", { cantidad: 2, brochure: true })], HOY, AYER);
    expect(r.titulo).toBe("Tu día · 2026-12-10");
    expect(r.items.map((i) => i.texto)).toEqual(["LYM-2026-000123 · Seguimiento · vence hoy", "Tarea confidencial · vence hoy"]);
    // La confidencial no enlaza a su caso.
    expect(r.items[1].caso).toBeNull();
    const html = aHtml(r, "manana", "Marco");
    expect(html).toContain("Buenos días, Marco.");
    expect(html).toContain("/dashboard/operations/caso123");
    expect(html.match(/>Abrir</g)?.length).toBe(2);
    expect(html).toContain("Empezar");
    expect(html).toContain("/dashboard/asistente?ia=1&empezar=1");
    expect(html).toContain("Tu meta de la semana");
    expect(html).toContain("Ayer dejaste 1 registro (2 prospectos).");
    for (const cuerpo of [html, aTexto(r)]) {
      expect(cuerpo).not.toContain("María");
      expect(cuerpo).not.toContain("sangrado");
      expect(cuerpo).not.toContain("Nómina");
      expect(cuerpo).not.toMatch(/cirug|indicaci/i);
    }
  });

  it("sin tareas lo dice y sigue mandando ayer y metas", () => {
    const r = correoManana(marco, snap({}), [], HOY, AYER);
    expect(r.items).toEqual([]);
    expect(aHtml(r, "manana", null)).toContain("Hoy no tienes tareas abiertas en el sistema.");
  });
});

describe("dirección en el correo de las 8:00", () => {
  it("lleva las decisiones que le esperan y, si hay, a cuántos pedirles algo", async () => {
    const { textosLider } = await import("../../../../src/api/operacion/utils/manana.ts");
    expect(textosLider({ decisiones: 2, quePedir: 3 })).toEqual(["Te esperan 2 decisiones del equipo.", "Esta semana hay algo que pedirle a 3 personas: al empezar te dejo su WhatsApp listo."]);
    expect(textosLider({ decisiones: 0, quePedir: null })).toEqual(["Nadie espera una decisión tuya hoy."]);
  });
});
