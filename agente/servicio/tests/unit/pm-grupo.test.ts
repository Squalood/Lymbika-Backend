/**
 * PM del grupo: interpretación de respuestas y horario (servicio) y reglas
 * puras de Strapi (operacion/utils/pm-grupo.ts). Datos sintéticos.
 */
import { describe, expect, it } from "vitest";
import { interpretarRespuesta, leerHorasPm, momentoQueToca, pasadaPm } from "../../src/grupo/pm.ts";
import { leerConfigGrupo } from "../../src/grupo/config.ts";
import {
  actualizarLista,
  marcador,
  pendientesDe,
  tareasDesde,
  racha,
  resolverRespuesta,
  sinReporte,
  textoAcuse,
  textoCierre,
  textoPm,
  type Lista,
  textoMensajeDirecto,
} from "../../../../src/api/operacion/utils/pm-grupo.ts";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import type { CasoOp, Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";

const HOY = "2026-12-16"; // miércoles
const AHORA = new Date("2026-12-16T19:30:00.000Z"); // 12:30 en Juárez
const HABILES = [1, 2, 3, 4, 5];

const miembro = (id: number, nombre: string, extra: Partial<Miembro> = {}): Miembro => ({
  id, documentId: `u${id}`, nombre, email: null, horasJornada: 8, inicio: "09:00", fin: "17:00", bloque: false, areas: [], nivel: "operativo", veConfidencial: false, whatsapp: `656000000${id}`, ...extra,
});
const vale = miembro(1, "Valeshka Prueba");
const marco = miembro(2, "Marco Prueba");

let n = 0;
const tarea = (extra: Partial<TareaOp> = {}): TareaOp => {
  n++;
  return {
    documentId: `t${n}`, titulo: `Tarea ${n}`, estado: "pendiente", tipo: "seguimiento", confidencial: false, prioridad: "normal", vencimiento: HOY, minutos: 10,
    responsableId: 1, sugeridoId: null, aceptacion: "aceptada", evidencia: null, completadaEn: null, bloqueadaDesde: null, iniciadaEn: null, origen: "manual",
    opKey: null, casoDocumentId: null, folio: null, createdAt: "2026-12-15T15:00:00.000Z", ...extra,
  };
};
const foto = (tareas: TareaOp[]): Snapshot => ({ casos: [], tareas, estudios: [], actividades: [], entregasHoy: [], facturas: [] });

describe("interpretarRespuesta", () => {
  it.each([
    ["1 hecho", [1], "hecho", ""],
    ["1, 2 y 3 listo", [1, 2, 3], "hecho", ""],
    ["#2 no contesta", [2], "no_contesta", ""],
    ["4 No Contestó todavía", [4], "no_contesta", "todavía"],
    ["3 bloqueado porque falta el estudio", [3], "bloqueado", "falta el estudio"],
    ["3 bloqueada: espera al médico", [3], "bloqueado", "espera al médico"],
    ["2 en curso", [2], "en_curso", ""],
    ["1 ya quedó, le mandé la cotización", [1], "hecho", "le mandé la cotización"],
    ["2 listo, ya quedó", [2], "hecho", "ya quedó"],
    ["2 bloqueado ya que no hay agenda", [2], "bloqueado", "no hay agenda"],
  ])("«%s»", (texto, numeros, accion, nota) => {
    expect(interpretarRespuesta(texto)).toEqual({ numeros, accion, nota });
  });
  it.each(["hecho", "confirmo 1", "LYM-2026-000123 pide cita", "mañana a las 3 hecho", "1", "12 pacientes hoy", "2 personas preguntaron"])("no es respuesta: «%s»", (texto) => {
    expect(interpretarRespuesta(texto)).toBeNull();
  });
});

describe("horario", () => {
  it("horas por defecto y validación", () => {
    expect(leerHorasPm(null)).toEqual({ manana: 540, mediodia: 750, tarde: 990, cierre: 1080 });
    expect(leerHorasPm("08:30,12:00,16:00,18:30")).toEqual({ manana: 510, mediodia: 720, tarde: 960, cierre: 1110 });
    expect(leerHorasPm("12:00,09:00,16:00,18:30")).toEqual(leerHorasPm(null)); // fuera de orden
  });
  it("qué momento toca, solo en días hábiles", () => {
    const pm = { activo: true, horas: leerHorasPm(null), dias: HABILES };
    expect(momentoQueToca(pm, new Date("2026-12-16T16:05:00Z"))).toBe("manana"); // 9:05
    expect(momentoQueToca(pm, AHORA)).toBe("mediodia");
    expect(momentoQueToca(pm, new Date("2026-12-17T01:10:00Z"))).toBe("cierre"); // 18:10
    expect(momentoQueToca(pm, new Date("2026-12-16T15:00:00Z"))).toBeNull(); // 8:00
    expect(momentoQueToca(pm, new Date("2026-12-19T16:05:00Z"))).toBeNull(); // sábado
  });
  it("GRUPO_PM=1 lo enciende; sin ella, apagado", () => {
    const env = { WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v", GRUPO_WHATSAPP_CLAVE: "x".repeat(40) };
    expect(leerConfigGrupo(env)!.pm).toBeNull();
    expect(leerConfigGrupo({ ...env, GRUPO_PM: "1" })!.pm?.activo).toBe(true);
  });
  it("pasada: publica y marca; si Meta falla, no marca", async () => {
    const config = { ...leerConfigGrupo({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v", GRUPO_WHATSAPP_CLAVE: "x".repeat(40), WHATSAPP_GRUPO_ID: "G", GRUPO_PM: "1" })! };
    const marcados: string[] = [];
    const strapi = { pm: async () => ({ fecha: HOY, yaEnviado: false, texto: "hola" }), pmEnviado: async (m: string) => void marcados.push(m) };
    expect(await pasadaPm(config, strapi, async () => "wamid.1", AHORA)).toEqual({ momento: "mediodia", resultado: "enviado" });
    expect(marcados).toEqual(["mediodia"]);
    await expect(pasadaPm(config, strapi, async () => null, AHORA)).rejects.toThrow();
    expect(marcados).toEqual(["mediodia"]);
  });
});

describe("listas y textos (Strapi)", () => {
  it("los números de la mañana no cambian; lo nuevo va al final", () => {
    const a = tarea({ vencimiento: "2026-12-14" });
    const b = tarea();
    const l1 = actualizarLista(null, vale, foto([b, a]), HOY);
    expect(l1.items.map((i) => [i.n, i.tarea])).toEqual([[1, a.documentId], [2, b.documentId]]); // la más atrasada primero
    const c = tarea({ vencimiento: "2026-12-10" });
    const l2 = actualizarLista(l1, vale, foto([a, b, c]), HOY);
    expect(l2.items.map((i) => [i.n, i.tarea])).toEqual([[1, a.documentId], [2, b.documentId], [3, c.documentId]]);
  });
  it("en el grupo: folio y nombre de pila; lo confidencial y lo clínico sin detalle; sin lo ya cerrado", () => {
    const t1 = tarea({ titulo: "Confirmar cita de LYM-T-01", folio: "LYM-T-01", casoDocumentId: "c1" });
    const t2 = tarea({ titulo: "Pagar honorarios del Dr. X", confidencial: true });
    const t3 = tarea({ titulo: "Revisar resonancia lumbar", tipo: "revision_estudio" });
    const t4 = tarea({ titulo: "Ya cerrada", estado: "hecha" });
    const s = foto([t1, t2, t3, t4]);
    const lista: Lista = { items: [t1, t2, t3, t4].map((t, i) => ({ n: i + 1, tarea: t.documentId, preguntadoEn: null, respondidoEn: null, respuesta: null })) };
    const texto = textoPm("mediodia", [{ m: vale, lista }], s, new Map([["c1", "Ana"]]))!;
    expect(texto).toContain("*Valeshka*, ¿cómo van?");
    expect(texto).toContain("1) LYM-T-01 Ana: Confirmar cita de");
    expect(texto).toContain("2) pendiente confidencial");
    expect(texto).toContain("3) pendiente clínico (ver panel)");
    expect(texto).not.toMatch(/honorarios|resonancia|Ya cerrada/);
  });
  it("sin nada abierto: en la mañana se pide el plan; en las revisiones no hay mensaje", () => {
    const t = textoPm("manana", [{ m: vale, lista: { items: [] } }], foto([]), new Map())!;
    expect(t).toMatch(/^Buenos días, equipo\.\n\n¿Qué 3 cosas sacan hoy\?/);
    expect(t).toMatch(/Sin lista todavía: Valeshka\./);
    expect(t).not.toMatch(/«1 hecho»/);
    expect(textoPm("mediodia", [{ m: vale, lista: { items: [] } }], foto([]), new Map())).toBeNull();
    expect(textoPm("manana", [], foto([]), new Map())).toBeNull();
  });
  it("sin reporte en 2 h → aviso; si contestó después de la pregunta, no", () => {
    const t = tarea();
    const preguntado = "2026-12-16T16:00:00.000Z"; // 9:00
    const lista = (respondidoEn: string | null): Lista => ({ items: [{ n: 1, tarea: t.documentId, preguntadoEn: preguntado, respondidoEn, respuesta: null }] });
    expect(sinReporte([{ m: vale, lista: lista(null) }], foto([t]), AHORA)).toMatchObject([{ total: 1, desde: preguntado }]);
    expect(sinReporte([{ m: vale, lista: lista("2026-12-16T17:00:00.000Z") }], foto([t]), AHORA)).toEqual([]);
    expect(sinReporte([{ m: vale, lista: lista(null) }], foto([t]), new Date("2026-12-16T17:30:00Z"))).toEqual([]); // solo 1.5 h
  });
});

describe("respuestas (Strapi)", () => {
  const t = tarea({ casoDocumentId: "c9", titulo: "Llamar a la paciente" });
  const ajena = tarea({ responsableId: 2 });
  const decision = tarea({ tipo: "decision_direccion" });
  const s = foto([t, ajena, decision]);
  const lista: Lista = { items: [t, ajena, decision].map((x, i) => ({ n: i + 1, tarea: x.documentId, preguntadoEn: null, respondidoEn: null, respuesta: null })) };
  const r = (num: number, accion: any, nota = "") => resolverRespuesta(num, accion, nota, lista, s, vale, AHORA);

  it("hecho cierra con evidencia; en curso marca inicio", () => {
    expect(r(1, "hecho", "le escribí")).toMatchObject({ ok: true, cambio: { datos: { estado: "hecha", evidencia: "Reportado en el grupo: le escribí" } } });
    expect(r(1, "en_curso").cambio?.datos).toMatchObject({ estado: "en_curso" });
  });
  it("no contesta pasa al siguiente día y queda en la bitácora", () => {
    expect(r(1, "no_contesta")).toMatchObject({ ok: true, cambio: { datos: { vencimiento: "2026-12-17" }, bitacora: "Intento de contacto sin respuesta (reportado en el grupo)" } });
  });
  it("bloqueado pide el motivo", () => {
    expect(r(1, "bloqueado")).toMatchObject({ ok: false });
    expect(r(1, "bloqueado", "falta el estudio").cambio?.datos).toMatchObject({ estado: "bloqueada", motivo: "falta el estudio" });
  });
  it("solo lo suyo; las decisiones no se cierran desde el grupo; número inexistente", () => {
    expect(r(2, "hecho").motivo).toBe("el 2 ya no es tuyo");
    expect(r(3, "hecho").motivo).toMatch(/decisión/);
    expect(r(7, "hecho").motivo).toBe("no tienes un 7 en tu lista de hoy");
  });
  it("acuse corto", () => {
    expect(textoAcuse("Vale", [{ n: 1, ok: true }], 2)).toBe("Vale, anotado 1 ✅. Te quedan 2 para hoy.");
    expect(textoAcuse("Vale", [{ n: 1, ok: true }, { n: 2, ok: false, motivo: "el 2 ya no es tuyo" }], 0)).toBe("Vale, anotado 1 ✅. Terminaste lo de hoy. 👏\nVale, el 2 ya no es tuyo.");
  });
});

describe("marcador (Strapi)", () => {
  const hecha = (vencimiento: string, completadaEn: string, responsableId = 1) => tarea({ estado: "hecha", vencimiento, completadaEn, responsableId });
  it("racha: días hábiles seguidos cerrando todo lo de su día; el fin de semana no corta", () => {
    const s = foto([
      hecha("2026-12-16", "2026-12-16T18:00:00Z"),
      hecha("2026-12-15", "2026-12-15T18:00:00Z"),
      hecha("2026-12-12", "2026-12-12T18:00:00Z"), // sábado: no cuenta
      hecha("2026-12-11", "2026-12-11T18:00:00Z"), // viernes
      hecha("2026-12-10", "2026-12-11T18:00:00Z"), // jueves: la cerró tarde → corta
    ]);
    expect(racha(vale, s, HOY, HABILES)).toBe(3);
  });
  it("texto del cierre: total, a tiempo, por persona, rachas y reconocimiento", () => {
    const s = foto([
      hecha("2026-12-16", "2026-12-16T18:00:00Z"),
      hecha("2026-12-16", "2026-12-16T19:00:00Z"),
      hecha("2026-12-14", "2026-12-16T20:00:00Z"), // atrasada
      hecha("2026-12-15", "2026-12-15T18:00:00Z"),
      tarea({ responsableId: 2 }),
    ]);
    const texto = textoCierre(marcador(s, [vale, marco], HOY, HABILES))!;
    expect(texto).toMatch(/^Cierre del día: el equipo cerró \*3\* pendientes \(2 a tiempo\)\./);
    expect(texto).toContain("• Valeshka: 3 cerradas");
    expect(texto).toContain("• Marco: 0 cerradas, 1 pasa a mañana");
    expect(texto).toContain("Gracias, Valeshka: hoy fuiste quien más cerró.");
    expect(texto).not.toContain("Sin plan ni cierres");
  });

  it("cierre: nombra a quien no tuvo plan ni cerró nada", () => {
    const omar = miembro(3, "Omar Prueba");
    const texto = textoCierre(marcador(foto([tarea({ responsableId: 2 })]), [marco, omar], HOY, HABILES))!;
    expect(texto).toContain("Sin plan ni cierres hoy: Omar. Mañana a las 9:00 manden su «hoy: …».");
  });
});

describe("corte y orden (Strapi)", () => {
  it("TAREAS_DESDE: solo fechas válidas", () => {
    expect(tareasDesde("2026-12-14")).toBe("2026-12-14");
    expect(tareasDesde("")).toBeNull();
    expect(tareasDesde("14/12/2026")).toBeNull();
  });
  it("las tareas creadas antes del corte no entran", () => {
    const vieja = tarea({ createdAt: "2026-11-20T15:00:00.000Z", vencimiento: "2026-11-21" });
    const nueva = tarea({ createdAt: "2026-12-15T15:00:00.000Z" });
    expect(pendientesDe(vale, foto([vieja, nueva]), HOY, "2026-12-14").map((t) => t.documentId)).toEqual([nueva.documentId]);
    expect(pendientesDe(vale, foto([vieja, nueva]), HOY, null)).toHaveLength(2);
  });
  it("orden: pacientes, prospectos, construir empresa y lo demás, con títulos", () => {
    const caso = (documentId: string, extra: Partial<CasoOp>) => ({ documentId, abierto: true, estado: "in_coordination", surgeryIndicated: null, intent: null, ...extra }) as CasoOp;
    const otros = tarea({ titulo: "Ordenar archivo", tipo: "administracion" });
    const construir = tarea({ titulo: "Visitar al Dr. Aliado", origen: "planeador", tipo: "comercial" });
    const prospecto = tarea({ titulo: "Enviar cotización", casoDocumentId: "cp", folio: "LYM-P" });
    const paciente = tarea({ titulo: "Confirmar cita", casoDocumentId: "cq", folio: "LYM-Q" });
    const s: Snapshot = { ...foto([otros, construir, prospecto, paciente]), casos: [caso("cp", { intent: "cost" }), caso("cq", { estado: "scheduled" })] };
    const orden = pendientesDe(vale, s, HOY, null).map((t) => t.titulo);
    expect(orden).toEqual(["Confirmar cita", "Enviar cotización", "Visitar al Dr. Aliado", "Ordenar archivo"]);
    const lista = actualizarLista(null, vale, s, HOY);
    const texto = textoPm("manana", [{ m: vale, lista }], s, new Map())!;
    expect(texto).toContain("*Valeshka*\n_Pacientes_\n1) LYM-Q: Confirmar cita\n_Prospectos_\n2) LYM-P: Enviar cotización\n_Construir empresa_\n3) Visitar al Dr. Aliado\n_Otros pendientes_\n4) Ordenar archivo");
  });
});

describe("mensaje directo del día (sin grupo)", () => {
  const base = { rutina: false, atraso: 0, venceHoy: false, desde: "2026-12-19", motivo: null, bloqueada: false };
  it("fluido y corto: máximo 3, lo atrasado primero, un párrafo por cosa y el resto queda en la lista", () => {
    const t = textoMensajeDirecto("Marco", [
      { ...base, n: 1, titulo: "Cotizar a proveedor de gasas", desde: "2026-12-15" },
      { ...base, n: 2, titulo: "LYM-2026-000102 Ana: Confirmar cita", venceHoy: true },
      { ...base, n: 3, titulo: "Enviar PNOs a regulatorio", atraso: 3, motivo: "Requisito del aviso de funcionamiento" },
      { ...base, n: 4, titulo: "Ordenar archivo" },
      { ...base, n: 5, titulo: "Importar los chats de WhatsApp del día", rutina: true },
    ], "2026-12-19");
    expect(t).toMatch(/^Buenos días Marco 👋\n\nHoy te tocan estas:\n\n\*3\.\* Enviar PNOs a regulatorio\n_lleva 3 días atrasado_\n\n\*2\.\* LYM-2026-000102 Ana: Confirmar cita\n_vence hoy_\n\n\*1\.\* Cotizar a proveedor de gasas\n_abierto desde el 15\/12_/);
    expect(t).toContain("Tienes 1 más en tu lista");
    expect(t).toContain("Lo atrasado tiene que quedar hoy, sin falta.");
    expect(t).toContain("Y no se te pase tu captura del día.");
    expect(t).toMatch(/Contéstame «3 listo» o dime qué te falta\.$/);
    expect(t).not.toContain("Ordenar archivo");
    expect(t).not.toContain("Para:");
  });
  it("sin pendientes pide su plan", () => {
    expect(textoMensajeDirecto("Liz", [], "2026-12-19")).toMatch(/no tienes pendientes[\s\S]*«hoy: …»/);
  });
});
