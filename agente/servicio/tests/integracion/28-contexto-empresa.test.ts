/**
 * Prueba 28 — Contexto de empresa (datos sintéticos):
 *
 * - solo dirección lo ve y lo edita; cada guardado es una versión nueva y la
 *   anterior queda «reemplazada» (no se borra);
 * - la bitácora de Configuración registra quién y qué secciones, sin el texto;
 * - el asistente lo recibe como fuente (en vez del V3) y quien no ve lo
 *   confidencial no recibe las secciones confidenciales.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { api, exigirStrapi, herramientaMcp, salidaHerramienta, semilla, SECRETO, STRAPI_URL, almacenCompartido } from "../ayuda.ts";
import { ClienteStrapi } from "../../src/strapi/cliente.ts";
import type { Contexto } from "../../src/contexto.ts";

let f: any;
const jwt = (u: string) => f.equipo[u].jwt as string;
const marca = Date.now().toString(36).replace(/\d/g, (d) => "abcdefghij"[Number(d)]);
const secciones = (extra = "") => [
  { clave: "rumbo", texto: `- Crecer la red de médicos generales a 40 este trimestre ${marca}${extra}\n- Abrir dos clínicas digitales`, confidencial: false },
  { clave: "compromisos", texto: `- Página de la clínica digital de ortopedia · responsable Vera · 2026-12-19`, confidencial: false },
  { clave: "quien", texto: "Vera lleva agenda; Olga cotizaciones.", confidencial: false },
  { clave: "reglas", texto: `Inversión en campañas tope mensual sintético ${marca}`, confidencial: true },
];
const ctxDe = (u: string): Contexto => {
  const m = f.equipo[u];
  return { usuario: { id: m.id, documentId: m.documentId, nombre: m.nombre }, strapi: new ClienteStrapi(STRAPI_URL, m.jwt), secretoPropuestas: SECRETO, almacen: almacenCompartido, aprobadas: new Set(), emitidas: [], ahora: () => new Date() };
};

beforeAll(async () => {
  await exigirStrapi();
  f = (semilla() as any).fase2;
});

describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 28: contexto de empresa", () => {
  let version = 0;

  it("solo dirección lo ve y lo edita", async () => {
    for (const u of ["agenda", "control", "datos"]) {
      expect((await api(jwt(u), "GET", "/contexto-empresa")).status, u).toBe(403);
      expect((await api(jwt(u), "PUT", "/contexto-empresa", { data: { secciones: secciones() } })).status, u).toBe(403);
    }
    expect((await api(jwt("direccion"), "PUT", "/contexto-empresa", { data: { secciones: [{ clave: "otra", texto: "x" }] } })).status).toBe(400);
    expect((await api(jwt("direccion"), "PUT", "/contexto-empresa", { data: { secciones: [{ clave: "rumbo", texto: "x".repeat(10_001) }] } })).status).toBe(400);
  });

  it("cada guardado es una versión nueva; la anterior queda reemplazada y todo queda en la bitácora sin el texto", async () => {
    const a = await api(jwt("direccion"), "PUT", "/contexto-empresa", { data: { secciones: secciones(), nota: "Primera captura" } });
    expect(a.status, JSON.stringify(a.json)).toBe(200);
    version = a.json.data.version;
    // Sin cambios: no hay versión nueva.
    expect((await api(jwt("direccion"), "PUT", "/contexto-empresa", { data: { secciones: secciones() } })).status).toBe(400);
    const b = await api(jwt("direccionmedica"), "PUT", "/contexto-empresa", { data: { secciones: secciones(" (ajustado)"), nota: "Ajuste de meta" } });
    expect(b.status).toBe(200);
    expect(b.json.data.version).toBe(version + 1);
    version = b.json.data.version;

    const v = (await api(jwt("direccion"), "GET", "/contexto-empresa")).json.data;
    expect(v.actual).toMatchObject({ version, estado: "vigente", nota: "Ajuste de meta" });
    expect(v.actual.secciones.map((s: any) => s.clave)).toEqual(["rumbo", "compromisos", "quien", "reglas"]);
    expect(v.versiones.find((x: any) => x.version === version - 1)).toMatchObject({ estado: "reemplazada" });
    expect(v.versiones.filter((x: any) => x.estado === "vigente")).toHaveLength(1);
    const anterior = (await api(jwt("direccion"), "GET", `/contexto-empresa?version=${version - 1}`)).json.data.actual;
    expect(anterior.secciones[0].texto).not.toContain("(ajustado)");

    const conf = (await api(jwt("direccion"), "GET", "/operacion/configuracion")).json.data;
    const linea = conf.bitacora.find((x: any) => x.texto.includes(`versión ${version}`));
    expect(linea?.texto).toMatch(/contexto de empresa: .* guardó la versión \d+ \(Rumbo \(objetivos con meta\)\): Ajuste de meta/);
    expect(JSON.stringify(conf.bitacora)).not.toContain(marca);
  });

  it("el asistente lo usa como fuente; lo confidencial solo a quien lo ve", async () => {
    const dir = salidaHerramienta(await herramientaMcp(ctxDe("direccion"), "conocimiento_organizacional").handler({}, {}));
    expect(dir.status).toBe("found");
    expect(dir.data.fuente).toMatch(/^Contexto de empresa v\d+/);
    expect(dir.data.texto).toContain("Crecer la red de médicos generales");
    expect(dir.data.texto).toContain(`Inversión en campañas tope mensual sintético ${marca}`);

    const vera = salidaHerramienta(await herramientaMcp(ctxDe("agenda"), "conocimiento_organizacional").handler({}, {}));
    expect(vera.status).toBe("found");
    expect(vera.data.texto).toContain("Crecer la red de médicos generales");
    expect(vera.data.texto).not.toContain("Inversión en campañas");
    expect(vera.data.texto).not.toContain("Reglas de la casa");
  });
});

/**
 * Planeador (parte 2), en este mismo archivo para correr después del contexto
 * de arriba sin chocar con sus versiones. Sin modelo: `simular` (solo fuera de
 * producción) da un plan de prueba, una falla o una demora. Lo que importa:
 * con plan, tareas normales (origen planeador, objetivo, criterio) y el correo
 * de la mañana lo trae; sin plan, el correo sale igual que siempre.
 */
describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 28b: planeador", () => {
  const doc = (u: string) => f.equipo[u].documentId as string;
  const planeador = (u: string, simular: string) => api(jwt("control"), "POST", "/operacion/rutinas/planeador", { destinatario: doc(u), simular });
  const manana = (u: string) => api(jwt("control"), "POST", "/operacion/rutinas/manana", { destinatario: doc(u), repetir: true });
  const ultimoCorreo = async (u: string) => (await api(jwt(u), "GET", "/entregas?tipo=manana")).json.data[0].contenido;

  it("solo control, datos o dirección lo disparan", async () => {
    expect((await api(jwt("agenda"), "POST", "/operacion/rutinas/planeador", { simular: "ok" })).status).toBe(403);
  });

  it("con plan: tareas normales ligadas a un objetivo, y el correo de la mañana las trae", async () => {
    const r = await planeador("agenda", "ok");
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.data.resultados[0]).toMatchObject({ rutina: "planeador", entregada: true, puntos: 1 });

    // Idempotente por persona y día.
    expect((await planeador("agenda", "ok")).json.data.resultados[0]).toMatchObject({ entregada: false, motivo: "ya planeado hoy" });

    const plan = (await api(jwt("agenda"), "GET", "/entregas?tipo=plan")).json.data[0];
    expect(plan.contenido.datos.linea).toMatch(/Crecer la red de médicos generales/);
    const [t] = plan.contenido.datos.tareas;
    // Lo confidencial (reglas) no llega a quien no lo ve.
    expect(JSON.stringify(plan.contenido)).not.toContain("Inversión en campañas");

    const tareas = (await api(jwt("agenda"), "GET", "/tareas?responsable=yo&pageSize=100")).json.data;
    const creada = tareas.find((x: any) => x.documentId === t.documentId);
    expect(creada).toMatchObject({ origen: "planeador", estado: "pendiente", objetivo: expect.stringContaining("Crecer la red de médicos generales"), criterio: "Entregable listo y compartido con dirección" });
    expect(creada.vencimiento).toBe(t.vence);

    // Otra persona no ve ese plan.
    expect(((await api(jwt("cotizaciones"), "GET", "/entregas?tipo=plan")).json.data ?? []).some((x: any) => x.documentId === plan.documentId)).toBe(false);

    const m = await manana("agenda");
    expect(m.json.data.resultados[0]).toMatchObject({ entregada: true });
    const correo = await ultimoCorreo("agenda");
    expect(correo.notas.join("\n")).toContain(`Construir empresa: ${plan.contenido.datos.linea}`);
    expect(correo.datos.plan.tareas[0].documentId).toBe(t.documentId);
  });

  it("si el modelo falla, no hay plan ni tareas, y el correo sale igual", async () => {
    const antes = (await api(jwt("cotizaciones"), "GET", "/tareas?responsable=yo&pageSize=100")).json.data.length;
    const r = await planeador("cotizaciones", "falla");
    expect(r.status).toBe(200);
    expect(r.json.data.resultados[0]).toMatchObject({ entregada: false, motivo: expect.stringMatching(/^sin plan: Falla simulada/) });
    expect((await api(jwt("cotizaciones"), "GET", "/entregas?tipo=plan")).json.data ?? []).toEqual([]);
    expect((await api(jwt("cotizaciones"), "GET", "/tareas?responsable=yo&pageSize=100")).json.data.length).toBe(antes);

    const m = await manana("cotizaciones");
    expect(m.status).toBe(200);
    expect(m.json.data.resultados[0]).toMatchObject({ entregada: true });
    const correo = await ultimoCorreo("cotizaciones");
    expect(correo.titulo).toMatch(/^Tu día · /);
    expect(correo.notas.join("\n")).not.toContain("Construir empresa");
    expect(correo.datos.plan).toBeUndefined();
  });

  it("si el modelo tarda, igual: sin plan y el correo sale", async () => {
    const r = await planeador("datos", "lento");
    expect(r.json.data.resultados[0]).toMatchObject({ entregada: false, motivo: expect.stringMatching(/tardó/) });
    const m = await manana("datos");
    expect(m.json.data.resultados[0]).toMatchObject({ entregada: true });
    expect((await ultimoCorreo("datos")).datos.plan).toBeUndefined();
  });
});

/**
 * Semana (parte 3), después del planeador de arriba. Sin modelo (`simular`).
 * Reparto del lunes: propuesta firmada que solo dirección general aprueba,
 * edita o rechaza; lo aprobado llega al planeador. Viernes: el WBR trae
 * «Construir empresa» y las propuestas; una aprobada se vuelve aprendizaje o
 * propuesta de contexto, que el contexto vigente no toma hasta aceptarla.
 */
describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 28c: reparto del lunes y propuestas del viernes", () => {
  const doc = (u: string) => f.equipo[u].documentId as string;
  const rutina = (r: string, u: string, simular: string) => api(jwt("control"), "POST", `/operacion/rutinas/${r}`, { destinatario: doc(u), simular });

  it("si el modelo falla no hay reparto ni propuestas, y el WBR sale igual", async () => {
    expect((await rutina("reparto", "direccion", "falla")).json.data.resultados[0]).toMatchObject({ entregada: false, motivo: expect.stringMatching(/^sin reparto/) });
    expect((await rutina("propuestas", "direccion", "falla")).json.data.resultados[0]).toMatchObject({ entregada: false, motivo: expect.stringMatching(/^sin propuestas/) });
    const w = await api(jwt("control"), "POST", "/operacion/rutinas/wbr", { destinatario: doc("direccion"), repetir: true });
    expect(w.json.data.resultados[0]).toMatchObject({ entregada: true });
  });

  it("reparto: propuesta firmada; solo dirección general decide; editar valida; lo aprobado llega al planeador", async () => {
    const r = await rutina("reparto", "direccion", "ok");
    expect(r.json.data.resultados[0], JSON.stringify(r.json)).toMatchObject({ rutina: "reparto", entregada: true });
    expect((await rutina("reparto", "direccion", "ok")).json.data.resultados[0]).toMatchObject({ entregada: false, motivo: "ya propuesto esta semana" });

    expect((await api(jwt("agenda"), "GET", "/operacion/semana")).status).toBe(403);
    const v = (await api(jwt("direccion"), "GET", "/operacion/semana")).json.data;
    expect(v.puedeDecidirReparto).toBe(true);
    expect(v.reparto).toMatchObject({ estado: "propuesta", firma: expect.stringMatching(/^[0-9a-f]{16}$/) });
    const vera = v.reparto.personas.find((p: any) => p.documentId === doc("agenda"));
    expect(vera.objetivos[0]).toContain("Crecer la red de médicos generales");
    const id = v.reparto.documentId;

    // Dirección médica no decide el reparto; firma vieja, 409; editar con horas de más, 400.
    expect((await api(jwt("direccionmedica"), "POST", `/operacion/semana/reparto/${id}`, { data: { accion: "aprobar", firma: v.reparto.firma } })).status).toBe(403);
    expect((await api(jwt("direccion"), "POST", `/operacion/semana/reparto/${id}`, { data: { accion: "aprobar", firma: "0000000000000000" } })).status).toBe(409);
    const malas = [{ documentId: doc("agenda"), objetivos: vera.objetivos, enfoque: "Contactar 10 médicos generales", horas: 99 }];
    expect((await api(jwt("direccion"), "POST", `/operacion/semana/reparto/${id}`, { data: { accion: "editar", firma: v.reparto.firma, personas: malas } })).status).toBe(400);

    const buenas = [{ documentId: doc("datos"), objetivos: vera.objetivos, enfoque: "Tablero de médicos contactados por semana", horas: 3 }];
    const e = await api(jwt("direccion"), "POST", `/operacion/semana/reparto/${id}`, { data: { accion: "editar", firma: v.reparto.firma, personas: buenas } });
    expect(e.status, JSON.stringify(e.json)).toBe(200);
    expect(e.json.data).toMatchObject({ estado: "aprobada", editado: true });
    expect((await api(jwt("direccion"), "POST", `/operacion/semana/reparto/${id}`, { data: { accion: "rechazar", firma: v.reparto.firma } })).status).toBe(409);

    // Ariel no tuvo plan hoy (prueba 28b, modelo lento): ahora su plan lleva su parte del reparto.
    const p = await rutina("planeador", "datos", "ok");
    expect(p.json.data.resultados[0]).toMatchObject({ entregada: true });
    const plan = (await api(jwt("datos"), "GET", "/entregas?tipo=plan")).json.data[0];
    expect(plan.contenido.datos.conReparto).toBe(true);

    const conf = (await api(jwt("direccion"), "GET", "/operacion/configuracion")).json.data;
    expect(conf.bitacora.some((x: any) => /semana: .* editó y aprobó el reparto de la semana/.test(x.texto))).toBe(true);
  });

  it("viernes: el WBR trae construir empresa y las propuestas; aprobadas, aprendizaje o propuesta de contexto (no automático)", async () => {
    expect((await rutina("propuestas", "direccion", "ok")).json.data.resultados[0]).toMatchObject({ entregada: true, puntos: 3 });
    const w = await api(jwt("control"), "POST", "/operacion/rutinas/wbr", { destinatario: doc("direccion"), repetir: true });
    expect(w.json.data.resultados[0]).toMatchObject({ entregada: true });
    const wbr = (await api(jwt("direccion"), "GET", "/entregas?tipo=wbr")).json.data[0].contenido;
    expect(wbr.items.some((i: any) => i.texto.startsWith("Construir empresa:"))).toBe(true);
    expect(wbr.items.filter((i: any) => i.texto.startsWith("Propuesta:"))).toHaveLength(3);
    // Control recibe WBR con construcción, sin las propuestas (son de dirección).
    await api(jwt("control"), "POST", "/operacion/rutinas/wbr", { destinatario: doc("control"), repetir: true });
    const wbrControl = (await api(jwt("control"), "GET", "/entregas?tipo=wbr")).json.data[0].contenido;
    expect(wbrControl.items.some((i: any) => i.texto.startsWith("Construir empresa:"))).toBe(true);
    expect(wbrControl.items.some((i: any) => i.texto.startsWith("Propuesta:"))).toBe(false);

    const v = (await api(jwt("direccionmedica"), "GET", "/operacion/semana")).json.data;
    const { documentId, firma } = v.propuestas;
    const decidir = (i: number, accion: string) => api(jwt("direccionmedica"), "POST", `/operacion/semana/propuestas/${documentId}/${i}`, { data: { accion, firma } });
    const vigenteAntes = (await api(jwt("direccion"), "GET", "/contexto-empresa")).json.data.actual;

    const a = await decidir(0, "aprobar");
    expect(a.status, JSON.stringify(a.json)).toBe(200);
    expect((await decidir(0, "rechazar")).status).toBe(409);
    const aprendizajes = (await api(jwt("direccion"), "GET", "/aprendizajes")).json.data;
    expect(aprendizajes.find((x: any) => x.documentId === a.json.data.propuesta.aprendizaje)).toMatchObject({ origen: "wbr", estado: "aprobada" });

    const c = await decidir(1, "aprobar");
    expect(c.json.data.propuesta.contextoPropuesta).toBeGreaterThan(vigenteAntes.version);
    expect((await decidir(2, "rechazar")).json.data.propuesta.estado).toBe("rechazada");

    // El contexto vigente no cambió: la propuesta espera en la pestaña Contexto.
    const ctx = (await api(jwt("direccion"), "GET", "/contexto-empresa")).json.data;
    expect(ctx.actual.version).toBe(vigenteAntes.version);
    const prop = ctx.propuestas.find((x: any) => x.version === c.json.data.propuesta.contextoPropuesta);
    expect(prop.nota).toMatch(/^Propuesta del WBR/);
    expect(ctx.versiones.some((x: any) => x.version === prop.version)).toBe(false);

    // Solo dirección la acepta; aceptada, es la versión vigente nueva con el renglón propuesto.
    expect((await api(jwt("control"), "POST", `/contexto-empresa/propuestas/${prop.documentId}`, { data: { accion: "aceptar" } })).status).toBe(403);
    const ok = await api(jwt("direccion"), "POST", `/contexto-empresa/propuestas/${prop.documentId}`, { data: { accion: "aceptar" } });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const despues = (await api(jwt("direccion"), "GET", "/contexto-empresa")).json.data;
    expect(despues.actual.version).toBe(ok.json.data.version);
    expect(despues.actual.secciones.find((s: any) => s.clave === "compromisos").texto).toContain("Siguiente paso de");
    expect((await api(jwt("direccion"), "POST", `/contexto-empresa/propuestas/${prop.documentId}`, { data: { accion: "aceptar" } })).status).toBe(409);
  });
});

/** Parte 5: el plan del Dr. Parra (dirección general) es de estrategia y le llega a él, no dentro del correo de las 7:30. */
describe.skipIf(!semilla().hasOwnProperty("fase2"))("prueba 28d: plan de dirección general", () => {
  it("dirección general recibe su plan aunque no tenga jornada, con su enfoque, y sale por su cuenta", async () => {
    const r = await api(jwt("control"), "POST", "/operacion/rutinas/planeador", { destinatario: f.equipo.direccion.documentId, simular: "ok" });
    expect(r.json.data.resultados[0], JSON.stringify(r.json)).toMatchObject({ entregada: true });
    const plan = (await api(jwt("direccion"), "GET", "/entregas?tipo=plan")).json.data[0];
    expect(plan.contenido.titulo).toMatch(/^Tu plan · /);
    expect(plan.correo).not.toBe("solo_panel");
    expect(plan.contenido.datos.tareas.length).toBe(1);
  });

  it("el lunes el reparto abre con el avance por objetivo", async () => {
    const e = (await api(jwt("direccion"), "GET", "/entregas?tipo=reparto")).json.data[0].contenido;
    expect(e.titulo).toMatch(/^Estrategia y reparto de la semana · /);
    expect(e.items[0].texto).toMatch(/^Avance · /);
    expect(e.datos.avance.length).toBeGreaterThan(0);
  });
});
