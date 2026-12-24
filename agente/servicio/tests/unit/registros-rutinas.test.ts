/**
 * Registros diarios (catálogo, validación, idempotencia) y documento de
 * rutinas individuales (lector de .docx, estructura, horario sugerido, bloque
 * de ahora y lista de control), sin Strapi. Todo con datos sintéticos.
 */

import { describe, expect, it } from "vitest";
import type { Miembro } from "../../../../src/api/operacion/utils/equipo.ts";
import type { Snapshot, TareaOp } from "../../../../src/api/operacion/utils/snapshot.ts";
import {
  CATALOGO_REGISTROS,
  RegistroInvalido,
  opKeyRegistro,
  registrosDesdeTexto,
  TEXTO_CONFIDENCIAL,
  dtoRegistro,
  filaBitacoraVisible,
  textoParaBitacora,
  textoRegistro,
  validarRegistro,
  veTodoElEquipo,
} from "../../../../src/api/operacion/utils/registros.ts";
import { DocxInvalido, leerDocx, parsearRutinas } from "../../../../src/api/operacion/utils/rutinas-docx.ts";
import { EstructuraInvalida, bloqueActual, coincidir, normalizarEstructura, perfilDeHorario, rutinaDe } from "../../../../src/api/operacion/utils/funciones.ts";
import { listaRosa } from "../../../../src/api/operacion/utils/jornada.ts";
import { documentoSintetico, zip } from "../docx-sintetico.ts";

// ── Registros ────────────────────────────────────────────────────────────────

describe("catálogo y validación de registros", () => {
  it("pide solo lo requerido que falta y normaliza opciones", () => {
    const v = validarRegistro("mensajes", { campana: "Facebook hernia" });
    expect(v.faltan.map((f) => f.clave)).toEqual(["especialidad", "resultado"]);
    const c = validarRegistro("consulta", { medico: "Dr. Prueba", especialidad: "Ortopedia", origen: "Google", estado: "No asistió" });
    expect(c.faltan).toEqual([]);
    expect(c.datos.estado).toBe("no_asistio");
    expect(validarRegistro("prospecto", { medico: "x", especialidad: "y", brochure: "Sí", siguienteAccion: "z" }).datos.brochure).toBe("si");
    expect(validarRegistro("administrativa", { asunto: "a", resultado: "b", confidencial: "sí" }).datos.confidencial).toBe(true);
  });

  it("rechaza tipos, claves y valores fuera del catálogo", () => {
    expect(() => validarRegistro("inventado", {})).toThrow(RegistroInvalido);
    expect(() => validarRegistro("mensajes", { paciente: "Juan" })).toThrow(/no válidos/);
    expect(() => validarRegistro("estudio", { estado: "perdido" })).toThrow(/debe ser una de/);
    expect(() => validarRegistro("compromiso", { fecha: "mañana" })).toThrow(/AAAA-MM-DD/);
  });

  it("tolera el lenguaje natural: sinónimos, datos extra a la nota y estados dichos a su manera", () => {
    const c = validarRegistro("consulta", { doctor: "Dr. Prueba", especialidad: "Ortopedia", canal: "Doctoralia", estado: "agendó", hora: "10:00" });
    expect(c.faltan).toEqual([]);
    expect(c.datos).toMatchObject({ medico: "Dr. Prueba", origen: "Doctoralia", estado: "agendada" });
    expect(c.datos.nota).toBe("hora: 10:00");
    expect(validarRegistro("consulta", { estado: "Agendadas" }).datos.estado).toBe("agendada");
    expect(validarRegistro("consulta", { estado: "no vino" }).datos.estado).toBe("no_asistio");
    expect(validarRegistro("consulta", { estado: "atendida" }).datos.estado).toBe("realizada");
    expect(validarRegistro("mensajes", { canal: "Facebook", especialidad: "x", resultado: "3 agendaron" }).datos.campana).toBe("Facebook");
    expect(validarRegistro("cotizacion", { hospital: "Star Médica", estado: "entregué" }).datos).toMatchObject({ proveedor: "Star Médica", estado: "entregada" });
    expect(() => validarRegistro("consulta", { telefono: "6561234567" })).toThrow(/datos de paciente/);
    expect(() => validarRegistro("consulta", { nombre_paciente: "Juan" })).toThrow(/datos de paciente/);
  });

  it("cada tipo trae sus campos y los comunes; los textos se recortan", () => {
    for (const d of CATALOGO_REGISTROS) {
      expect(d.campos.some((c) => c.requerido)).toBe(true);
      expect(d.campos.map((c) => c.clave)).toContain("nota");
    }
    expect(String(validarRegistro("otro", { asunto: "x".repeat(900), resultado: "ok" }).datos.asunto).length).toBe(300);
  });

  it("la clave es la misma con mayúsculas/acentos distintos, y otra con otra cantidad", () => {
    const k1 = opKeyRegistro(7, "2026-12-02", "mensajes", { campana: "Facebook Hernia", resultado: "Agendó" }, 5, null);
    const k2 = opKeyRegistro(7, "2026-12-02", "mensajes", { resultado: "agendo ", campana: "facebook hernia" }, 5, null);
    const k3 = opKeyRegistro(7, "2026-12-02", "mensajes", { campana: "Facebook Hernia", resultado: "Agendó" }, 3, null);
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(k1).toMatch(/^registro:7:2026-12-02:mensajes:[0-9a-f]{16}$/);
    expect(textoRegistro("mensajes", { campana: "FB", especialidad: "Cirugía", resultado: "3 citas" }, 5)).toBe(
      "Mensajes y llamadas atendidos (×5): campaña publicitaria u origen: FB; especialidad: Cirugía; resultado: 3 citas",
    );
  });

  it("los registros esperados salen del texto de 'Qué registrar'", () => {
    expect(registrosDesdeTexto("Contactos gestionados; consultas confirmadas; solicitudes de médicos resueltas; brochures entregados.")).toEqual([
      "consulta",
      "mensajes",
      "prospecto",
      "solicitud_medico",
    ]);
    expect(registrosDesdeTexto("Estudios solicitados, cotizaciones entregadas y casos bloqueados.")).toEqual(["estudio", "cotizacion"]);
    expect(registrosDesdeTexto("Un registro por entregable.")).toEqual(["entregable"]);
    expect(registrosDesdeTexto("")).toEqual([]);
  });

  it("ve todo el equipo: control (área o nivel) y dirección", () => {
    expect(veTodoElEquipo({ areas: ["control"], nivel: "operativo" })).toBe(true);
    expect(veTodoElEquipo({ areas: [], nivel: "direccion_medica" })).toBe(true);
    expect(veTodoElEquipo({ areas: ["agenda"], nivel: "operativo" })).toBe(false);
  });

  it("C2: lo confidencial no se copia a la bitácora y se tapa a quien no debe verlo", () => {
    const datos = { asunto: "Honorarios sintéticos", resultado: "Acordado en 9999", confidencial: true };
    // Lo que se guarda en actividad.texto: solo la etiqueta fija, sin contenido.
    expect(textoParaBitacora("administrativa", datos, 1)).toBe(TEXTO_CONFIDENCIAL);
    expect(textoParaBitacora("administrativa", { ...datos, confidencial: false }, 1)).toMatch(/Acordado en 9999/);

    // Filas viejas (antes de C2) con el contenido en texto: se tapan para quien no lo ve.
    const vieja = { texto: "Gestión administrativa: resultado: Acordado en 9999", opKey: "registro:7:2026-11-30:administrativa:abc", autor: { id: 7 }, datos };
    const coordinacion = filaBitacoraVisible(vieja, { id: 8, veConfidencial: false });
    expect(coordinacion).toMatchObject({ texto: TEXTO_CONFIDENCIAL, opKey: null });
    expect(JSON.stringify(coordinacion.texto)).not.toMatch(/9999/);
    expect(filaBitacoraVisible(vieja, { id: 7, veConfidencial: false }).texto).toMatch(/9999/); // su autor
    expect(filaBitacoraVisible(vieja, { id: 9, veConfidencial: true }).texto).toMatch(/9999/); // dirección
    const normal = { ...vieja, datos: { asunto: "x", resultado: "y" } };
    expect(filaBitacoraVisible(normal, { id: 8, veConfidencial: false })).toBe(normal);

    // GET /registros (que ya filtra quién lo ve) sigue dando el detalle desde datos.
    const fila = { tipoRegistro: "administrativa", datos, cantidad: 1, texto: TEXTO_CONFIDENCIAL };
    expect(dtoRegistro(fila, () => "").texto).toMatch(/Acordado en 9999/);
  });
});

// ── Documento de rutinas ─────────────────────────────────────────────────────

describe("documento de rutinas individuales", () => {
  const xml = documentoSintetico([
    { nombre: "Persona Uno", puesto: "Coordinación de prueba", horario: "08:00–16:00", bloques: [["08:00–09:15", "Abrir canales"], ["09:15–11:00", "Confirmar consultas"]], registrar: "Contactos gestionados y consultas confirmadas." },
    { nombre: "Dra. Dos", puesto: "Dirección de prueba", horario: "Visitas · Administración 20:00–22:00", bloques: [["Desde temprano", "Visitas"]], registrar: "Decisiones administrativas y asuntos delegados." },
  ]);

  it("lee el .docx (deflate y sin compresión) y arma la estructura", () => {
    for (const deflate of [true, false]) {
      const r = parsearRutinas(leerDocx(zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": xml }, deflate)));
      expect(r.documento).toBe("LOS-900");
      expect(r.titulo).toBe("Rutinas de prueba");
      expect(r.lineamientos.cobertura).toEqual([{ hora: "00:00–23:59", que: "Cobertura sintética del canal" }]);
      expect(r.lineamientos.momentos).toMatch(/13:30 bloqueos/);
      expect(r.lineamientos.reglaRegistro).toBe("No repetir capturas.");
      expect(r.lineamientos.porConfirmar).toMatch(/bloque a acordar/);
      expect(r.personas.map((p) => p.nombre)).toEqual(["Persona Uno", "Dra. Dos"]);
      expect(r.personas[0]).toMatchObject({ puesto: "Coordinación de prueba", horarioTexto: "08:00–16:00", mision: "misión de Persona Uno." });
      expect(r.personas[0].bloques).toEqual([
        { hora: "08:00–09:15", que: "Abrir canales" },
        { hora: "09:15–11:00", que: "Confirmar consultas" },
      ]);
      expect(r.personas[0].resolver).toMatch(/escala lo clínico/);
      expect(r.personas[1].semanal).toBe("Revisión semanal sintética.");
    }
  });

  it("un archivo que no es .docx se rechaza", () => {
    expect(() => leerDocx(Buffer.from("no es un zip"))).toThrow(DocxInvalido);
    expect(() => leerDocx(zip({ "otro.xml": "<a/>" }))).toThrow(/word\/document.xml/);
  });

  it("normaliza: registros desde el texto y horario sugerido", () => {
    const n = normalizarEstructura(parsearRutinas(xml));
    expect(n.personas[0].registros).toEqual(["consulta", "mensajes"]);
    expect(n.personas[1].registros).toEqual(["decision", "administrativa"]);
    expect(n.perfiles[0]).toEqual({ bloqueInicio: "08:00", bloqueFin: "16:00", horasJornada: 8 });
    expect(n.perfiles[1]).toEqual({ bloqueInicio: "20:00", bloqueFin: "22:00", horasJornada: 2 });
    expect(() => normalizarEstructura({ personas: [] })).toThrow(EstructuraInvalida);
    expect(() => normalizarEstructura({ personas: [] })).toThrow(/No hay personas/);
  });

  it("una cuenta con dos perfiles: se aceptan y su rutina los junta (bloques por hora, registros de ambos)", () => {
    const cuenta = "aaaaaaaaaaaaaaaaaaaaaaaa";
    const n = normalizarEstructura({
      documento: "LOS-900",
      personas: [
        { nombre: "Perfil A", puesto: "Ejecución", mision: "Entrega lo asignado.", bloques: [{ hora: "12:00–14:00", que: "Ejecutar entregables" }], registros: ["entregable"], persona: cuenta },
        { nombre: "Perfil B", puesto: "Seguimiento", mision: "Verifica compromisos.", bloques: [{ hora: "09:00–10:00", que: "Revisar compromisos" }, { hora: "Al cerrar", que: "Escalar" }], registros: ["compromiso", "entregable"], persona: cuenta },
        { nombre: "Otra", puesto: "Otro", bloques: [], registros: [], persona: "bbbbbbbbbbbbbbbbbbbbbbbb" },
      ],
    });
    const r = rutinaDe({ ...n, cargado: "" }, cuenta)!;
    expect(r.nombre).toBe("Perfil A / Perfil B");
    expect(r.puesto).toBe("Ejecución + Seguimiento");
    expect(r.mision).toBe("Entrega lo asignado. Verifica compromisos.");
    expect(r.bloques.map((b) => b.hora)).toEqual(["09:00–10:00", "12:00–14:00", "Al cerrar"]);
    expect(r.registros).toEqual(["entregable", "compromiso"]);
    expect(rutinaDe({ ...n, cargado: "" }, "bbbbbbbbbbbbbbbbbbbbbbbb")!.nombre).toBe("Otra");
    expect(rutinaDe({ ...n, cargado: "" }, "cccccccccccccccccccccccc")).toBeNull();
  });

  it("horario sugerido y coincidencia de nombres", () => {
    expect(perfilDeHorario("8:00–15:30")).toEqual({ bloqueInicio: "08:00", bloqueFin: "15:30", horasJornada: 7.5 });
    expect(perfilDeHorario("Part-time · bloque a acordar")).toBeNull();
    const equipo = [
      { documentId: "d1", firstName: "Persona", lastName: "Uno", username: "uno" },
      { documentId: "d2", firstName: "Delia", lastName: "Dos", username: "dos" },
      { documentId: "d3", firstName: "Otra", lastName: "Persona", username: "otra" },
    ];
    expect(coincidir("Dra. Dos", equipo)).toBe("d2");
    expect(coincidir("Persona", equipo)).toBeNull(); // dos coinciden: no se adivina
    expect(coincidir("Nadie", equipo)).toBeNull();
  });

  it("bloque de ahora y el siguiente (hora de Juárez); horas relativas no cuentan", () => {
    const bloques = [
      { hora: "08:00–09:15", que: "A" },
      { hora: "09:15–11:00", que: "B" },
      { hora: "Primeros 15 min", que: "C" },
    ];
    const juarez = (hhmm: string) => new Date(Date.UTC(2026, 11, 2, Number(hhmm.slice(0, 2)) + 7, Number(hhmm.slice(3))));
    expect(bloqueActual(bloques, juarez("08:30"))).toEqual({ ahora: bloques[0], siguiente: bloques[1] });
    expect(bloqueActual(bloques, juarez("09:15"))).toEqual({ ahora: bloques[1], siguiente: null });
    expect(bloqueActual(bloques, juarez("07:00"))).toEqual({ ahora: null, siguiente: bloques[0] });
  });
});

// ── Lista de control con rutinas ─────────────────────────────────────────────

describe("lista de control: compromisos vencidos y registros que faltan", () => {
  const HOY = "2026-12-02";
  const a = (hhmm: string) => new Date(Date.UTC(2026, 11, 2, Number(hhmm.slice(0, 2)) + 7, Number(hhmm.slice(3))));
  const m: Miembro = {
    id: 1,
    documentId: "u1",
    nombre: "Persona Uno",
    email: null,
    horasJornada: 8,
    inicio: "08:00",
    fin: "16:00",
    bloque: true,
    areas: ["agenda"],
    nivel: "operativo",
    veConfidencial: false,
    whatsapp: null,
  };
  const tarea = (extra: Partial<TareaOp>): TareaOp => ({
    documentId: "t1",
    titulo: "Tarea",
    estado: "pendiente",
    tipo: "agenda",
    confidencial: false,
    prioridad: "normal",
    vencimiento: "2026-11-30",
    minutos: 15,
    responsableId: 1,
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
    createdAt: a("08:00").toISOString(),
    ...extra,
  });
  const snap = (extra: Partial<Snapshot> = {}): Snapshot => ({ casos: [], tareas: [], estudios: [], actividades: [], entregasHoy: [], facturas: null, ...extra }) as Snapshot;
  const registro = (tipoRegistro: string) => ({ casoDocumentId: "", folio: "", autorId: 1, tipo: "captura", fecha: a("10:00").toISOString(), cambios: null, tipoRegistro, dia: HOY });

  it("compromisos vencidos y, al terminar la jornada, lo que su rutina pide y no registró", () => {
    const rutinas = [{ persona: "u1", registros: ["mensajes", "consulta"] }];
    const s = snap({ tareas: [tarea({})], actividades: [registro("mensajes")] });
    const r = listaRosa([m], s, HOY, a("17:00"), rutinas);
    expect(r).toEqual([
      { persona: "Persona Uno", motivo: "1 compromiso vencido", clase: "vencidos" },
      { persona: "Persona Uno", motivo: "Sin registro de: Consulta agendada o realizada", clase: "sin_registro" },
    ]);
    // En jornada todavía no se reclama lo que falta registrar.
    expect(listaRosa([m], s, HOY, a("11:00"), rutinas).map((x) => x.clase)).toEqual(["vencidos"]);
    // Sin ningún registro: falta de captura (no se repite la lista de tipos).
    expect(listaRosa([m], snap(), HOY, a("17:00"), rutinas).map((x) => x.clase)).toEqual(["falta_captura"]);
  });
});
