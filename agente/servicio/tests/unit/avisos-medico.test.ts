/** Agente proactivo del médico (28-dic-2026): reglas puras de avisos, interruptor y confirmaciones. */
import { describe, expect, it } from "vitest";
import {
  MAX_AVISOS_DIA,
  cirugiaCercana,
  estadoCritico,
  huella,
  interruptorActivo,
  leerRespuesta,
  limpiarConfirmaciones,
  nuevosDeHoy,
  opKeyAviso,
  seguimientoTarea,
  visibles,
  type AvisoGuardado,
  type Candidato,
} from "../../../../src/api/entrega/utils/avisos-medico.ts";

const hoy = "2026-12-28";
const cand = (clave: string, extra: Partial<Candidato> = {}): Candidato => ({
  clave,
  caso: "c",
  folio: null,
  paciente: "P",
  texto: clave,
  detalle: "",
  preparado: "",
  accion: { tipo: "abrir" },
  href: "/",
  cirugia: null,
  prioridad: 2,
  ...extra,
});
const guardado = (opKey: string, extra: Partial<AvisoGuardado> = {}): AvisoGuardado => ({ documentId: opKey, opKey, fecha: hoy, estado: "propuesto", pospuestoHasta: null, respondidaEn: null, contenido: {}, tarea: null, ...extra });

describe("interruptor por médico", () => {
  it("apagado sin variable o sin el slug; insensible a mayúsculas y espacios", () => {
    expect(interruptorActivo("dr-a", undefined)).toBe(false);
    expect(interruptorActivo("dr-a", "")).toBe(false);
    expect(interruptorActivo(null, "dr-a")).toBe(false);
    expect(interruptorActivo("dr-a", "dr-b")).toBe(false);
    expect(interruptorActivo("dr-a", " dr-b , DR-A ")).toBe(true);
  });
});

describe("máximo 3 al día y orden", () => {
  it("cuenta los creados hoy y nunca repite una clave", () => {
    const c = ["a", "b", "c", "d", "e"].map((k) => cand(k));
    expect(nuevosDeHoy(c, [], "doc", hoy)).toHaveLength(MAX_AVISOS_DIA);
    const ya = [guardado(opKeyAviso("doc", "a")), guardado(opKeyAviso("doc", "b"))];
    const n = nuevosDeHoy(c, ya, "doc", hoy);
    expect(n.map((x) => x.clave)).toEqual(["c"]);
    // De ayer no cuentan para el cupo, pero su clave sigue sin repetirse.
    const ayer = ya.map((g) => ({ ...g, fecha: "2026-12-27" }));
    expect(nuevosDeHoy(c, ayer, "doc", hoy).map((x) => x.clave)).toEqual(["c", "d", "e"]);
  });
  it("primero la prioridad, luego la cirugía más próxima", () => {
    const c = [cand("sin-fecha"), cand("en-10", { cirugia: "2027-01-07" }), cand("urgente", { cirugia: "2026-12-30", prioridad: 3 }), cand("en-3", { cirugia: "2026-12-31" })];
    expect(nuevosDeHoy(c, [], "doc", hoy).map((x) => x.clave)).toEqual(["urgente", "en-3", "en-10"]);
  });
  it("visibles: máx. 3, lo terminado primero, sin pospuestos ni cerrados", () => {
    const l = [
      guardado("1", { estado: "en_curso" }),
      guardado("2", { estado: "terminado" }),
      guardado("3"),
      guardado("4", { estado: "ahora_no", pospuestoHasta: "2026-12-29" }),
      guardado("5", { respondidaEn: "2026-12-28T10:00:00Z" }),
      guardado("6", { estado: "ahora_no", pospuestoHasta: hoy }),
    ];
    expect(visibles(l, hoy).map((g) => g.documentId)).toEqual(["2", "3", "6"]);
  });
});

describe("lo urgente sale aunque ya haya 3", () => {
  it("con el cupo del día lleno, el urgente se crea igual y no gasta cupo", () => {
    const ya = ["a", "b", "c"].map((k) => guardado(opKeyAviso("doc", k)));
    const c = [cand("normal"), cand("urg", { urgente: true, prioridad: 3, cirugia: "2026-12-29" })];
    expect(nuevosDeHoy(c, ya, "doc", hoy).map((x) => x.clave)).toEqual(["urg"]);
    // Un urgente creado hoy no le quita lugar a los normales.
    const conUrg = [guardado(opKeyAviso("doc", "u0"), { contenido: { urgente: true } }), ...ya.slice(0, 2)];
    expect(nuevosDeHoy([cand("normal")], conUrg, "doc", hoy).map((x) => x.clave)).toEqual(["normal"]);
    // Nunca dos veces la misma clave, urgente o no.
    expect(nuevosDeHoy([cand("urg", { urgente: true })], [guardado(opKeyAviso("doc", "urg"))], "doc", hoy)).toEqual([]);
  });
  it("visibles: 3 normales más el urgente por decidir, el urgente primero", () => {
    const l = [guardado("1", { estado: "terminado" }), guardado("2"), guardado("3"), guardado("4"), guardado("u", { contenido: { urgente: true } })];
    expect(visibles(l, hoy).map((g) => g.documentId)).toEqual(["u", "1", "2", "3"]);
    // Ya respondido (en curso) deja de saltarse el tope.
    const enCurso = l.map((g) => (g.documentId === "u" ? { ...g, estado: "en_curso" as const } : g));
    expect(visibles(enCurso, hoy)).toHaveLength(3);
  });
});

describe("«Ahora no» y cirugía a 72 h", () => {
  it("hoy, mañana, pasado y a 3 días cuentan; a 4 días o ya pasada, no", () => {
    expect(cirugiaCercana("2026-12-28", hoy)).toBe(true);
    expect(cirugiaCercana("2026-12-31", hoy)).toBe(true);
    expect(cirugiaCercana("2027-01-01", hoy)).toBe(false);
    expect(cirugiaCercana("2026-12-27", hoy)).toBe(false);
    expect(cirugiaCercana(null, hoy)).toBe(false);
  });
});

describe("respuesta del médico", () => {
  it("valida acción, fecha y quién", () => {
    expect(leerRespuesta({ accion: "si" }, hoy)).toEqual({ accion: "si", fecha: null, quien: null });
    expect(leerRespuesta({ accion: "x" }, hoy)).toHaveProperty("error");
    expect(leerRespuesta({ accion: "cambiar" }, hoy)).toHaveProperty("error");
    expect(leerRespuesta({ accion: "cambiar", fecha: "2026-12-27" }, hoy)).toHaveProperty("error");
    expect(leerRespuesta({ accion: "cambiar", fecha: "2027-03-30" }, hoy)).toHaveProperty("error");
    expect(leerRespuesta({ accion: "cambiar", fecha: "2026-13-01" }, hoy)).toHaveProperty("error");
    expect(leerRespuesta({ accion: "cambiar", quien: "jefe" }, hoy)).toHaveProperty("error");
    expect(leerRespuesta({ accion: "cambiar", quien: "asistente" }, hoy)).toEqual({ accion: "cambiar", fecha: null, quien: "asistente" });
  });
});

describe("«Va retrasado»", () => {
  const t = { documentId: "t", estado: "pendiente", vencimiento: "2026-12-30", fechaCompromiso: null, responsable: "Olga" };
  it("en curso, retrasado con y sin nueva fecha, resuelto", () => {
    expect(seguimientoTarea(t, hoy)).toMatchObject({ texto: "Lo lleva Olga · para el 30 dic", retrasado: false });
    expect(seguimientoTarea({ ...t, vencimiento: "2026-12-27" }, hoy)).toMatchObject({ retrasado: true, nuevaFecha: null, texto: "Va retrasado · Lymbika ya lo está atendiendo" });
    expect(seguimientoTarea({ ...t, vencimiento: "2026-12-27", fechaCompromiso: "2026-12-31" }, hoy)).toMatchObject({ retrasado: true, nuevaFecha: "2026-12-31", texto: "Va retrasado · nueva fecha 31 dic" });
    expect(seguimientoTarea({ ...t, estado: "hecha" }, hoy)).toMatchObject({ texto: "Resuelto" });
    expect(seguimientoTarea(null, hoy)).toBeNull();
  });
});

describe("confirmaciones clínicas", () => {
  const conf = (v: string) => ({ huella: huella(v), por: 1, nombre: "Dr.", en: "2026-12-28T10:00:00Z" });
  it("vacío es «Falta»; «Ninguna» es un valor que se confirma; cambiar el valor pide confirmar otra vez", () => {
    expect(estadoCritico("", null)).toBe("falta");
    expect(estadoCritico("  ", conf(""))).toBe("falta");
    expect(estadoCritico("Ninguna", null)).toBe("por_confirmar");
    expect(estadoCritico("Ninguna", conf("ninguna"))).toBe("confirmado");
    expect(estadoCritico("Penicilina", conf("Ninguna"))).toBe("por_confirmar");
    // Acentos, mayúsculas y espacios no cambian el valor.
    expect(estadoCritico("  Izquierdo ", conf("izquierdo"))).toBe("confirmado");
  });
  it("limpiarConfirmaciones borra solo las que cambiaron", () => {
    const previas = { lado: conf("derecho"), alergias: conf("ninguna") };
    const r = limpiarConfirmaciones(previas, { lado: "izquierdo", alergias: "Ninguna" });
    expect(Object.keys(r)).toEqual(["alergias"]);
    expect(limpiarConfirmaciones(null, { lado: "x" })).toEqual({});
  });
});

describe("fecha para conseguir un requisito", async () => {
  const { fechaObjetivo } = await import("../../../../src/api/entrega/controllers/aviso-medico.ts");
  it("2 días, pero nunca el día de la cirugía", () => {
    expect(fechaObjetivo(null, hoy)).toBe("2026-12-30");
    expect(fechaObjetivo("2027-01-10", hoy)).toBe("2026-12-30");
    expect(fechaObjetivo("2026-12-30", hoy)).toBe("2026-12-29");
    expect(fechaObjetivo("2026-12-29", hoy)).toBe(hoy);
    expect(fechaObjetivo("2026-12-28", hoy)).toBe(hoy);
  });
});
