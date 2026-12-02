/**
 * Prueba 22 — "¿Qué decido hoy?" contra Strapi local (semilla de fase 2), sin
 * modelo.
 *
 * Antes, lo que le escalaban a alguien llegaba al panel en una lista aparte y
 * mis_pendientes no la leía: dirección preguntaba "¿qué decido?" y el
 * asistente contestaba que no había nada. Se comprueba:
 *   - mis_pendientes trae los escalados y, para dirección, las decisiones ya
 *     ordenadas con quién espera; los demás perfiles no reciben decisiones;
 *   - dirección médica recibe el día a día (la cirugía de G01 en 2 días) y
 *     dirección no;
 *   - responder_decision cierra la tarea con la decisión, la anota en la
 *     bitácora del caso y prepara el WhatsApp para quien preguntó; no sirve
 *     para tareas que no se escalaron ni dos veces para la misma.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, semilla, SECRETO, STRAPI_URL } from "../ayuda.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";
import { AlmacenPropuestas } from "../../src/servicios/propuestas.ts";
import { escalar, misPendientes } from "../../src/servicios/operacion.ts";
import { crearTarea, responderDecision } from "../../src/servicios/tareas.ts";

let f: any;
const conFase2 = Boolean((semilla() as any).fase2);
const jwt = (u: string) => f.equipo[u].jwt as string;
const ctx = (u: string) =>
  ({
    usuario: { id: f.equipo[u].id, documentId: f.equipo[u].documentId, nombre: f.equipo[u].nombre },
    strapi: new ClienteStrapi(STRAPI_URL, jwt(u)),
    secretoPropuestas: SECRETO,
    almacen: new AlmacenPropuestas(),
    aprobadas: new Set<string>(),
    emitidas: [],
    ahora: () => new Date(),
  }) as any;

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!conFase2)("22 — ¿Qué decido hoy?", () => {
  let tareaPlan: string;

  it("lo que le escalan a dirección llega a mis_pendientes con quién espera", async () => {
    const r = await escalar(ctx("seguimiento"), { tipo: "direccion", caso: f.casos.G04, motivo: "El paciente pide pagar la cirugía en 3 mensualidades (prueba 22)." });
    tareaPlan = r.tarea;
    const p = await misPendientes(ctx("direccion"));
    const esc = p.escalados.find((t: any) => t.documentId === tareaPlan);
    expect(esc).toMatchObject({ tipo: "decision_direccion", origen: "escalamiento", folio: "LYM-TEST-G04" });
    expect(esc.paciente).toBeTruthy();
    const d = p.decisiones!.items.find((i: any) => i.tarea === tareaPlan);
    expect(d).toMatchObject({ clase: "pregunta", folio: "LYM-TEST-G04", que: "El paciente pide pagar la cirugía en 3 mensualidades (prueba 22).", clinica: false });
    expect(d.espera).toMatch(/Mario/);
    expect(d.avisarA).toMatch(/Mario/);
    expect(d.datos).toContain("Cotización ya presentada al paciente");
    // Con dirección médica en el equipo, el día a día no le llega a dirección.
    expect(p.decisiones!.porClase).toMatchObject({ cirugia: 0, bloqueo: 0, atraso: 0, aprobar: 0 });
    expect(typeof p.confidenciales).toBe("number");
  });

  it("dirección médica recibe el día a día; un perfil operativo no recibe decisiones", async () => {
    const dra = await misPendientes(ctx("direccionmedica"));
    expect(dra.decisiones!.items.some((i: any) => i.folio === "LYM-TEST-G01" && ["cirugia", "pregunta"].includes(i.clase))).toBe(true);
    expect(dra.decisiones!.porClase).toMatchObject({ proyecto: 0, digital: 0 });
    const mario = await misPendientes(ctx("seguimiento"));
    expect(mario.decisiones).toBeNull();
  });

  it("responder_decision cierra, anota en el caso y deja el WhatsApp para quien preguntó", async () => {
    const c = ctx("direccion");
    const r = await responderDecision(c, { tarea: tareaPlan, decision: "Sí: 50 % de anticipo y el resto en 2 pagos antes de la cirugía." });
    expect(r).toMatchObject({ nota: true, tarea: { estado: "hecha" } });
    expect(r.avisoA).toMatch(/Mario/);
    const tarjeta = c.tarjetas.find((t: any) => t.id === `D-${tareaPlan}`);
    expect(tarjeta).toMatchObject({ tipo: "aviso_tarea", folio: "LYM-TEST-G04" });
    expect(tarjeta.texto).toMatch(/^Hola Mario, sobre .+ \(LYM-TEST-G04\): Sí: 50 % de anticipo/);
    expect(tarjeta.enlace).toMatch(/^https:\/\/wa\.me\/\d*6560000102\?text=/);

    const t = (await api(jwt("direccion"), "GET", `/tareas?responsable=yo&estado=hecha&pageSize=100`)).json.data.find((x: any) => x.documentId === tareaPlan);
    expect(t.evidencia).toBe("Decisión: Sí: 50 % de anticipo y el resto en 2 pagos antes de la cirugía.");
    const bitacora = (await api(jwt("direccion"), "GET", `/actividades?caso=${f.casos.G04}&pageSize=100`)).json.data;
    expect(bitacora.some((a: any) => a.tipo === "nota" && /^Decisión sobre "El paciente pide pagar/.test(a.texto))).toBe(true);

    // Ya no está abierta: no se responde dos veces.
    await expect(responderDecision(ctx("direccion"), { tarea: tareaPlan, decision: "Otra vez" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("no sirve para cerrar una tarea que nadie escaló", async () => {
    const propia = await crearTarea(ctx("direccion"), { titulo: "Revisar presupuesto de anuncios (prueba 22)", responsable: "yo", tipo: "administracion_apoyo" });
    await expect(responderDecision(ctx("direccion"), { tarea: propia.tarea.documentId, decision: "Listo" })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
