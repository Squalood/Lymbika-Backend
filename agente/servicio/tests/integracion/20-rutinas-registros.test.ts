/**
 * Prueba 20 — Documento de rutinas individuales (funciones y horarios) y
 * registros diarios conversacionales. Strapi local con datos sintéticos.
 *
 * Dirección carga un .docx sintético (misma forma que el real, sin nombres
 * reales) desde la configuración; dos personas de prueba se dan de alta con
 * nombres únicos para que la asignación por nombre no choque con la semilla ni
 * con otras pruebas que corren en paralelo. La persona que registra tiene
 * jornada y bloque de todo el día (00:00–23:59) para no depender de la hora.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { STRAPI_URL, api, ctxDe, exigirStrapi, semilla } from "../ayuda.ts";
import { documentoSintetico, zip } from "../docx-sintetico.ts";
import { AlmacenPropuestas, aplicarPropuesta, aplicarPropuestaFirmada } from "../../src/servicios/propuestas.ts";
import { consultarRegistros, registrarTrabajo } from "../../src/servicios/registros.ts";

let s: any;
let dir: string; // nivel direccion, ve confidencial
let control: string; // área control, no ve confidencial
let mario: string; // operativo
const marca = Date.now() % 1_000_000;
const nombreA = `Paulina${marca}`;
const nombreB = `Ulises${marca}`;
let paulina: { jwt: string; documentId: string };
let ulises: { documentId: string };
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez" }).format(new Date());
const ayer = new Date(Date.parse(`${hoy}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

async function entrar(identifier: string, password: string) {
  const r = await fetch(`${STRAPI_URL}/api/auth/local`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier, password }) });
  return ((await r.json()) as any).jwt as string;
}

async function alta(nombre: string, extra: Record<string, unknown>) {
  const roles = (await api(dir, "GET", "/operacion/configuracion")).json.data.roles;
  const r = await api(dir, "POST", "/operacion/configuracion/equipo", {
    data: { email: `${nombre.toLowerCase()}@prueba.invalid`, nombre, apellido: "Sintética", rol: roles[0].id, nivel: "operativo", ...extra },
  });
  expect(r.status).toBe(200);
  return r.json.data;
}

const docx = () =>
  zip({
    "[Content_Types].xml": "<Types/>",
    "word/document.xml": documentoSintetico([
      {
        nombre: nombreA,
        puesto: "Atención de prueba",
        horario: "00:00–23:59",
        bloques: [["00:00–23:59", "Atiende WhatsApp y agenda consultas"]],
        registrar: "Mensajes atendidos, consultas agendadas y estudios coordinados.",
      },
      { nombre: nombreB, puesto: "Seguimiento del equipo de prueba", horario: "06:00–08:00", bloques: [["06:00–08:00", "Revisa compromisos"]], registrar: "Compromisos y entregables." },
      { nombre: "Persona Externa", puesto: "Sin cuenta", horario: "10 h semanales", bloques: [["Inicio", "Revisa incidencias"]], registrar: "Incidencias." },
    ]),
  }).toString("base64");

beforeAll(async () => {
  await exigirStrapi();
  s = semilla();
  dir = s.fase2.equipo.direccion.jwt;
  control = s.fase2.equipo.control.jwt;
  mario = s.fase2.equipo.seguimiento.jwt;
  // Sin áreas: así no reciben trabajo asignado por área en otras pruebas que corren en paralelo.
  const a = await alta(nombreA, { horasJornada: 8, bloqueInicio: "00:00", bloqueFin: "23:59", areas: [] });
  paulina = { jwt: await entrar(`${nombreA.toLowerCase()}@prueba.invalid`, a.contrasenaTemporal), documentId: a.persona.documentId };
  ulises = { documentId: (await alta(nombreB, { areas: [] })).persona.documentId };
});

describe("prueba 20: funciones y horarios del equipo y registros diarios", () => {
  let vista: any;

  it("vista previa del .docx: solo dirección; estructura, cuenta sugerida, registros y horario", async () => {
    expect((await api(mario, "POST", "/operacion/configuracion/rutinas/vista-previa", { data: { nombre: "r.docx", contenido: docx() } })).status).toBe(403);
    expect((await api(dir, "POST", "/operacion/configuracion/rutinas/vista-previa", { data: { nombre: "r.pdf", contenido: "eA==" } })).status).toBe(400);
    expect((await api(dir, "POST", "/operacion/configuracion/rutinas/vista-previa", { data: { nombre: "r.docx", contenido: "bm8gZXMgemlw" } })).status).toBe(400);
    const r = await api(dir, "POST", "/operacion/configuracion/rutinas/vista-previa", { data: { nombre: "Rutinas.docx", contenido: docx() } });
    expect(r.status).toBe(200);
    vista = r.json.data;
    expect(vista).toMatchObject({ documento: "LOS-900", titulo: "Rutinas de prueba" });
    expect(vista.lineamientos.cobertura[0]).toEqual({ hora: "00:00–23:59", que: "Cobertura sintética del canal" });
    const [a, b, c] = vista.personas;
    expect(a).toMatchObject({ nombre: nombreA, puesto: "Atención de prueba", sugerido: paulina.documentId, registros: ["consulta", "mensajes", "estudio"] });
    expect(b).toMatchObject({ nombre: nombreB, sugerido: ulises.documentId, perfil: { bloqueInicio: "06:00", bloqueFin: "08:00", horasJornada: 2 } });
    expect(c).toMatchObject({ nombre: "Persona Externa", sugerido: null, perfil: null });
    // Nada se guardó todavía.
    const conf = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    expect(conf.rutinasIndividuales?.documento ?? null).not.toBe("LOS-900");
  });

  it("guardar: asigna cuentas, aplica el perfil pedido (validado) y deja bitácora; el correo de rutinas sigue igual", async () => {
    const personas = vista.personas.map((p: any) => ({ ...p, persona: p.sugerido, aplicarPerfil: false }));
    personas[1] = { ...personas[1], aplicarPerfil: true, perfil: { ...personas[1].perfil, nivel: "operativo", veConfidencial: false } };
    // Un perfil inválido no escribe nada.
    const malo = personas.map((p: any, i: number) => (i === 1 ? { ...p, perfil: { bloqueInicio: "09:00", bloqueFin: "08:00" } } : p));
    expect((await api(dir, "PUT", "/operacion/configuracion/rutinas", { data: { ...vista, personas: malo } })).status).toBe(400);
    // La misma cuenta en dos personas, tampoco.
    const doble = personas.map((p: any, i: number) => (i === 2 ? { ...p, persona: paulina.documentId } : p));
    expect((await api(dir, "PUT", "/operacion/configuracion/rutinas", { data: { ...vista, personas: doble } })).status).toBe(400);
    expect((await api(mario, "PUT", "/operacion/configuracion/rutinas", { data: { ...vista, personas } })).status).toBe(403);

    const r = await api(dir, "PUT", "/operacion/configuracion/rutinas", { data: { ...vista, personas } });
    expect(r.status).toBe(200);
    expect(r.json.data).toEqual({ personas: 3, perfiles: 1 });

    const conf = (await api(dir, "GET", "/operacion/configuracion")).json.data;
    expect(conf.rutinasIndividuales).toMatchObject({ documento: "LOS-900", titulo: "Rutinas de prueba" });
    expect(conf.rutinasIndividuales.personas.map((p: any) => p.persona?.documentId ?? null)).toEqual([paulina.documentId, ulises.documentId, null]);
    expect(conf.tiposRegistro.map((t: any) => t.tipo)).toContain("prospecto");
    expect(conf.rutinas.lista).toContain("supervision"); // `rutinas` = correo de las automáticas, sin cambios
    expect(conf.equipo.find((p: any) => p.documentId === ulises.documentId)).toMatchObject({ bloqueInicio: "06:00", bloqueFin: "08:00", horasJornada: 2, areas: [], nivel: "operativo" });
    expect(conf.bitacora.some((b: any) => /Funciones y horarios: LOS-900 cargado: 3 personas \(2 con cuenta\), 1 perfiles actualizados/.test(b.texto))).toBe(true);
    // La misma ruta sigue atendiendo el interruptor del correo (sin cambiarlo aquí: lo prueba la 19).
    const correo = await api(dir, "PUT", "/operacion/configuracion/rutinas", { data: { correoRutinas: "x" } });
    expect(correo.status).toBe(400);
    expect(correo.json.error.message).toMatch(/correoRutinas/);
  });

  it("mi rutina: función, bloque de ahora, qué registrar con sus campos y lineamientos", async () => {
    const r = await api(paulina.jwt, "GET", "/operacion/mi-rutina");
    expect(r.status).toBe(200);
    const d = r.json.data;
    expect(d.persona).toMatchObject({ enJornada: true });
    expect(d.rutina).toMatchObject({ documento: "LOS-900", puesto: "Atención de prueba", ahora: { hora: "00:00–23:59", que: "Atiende WhatsApp y agenda consultas" } });
    expect(d.esperados.map((e: any) => e.tipo)).toEqual(["consulta", "mensajes", "estudio"]);
    expect(d.esperados.find((e: any) => e.tipo === "estudio").campos.filter((c: any) => c.requerido).map((c: any) => c.clave)).toEqual(["estudio", "especialidad", "proveedor", "estado"]);
    expect(d.lineamientos.momentos).toMatch(/13:30/);
    expect(d.coberturaAhora).toEqual({ hora: "00:00–23:59", que: "Cobertura sintética del canal" });
    // Quien no está en el documento: sin rutina, sin error.
    expect((await api(mario, "GET", "/operacion/mi-rutina")).json.data.rutina).toBeNull();
  });

  let primero: any;
  it("registrar: pide lo que falta, valida, no duplica y queda con autor, día y caso", async () => {
    const tipos = (await api(paulina.jwt, "GET", "/registros/tipos")).json.data;
    expect(tipos.find((t: any) => t.tipo === "mensajes").campos.filter((c: any) => c.requerido).map((c: any) => c.clave)).toEqual(["campana", "especialidad", "resultado"]);

    const parcial = await api(paulina.jwt, "POST", "/registros?dryRun=true", { data: { tipo: "mensajes", campos: { campana: "Facebook hernia" } } });
    expect(parcial.status).toBe(200);
    expect(parcial.json.data).toMatchObject({ ok: false, faltan: [{ clave: "especialidad" }, { clave: "resultado" }] });
    const sinGuardar = await api(paulina.jwt, "POST", "/registros", { data: { tipo: "mensajes", campos: { campana: "Facebook hernia" } } });
    expect(sinGuardar.status).toBe(400);
    expect(sinGuardar.json.error.details.faltan.map((f: any) => f.clave)).toEqual(["especialidad", "resultado"]);
    expect((await api(paulina.jwt, "POST", "/registros", { data: { tipo: "mensajes", campos: { paciente: "x" } } })).status).toBe(400);
    expect((await api(paulina.jwt, "POST", "/registros", { data: { tipo: "consulta", campos: { estado: "perdida" } } })).status).toBe(400);
    expect((await api(paulina.jwt, "POST", "/registros", { data: { tipo: "otro", campos: { asunto: "a", resultado: "b" }, fecha: "2020-01-01" } })).status).toBe(400);

    const completo = { tipo: "mensajes", cantidad: 5, campos: { campana: "Facebook hernia", especialidad: "Cirugía general", resultado: "2 consultas agendadas" } };
    expect((await api(paulina.jwt, "POST", "/registros?dryRun=true", { data: completo })).json.data).toMatchObject({ ok: true, faltan: [] });
    const r = await api(paulina.jwt, "POST", "/registros", { data: { ...completo, autor: "otra persona" } });
    expect(r.status).toBe(200);
    primero = r.json.data;
    expect(primero).toMatchObject({ dia: hoy, tipo: "mensajes", etiqueta: "Mensajes y llamadas atendidos", cantidad: 5, persona: `${nombreA} Sintética`, folio: null });
    expect(primero.texto).toMatch(/^Mensajes y llamadas atendidos \(×5\): campaña publicitaria u origen: Facebook hernia/);
    // Repetirlo (con otras mayúsculas) no duplica.
    const otraVez = await api(paulina.jwt, "POST", "/registros", { data: { ...completo, campos: { ...completo.campos, campana: "facebook HERNIA" } } });
    expect(otraVez.json.meta).toEqual({ duplicado: true });
    expect(otraVez.json.data.documentId).toBe(primero.documentId);
    expect((await api(paulina.jwt, "POST", "/registros?dryRun=true", { data: completo })).json.data.duplicado).toBe(true);

    // Con caso (por folio) y de ayer; y uno confidencial.
    const estudio = await api(paulina.jwt, "POST", "/registros", {
      data: { tipo: "estudio", caso: "LYM-TEST-F01", fecha: ayer, campos: { estudio: "Biometría hemática", especialidad: "Cirugía general", proveedor: "Laboratorio Sintético", estado: "agendado" } },
    });
    expect(estudio.status).toBe(200);
    expect(estudio.json.data).toMatchObject({ dia: ayer, folio: "LYM-TEST-F01", tipo: "estudio" });
    expect((await api(paulina.jwt, "POST", "/registros", { data: { tipo: "administrativa", campos: { asunto: "Conciliación sintética", resultado: "Cuadró", confidencial: true } } })).status).toBe(200);
    expect((await api(paulina.jwt, "POST", "/registros", { data: { tipo: "estudio", caso: "LYM-NO-EXISTE-1", campos: {} } })).status).toBe(400);
  });

  it("consultar por fecha, integrante, actividad y caso, con el alcance de cada quien", async () => {
    // Operativo: solo los suyos (3), y no puede pedir los de otra persona.
    const propios = await api(paulina.jwt, "GET", `/registros?desde=${ayer}&hasta=${hoy}`);
    expect(propios.json.meta).toMatchObject({ total: 3, alcance: "propios" });
    expect((await api(paulina.jwt, "GET", "/registros?persona=Mario")).status).toBe(403);
    expect((await api(mario, "GET", `/registros?desde=${ayer}`)).json.data.every((r: any) => r.persona !== `${nombreA} Sintética`)).toBe(true);

    // Control: los del equipo por nombre; lo confidencial de otros no.
    const deElla = await api(control, "GET", `/registros?persona=${nombreA}&desde=${ayer}`);
    expect(deElla.json.meta.alcance).toBe("equipo");
    expect(deElla.json.data.map((r: any) => r.tipo).sort()).toEqual(["estudio", "mensajes"]);
    expect(deElla.json.meta.porTipo).toEqual({ mensajes: 5, estudio: 1 });
    expect((await api(control, "GET", `/registros?persona=${nombreA}&tipo=estudio&desde=${ayer}`)).json.data).toHaveLength(1);
    expect((await api(control, "GET", `/registros?persona=${nombreA}&desde=${ayer}&hasta=${ayer}`)).json.data.map((r: any) => r.tipo)).toEqual(["estudio"]);
    expect((await api(control, "GET", `/registros?caso=LYM-TEST-F01&desde=${ayer}`)).json.data.some((r: any) => r.documentId === undefined)).toBe(false);
    expect((await api(control, "GET", `/registros?persona=NadieConEseNombre`)).status).toBe(400);
    expect((await api(control, "GET", `/registros?tipo=inventado`)).status).toBe(400);

    // Dirección (ve confidencial): también la gestión administrativa.
    const dirVe = await api(dir, "GET", `/registros?persona=${paulina.documentId}&desde=${ayer}`);
    expect(dirVe.json.data.map((r: any) => r.tipo).sort()).toEqual(["administrativa", "estudio", "mensajes"]);

    // La bitácora general no muestra a otros lo que no es de un caso.
    const bitacora = await api(control, "GET", "/actividades?pageSize=100&tipo=captura");
    expect(bitacora.json.data.some((a: any) => a.documentId === primero.documentId)).toBe(false);
  });

  it("panel Hoy: su rutina con lo registrado hoy por tipo", async () => {
    const hoyPanel = (await api(paulina.jwt, "GET", "/operacion/hoy")).json.data;
    expect(hoyPanel.rutina).toMatchObject({ puesto: "Atención de prueba", ahora: { hora: "00:00–23:59" } });
    expect(hoyPanel.rutina.esperados).toEqual([
      { tipo: "consulta", etiqueta: "Consulta agendada o realizada", hoy: 0 },
      { tipo: "mensajes", etiqueta: "Mensajes y llamadas atendidos", hoy: 1 },
      { tipo: "estudio", etiqueta: "Estudio coordinado", hoy: 0 },
    ]);
    expect((await api(paulina.jwt, "GET", "/operacion/mi-rutina")).json.data.registradoHoy).toEqual({ total: 2, porTipo: { mensajes: 1, administrativa: 1 } });
  });

  it("C2: un registro confidencial de un caso no deja su contenido en la bitácora del caso", async () => {
    const secreto = `Honorario sintético ${marca}`;
    // De ayer, para no mover los conteos de hoy de las pruebas anteriores.
    const r = await api(paulina.jwt, "POST", "/registros", {
      data: { tipo: "administrativa", caso: "LYM-TEST-F01", fecha: ayer, campos: { asunto: "Contrato sintético", resultado: secreto, confidencial: true } },
    });
    expect(r.status).toBe(200);
    expect(r.json.data.texto).toContain(secreto); // su autor sí lo ve en GET/POST /registros

    // La bitácora del caso: quien ve el caso (coordinación, sin veConfidencial) no ve el contenido.
    const casoId = s.casos.F01;
    expect(casoId).toBeTruthy();
    const leer = async (jwt: string) => (await api(jwt, "GET", `/actividades?caso=${casoId}&tipo=captura&pageSize=100`)).json.data as any[];
    for (const jwt of [control, dir, paulina.jwt]) {
      const fila = (await leer(jwt)).find((a: any) => a.documentId === r.json.data.documentId);
      expect(fila).toBeTruthy();
      expect(fila.texto).toBe("Registro confidencial");
      expect(JSON.stringify(fila)).not.toContain(secreto);
    }

    // El detalle queda solo en GET /registros, con su alcance.
    expect((await api(dir, "GET", `/registros?caso=LYM-TEST-F01&desde=${ayer}`)).json.data.some((x: any) => x.texto?.includes(secreto))).toBe(true);
    expect((await api(control, "GET", `/registros?caso=LYM-TEST-F01&desde=${ayer}`)).json.data.some((x: any) => JSON.stringify(x).includes(secreto))).toBe(false);
  });
});

it("consulta retrospectiva: prepara, actualiza o crea tras aprobar, y se recupera por sus dimensiones", async () => {
  const ctx = ctxDe(s, "coord1", { almacen: new AlmacenPropuestas() });
  const otro = ctxDe(s, "coord2", { almacen: new AlmacenPropuestas() });
  const campos = { medico: "Dr. Sintético A", especialidad: "Cirugía general (prueba)", origen: "WhatsApp" };
  const entrada = { tipo: "consulta" as const, caso: "LYM-TEST-F01", fecha: ayer, retrospectiva: true, campos };
  const parcial = await registrarTrabajo(ctx, { tipo: "consulta", retrospectiva: true, campos: {} });
  expect(parcial).toMatchObject({ guardado: false, faltan: [{ clave: "caso" }, { clave: "fecha" }, { clave: "medico" }] });

  expect((await api(s.usuarios.esp2.jwt, "POST", "/registros?dryRun=true", { data: entrada })).status).toBe(400);
  expect((await api(s.usuarios.coord1.jwt, "POST", "/registros", { data: entrada })).status).toBe(409);

  const programada = await api(s.usuarios.coord1.jwt, "POST", "/registros", {
    data: { ...entrada, retrospectiva: false, campos: { ...campos, estado: "confirmada" } },
  });
  expect(programada.status).toBe(200);
  const previsto = await registrarTrabajo(ctx, entrada);
  expect(previsto).toMatchObject({ estado: "pendiente_de_aprobacion", cambios: expect.arrayContaining([{ campo: "estado", actual: "confirmada", propuesto: "realizada" }]) });
  const propuesta = ctx.emitidas.at(-1)!;
  await expect(aplicarPropuesta(ctx, { propuestaId: propuesta.propuestaId })).rejects.toMatchObject({ code: "APPROVAL_REQUIRED" });
  await expect(aplicarPropuestaFirmada(otro, propuesta.token)).rejects.toMatchObject({ code: "FORBIDDEN" });
  await expect(registrarTrabajo(otro, entrada)).rejects.toMatchObject({ code: "CONFLICT" });
  const actualizado = await aplicarPropuestaFirmada(ctx, propuesta.token);
  expect(actualizado).toMatchObject({ registro: { documentId: programada.json.data.documentId, campos: { estado: "realizada" } } });
  expect(await registrarTrabajo(ctx, entrada)).toMatchObject({ duplicado: true });

  const otroCaso = { ...entrada, caso: "LYM-TEST-F13" };
  await expect(registrarTrabajo(ctx, otroCaso)).resolves.toMatchObject({ estado: "pendiente_de_aprobacion" });
  const token = ctx.emitidas.at(-1)!.token;
  const creado = await aplicarPropuestaFirmada(ctx, token);
  expect(creado).toMatchObject({ registro: { folio: otroCaso.caso, dia: ayer, campos: { estado: "realizada" } }, duplicado: false });
  await expect(aplicarPropuestaFirmada(ctx, token)).resolves.toMatchObject({ duplicado: true, registro: { folio: otroCaso.caso } });

  const filtros = { desde: ayer, hasta: ayer, tipo: "consulta" as const, medico: "Dr. Sintetico A", especialidad: "cirugia general (prueba)" };
  const consulta = await consultarRegistros(ctx, { ...filtros, persona: "yo" });
  expect(consulta.total).toBe(2);
  expect(consulta.registros.map((r: any) => r.folio).sort()).toEqual([entrada.caso, otroCaso.caso]);
  expect(consulta.porTipo).toEqual({ consulta: 2 });
  expect((await consultarRegistros(ctx, { ...filtros, especialidad: "Cardiología" })).total).toBe(0);
  const equipo = await api(control, "GET", "/registros?" + new URLSearchParams({ ...filtros, persona: s.usuarios.coord1.documentId }));
  expect(equipo.json.meta).toMatchObject({ total: 2, porPersona: { "Carla Sintético": 2 } });
});
