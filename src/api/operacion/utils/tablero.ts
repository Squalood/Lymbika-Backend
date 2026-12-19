/**
 * Tablero del Dr. Parra (dic-2026): lo que necesita saber cada semana, por
 * frente, calculado solo de la actividad del equipo. Sin IA.
 *
 * - Atención y comercial: llamadas y mensajes, consultas, estudios,
 *   prospectos a cirugía y su seguimiento (registros del equipo y casos).
 * - Control: regulación (proyectos y lo que falta), si el equipo tiene sus
 *   tareas, puntos físicos.
 * - POS y red: productos sin precio, proveedores, estudios y combos.
 *
 * Lo que no está en el sistema sale como «sin dato» y se vuelve una pregunta
 * para supervisión (nivel control): ella averigua o pide que se capture.
 * Las personas no están en el código: el frente dice el tema, no el nombre.
 */

import crypto from "node:crypto";
import { diaLocal, hoyLocal, sumarDias } from "../../case/utils/fechas";
import { cargarLotesPorCaducar, lineaTablero, porFarmacia } from "./caducidades";
import { entregar } from "./entregar";
import { cargarFarmacias, revisarFarmacia } from "./farmacias";
import { cargarEquipo, esSupervision, type Miembro } from "./equipo";
import type { Reporte } from "./rutinas";
import { cargarSnapshot, type CasoOp, type Snapshot } from "./snapshot";
import { contextoDeAsignacion, crearTareaServidor } from "./tareas";
import { ESTADOS_ABIERTOS } from "./tipos";

export type RegistroTablero = { tipo: string; dia: string; cantidad: number; datos: Record<string, unknown> | null };
export type ExtrasTablero = {
  registros: RegistroTablero[];
  /** null = no se pudo leer. */
  productos: { total: number; sinPrecio: number; sinPrecioMiembro: number } | null;
  proveedores: number | null;
  /** Línea de caducidades (caducidades.ts); null = no se pudo leer. */
  caducidades?: string | null;
  /** Revisión por farmacia (farmacias.ts). */
  farmacias?: Array<{ farmacia: string; lineas: string[] }> | null;
  /** Páginas publicadas de lymbika.com (null = no se pudo leer). */
  web?: { medicos: number; medicosConClinica: number; clinicas: number; clinicasDisenoNuevo: number } | null;
};

export type Linea = { texto: string; sinDato?: boolean };
/**
 * `supervision`: de lo que falta, lo que se le pregunta a supervisión. Desde
 * dic-2026 solo farmacia (POS) y regulatorio, que es lo que hace (pedido del
 * Dr. Parra); lo demás queda en el tablero de dirección, sin tarea.
 */
export type Frente = { clave: "atencion" | "control" | "pos" | "web"; titulo: string; lineas: Linea[]; faltan: string[]; supervision?: string[] };

/** Lo que se le pregunta a supervisión. */
export const paraSupervision = (t: Tablero) => t.frentes.flatMap((f) => f.supervision ?? []);
export type Tablero = { semana: { desde: string; hasta: string }; frentes: Frente[] };

const DIAS_SIN_SEGUIMIENTO = 7;
const abierta = (estado: string) => (ESTADOS_ABIERTOS as readonly string[]).includes(estado);
const esProspecto = (c: CasoOp) => c.abierto && (["yes", "unsure"].includes(c.surgeryIndicated ?? "") || ["cost", "schedule"].includes(c.intent ?? ""));

/** "12 (sem. anterior 8)" */
const conAnterior = (n: number, antes: number) => `${n} (semana anterior: ${antes})`;

function sumar(regs: RegistroTablero[], tipo: string, desde: string, hasta: string, filtro?: (d: Record<string, unknown>) => boolean) {
  return regs.filter((r) => r.tipo === tipo && r.dia >= desde && r.dia <= hasta && (!filtro || filtro(r.datos ?? {}))).reduce((a, r) => a + (r.cantidad || 1), 0);
}

function porEstado(regs: RegistroTablero[], tipo: string, desde: string, hasta: string) {
  const m = new Map<string, number>();
  for (const r of regs) if (r.tipo === tipo && r.dia >= desde && r.dia <= hasta) {
    const e = String(r.datos?.estado ?? "sin estado");
    m.set(e, (m.get(e) ?? 0) + (r.cantidad || 1));
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([e, n]) => `${n} ${e.replace(/_/g, " ")}`).join(", ");
}

/** Semana que se reporta: los 7 días que terminan ayer (el lunes, de lunes a domingo pasados). */
export function semanaDelTablero(hoy: string) {
  return { desde: sumarDias(hoy, -7), hasta: sumarDias(hoy, -1) };
}

export function calcularTablero(s: Snapshot, equipo: Miembro[], extras: ExtrasTablero, hoy: string): Tablero {
  const { desde, hasta } = semanaDelTablero(hoy);
  const aDesde = sumarDias(desde, -7);
  const aHasta = sumarDias(hasta, -7);
  const regs = extras.registros;
  const frentes: Frente[] = [];

  // ── Atención y comercial ──
  {
    const lineas: Linea[] = [];
    const faltan: string[] = [];
    const llamadas = sumar(regs, "mensajes", desde, hasta);
    const llamadasAntes = sumar(regs, "mensajes", aDesde, aHasta);
    if (llamadas || llamadasAntes) lineas.push({ texto: `Llamadas y mensajes atendidos: ${conAnterior(llamadas, llamadasAntes)}` });
    else {
      lineas.push({ texto: "Llamadas y mensajes: sin dato (nadie los registró)", sinDato: true });
      faltan.push("Nadie registró llamadas ni mensajes esta semana: confirmar quién los atiende y que los registre (Registros → Mensajes y llamadas).");
    }
    const consultas = sumar(regs, "consulta", desde, hasta);
    if (consultas) lineas.push({ texto: `Consultas: ${consultas} (${porEstado(regs, "consulta", desde, hasta)}); semana anterior: ${sumar(regs, "consulta", aDesde, aHasta)}` });
    else {
      lineas.push({ texto: "Consultas: sin dato", sinDato: true });
      faltan.push("No hay consultas registradas (incluidas las de Doctoralia): pedir que se registren en Registros → Consulta.");
    }
    const regEstudios = sumar(regs, "estudio", desde, hasta);
    const estudiosCasos = s.estudios.filter((e) => e.estado !== "cancelado").length;
    if (regEstudios) lineas.push({ texto: `Estudios coordinados: ${regEstudios} (${porEstado(regs, "estudio", desde, hasta)}); semana anterior: ${sumar(regs, "estudio", aDesde, aHasta)}` });
    else if (estudiosCasos) lineas.push({ texto: `Estudios: ${estudiosCasos} en casos abiertos; ninguno registrado esta semana` });
    else {
      lineas.push({ texto: "Estudios: sin dato", sinDato: true });
      faltan.push("No hay estudios registrados: confirmar si se coordinaron y que se registren.");
    }
    const prospectos = s.casos.filter(esProspecto);
    const nuevos = prospectos.filter((c) => diaLocal(c.createdAt) >= desde && diaLocal(c.createdAt) <= hasta).length;
    const limite = sumarDias(hoy, -DIAS_SIN_SEGUIMIENTO);
    const sinSeguimiento = prospectos.filter((c) => diaLocal(c.ultimaActividad ?? c.updatedAt) < limite);
    const accionVencida = prospectos.filter((c) => c.nextActionDue && c.nextActionDue < hoy);
    lineas.push({ texto: `Prospectos a cirugía: ${prospectos.length} abiertos, ${nuevos} nuevos en la semana` });
    lineas.push({
      texto: `Seguimiento: ${sinSeguimiento.length} sin contacto en ${DIAS_SIN_SEGUIMIENTO}+ días${sinSeguimiento.length ? ` (${sinSeguimiento.slice(0, 6).map((c) => c.folio).join(", ")}${sinSeguimiento.length > 6 ? "…" : ""})` : ""}; ${accionVencida.length} con la siguiente acción vencida`,
    });
    const cot = sumar(regs, "cotizacion", desde, hasta);
    if (cot) lineas.push({ texto: `Cotizaciones y casos quirúrgicos: ${cot} (${porEstado(regs, "cotizacion", desde, hasta)})` });
    frentes.push({ clave: "atencion", titulo: "Atención y comercial", lineas, faltan });
  }

  // ── Control: regulación, tareas del equipo, puntos físicos ──
  {
    const lineas: Linea[] = [];
    const faltan: string[] = [];
    const regulacion: string[] = [];
    const proyectos = (s.proyectos ?? []).filter((p) => p.estado !== "cerrado");
    if (!proyectos.length) {
      lineas.push({ texto: "Regulación: sin proyectos abiertos", sinDato: true });
      regulacion.push("No hay proyectos de regulación abiertos: confirmar en qué va cada trámite y capturar lo que falta como requisitos.");
    }
    for (const p of proyectos) {
      const req = s.tareas.filter((t) => t.proyecto === p.clave && t.estado !== "cancelada");
      const pend = req.filter((t) => abierta(t.estado));
      const vencidos = pend.filter((t) => t.vencimiento && t.vencimiento < hoy);
      if (!req.length) {
        lineas.push({ texto: `${p.nombre}: sin requisitos capturados`, sinDato: true });
        regulacion.push(`${p.nombre}: capturar qué falta (cada requisito con fecha).`);
        continue;
      }
      lineas.push({
        texto: `${p.nombre}: ${req.length - pend.length} de ${req.length} requisitos listos${vencidos.length ? `, ${vencidos.length} vencidos` : ""}${pend.length ? `. Falta: ${pend.slice(0, 3).map((t) => t.titulo).join("; ")}${pend.length > 3 ? "…" : ""}` : ""}`,
      });
    }
    const conJornada = equipo.filter((m) => m.horasJornada > 0 && m.nivel !== "direccion");
    const sinTareas = conJornada.filter((m) => !s.tareas.some((t) => t.responsableId === m.id && abierta(t.estado)));
    const conVencidas = conJornada.filter((m) => s.tareas.some((t) => t.responsableId === m.id && abierta(t.estado) && t.vencimiento && t.vencimiento < hoy));
    const cerradas = s.tareas.filter((t) => t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) >= desde && diaLocal(t.completadaEn) <= hasta).length;
    lineas.push({
      texto: `Equipo: ${conJornada.length - sinTareas.length} de ${conJornada.length} con tareas; ${cerradas} cerradas en la semana; ${conVencidas.length} con vencidas${sinTareas.length ? `. Sin tareas: ${sinTareas.map((m) => m.nombre.split(" ")[0]).join(", ")}` : ""}`,
    });
    if (sinTareas.length) faltan.push(`Sin tareas abiertas: ${sinTareas.map((m) => m.nombre.split(" ")[0]).join(", ")}. Preguntar en qué están y que lo registren.`);
    lineas.push({ texto: "Puntos físicos: sin dato (no hay revisión por punto en el sistema)", sinDato: true });
    faltan.push("Puntos físicos: revisar cada punto y capturar lo que falta (insumos, personal, permisos, señalización) como tareas con fecha.");
    frentes.push({ clave: "control", titulo: "Control: regulación, equipo y puntos", lineas, faltan: [...regulacion, ...faltan], supervision: regulacion });
  }

  // ── POS y red ──
  {
    const lineas: Linea[] = [];
    const faltan: string[] = [];
    const p = extras.productos;
    if (p) {
      lineas.push({ texto: `Precios: ${p.total - p.sinPrecio} de ${p.total} productos con precio; ${p.sinPrecioMiembro} sin precio de miembro` });
      if (p.sinPrecio) faltan.push(`${p.sinPrecio} productos sin precio en el POS: completarlos.`);
    } else lineas.push({ texto: "Precios: sin dato", sinDato: true });
    if (extras.caducidades) lineas.push({ texto: extras.caducidades });
    for (const f of extras.farmacias ?? []) for (const l of f.lineas) lineas.push({ texto: `${f.farmacia} · ${l}` });
    if (extras.proveedores != null) lineas.push({ texto: `Proveedores dados de alta: ${extras.proveedores}` });
    faltan.push("Proveedores: confirmar cuáles faltan (laboratorio, imagen, insumos, cirujanos de la red) y darlos de alta.");
    lineas.push({ texto: "Estudios de imagen y combos de laboratorio en el POS: sin dato (aún no se capturan)", sinDato: true });
    faltan.push("Estudios de imagen y combos de laboratorio: reunir la lista con precios para cargarla al POS.");
    frentes.push({ clave: "pos", titulo: "POS y red", lineas, faltan, supervision: faltan });
  }

  // ── Plataforma y web (lymbika.com) ──
  {
    const lineas: Linea[] = [];
    const faltan: string[] = [];
    const w = extras.web;
    if (w) {
      lineas.push({ texto: `Perfiles de clínica: ${w.medicosConClinica} de ${w.medicos} médicos publicados tienen su perfil de clínica` });
      if (w.medicosConClinica < w.medicos) faltan.push(`${w.medicos - w.medicosConClinica} médicos sin perfil de clínica en lymbika.com: crearlos.`);
      lineas.push({ texto: `Clínicas con el diseño nuevo (clínica virtual): ${w.clinicasDisenoNuevo} de ${w.clinicas}` });
      if (w.clinicasDisenoNuevo < w.clinicas) faltan.push(`${w.clinicas - w.clinicasDisenoNuevo} clínicas sin el diseño nuevo de clínica virtual: pasarlas.`);
    } else lineas.push({ texto: "Perfiles de clínica y clínicas: sin dato", sinDato: true });
    frentes.push({ clave: "web", titulo: "Plataforma y web", lineas, faltan });
  }

  return { semana: { desde, hasta }, frentes };
}

/** Texto para el panel y el correo. */
export function textoTablero(t: Tablero): string {
  const out = [`Tablero de la semana ${t.semana.desde} a ${t.semana.hasta}`, ""];
  for (const f of t.frentes) {
    out.push(f.titulo.toUpperCase());
    for (const l of f.lineas) out.push(`• ${l.texto}`);
    out.push("");
  }
  const sup = paraSupervision(t);
  const resto = t.frentes.flatMap((f) => f.faltan.filter((x) => !(f.supervision ?? []).includes(x)));
  if (sup.length) out.push(`Lo que falta: ${sup.length} preguntas enviadas a supervisión (farmacia y regulatorio).`);
  if (resto.length) out.push(`Para dirección: ${resto.join(" ")}`);
  return out.join("\n").trim();
}

/** A quién van las preguntas: supervisión (nivel control); si no hay, nadie (solo se reporta). */
export const supervisionDe = (equipo: Miembro[]) => equipo.find(esSupervision) ?? null;

// ── Ejecución (lunes, y a mano desde rutinas) ─────────────────────────────

export async function cargarExtrasTablero(strapi: any, hoy: string): Promise<ExtrasTablero> {
  const desde = sumarDias(hoy, -14);
  const filas = await strapi.db.query("api::actividad.actividad").findMany({
    where: { tipoRegistro: { $notNull: true }, dia: { $gte: desde } },
    select: ["tipoRegistro", "dia", "cantidad", "datos"],
    limit: 100000,
  });
  const registros = filas.map((r: any) => ({ tipo: r.tipoRegistro, dia: String(r.dia ?? ""), cantidad: Number(r.cantidad ?? 1) || 1, datos: r.datos ?? null }));
  let productos: ExtrasTablero["productos"] = null;
  try {
    const ps = await strapi.db.query("api::product.product").findMany({ where: { publishedAt: { $notNull: true } }, select: ["price", "priceMember"], limit: 100000 });
    const sin = (v: unknown) => v == null || Number(v) <= 0;
    productos = { total: ps.length, sinPrecio: ps.filter((x: any) => sin(x.price)).length, sinPrecioMiembro: ps.filter((x: any) => sin(x.priceMember)).length };
  } catch {
    productos = null;
  }
  let proveedores: number | null = null;
  try {
    proveedores = await strapi.db.query("api::proveedor.proveedor").count({});
  } catch {
    proveedores = null;
  }
  let web: ExtrasTablero["web"] = null;
  try {
    const pub = { publishedAt: { $notNull: true } };
    const [docs, clinicas] = await Promise.all([
      strapi.db.query("api::doctor.doctor").findMany({ where: pub, select: ["id"], populate: { clinic: { select: ["id"] } }, limit: 100000 }),
      strapi.db.query("api::clinic.clinic").findMany({ where: pub, select: ["disenoNuevo"], limit: 100000 }),
    ]);
    web = {
      medicos: docs.length,
      medicosConClinica: docs.filter((d: any) => d.clinic?.id).length,
      clinicas: clinicas.length,
      clinicasDisenoNuevo: clinicas.filter((c: any) => c.disenoNuevo === true).length,
    };
  } catch {
    web = null;
  }
  let caducidades: string | null = null;
  try {
    caducidades = lineaTablero(porFarmacia(await cargarLotesPorCaducar(strapi, hoy), hoy));
  } catch {
    caducidades = null;
  }
  let farmacias: ExtrasTablero["farmacias"] = null;
  try {
    farmacias = (await cargarFarmacias(strapi, hoy)).map((f) => revisarFarmacia(f, hoy));
  } catch {
    farmacias = null;
  }
  return { registros, productos, proveedores, web, caducidades, farmacias };
}

export function reporteTablero(t: Tablero): Reporte {
  const items = t.frentes.flatMap((f, i) => f.lineas.map((l, j) => ({ texto: `${f.titulo} · ${l.texto}`, impacto: 100 - i * 10 - j })));
  const sup = paraSupervision(t);
  const resto = t.frentes.flatMap((f) => f.faltan.filter((x) => !(f.supervision ?? []).includes(x)));
  return {
    titulo: `Tablero · semana ${t.semana.desde} a ${t.semana.hasta}`,
    items,
    notas: [
      ...(sup.length ? [`Farmacia y regulatorio: ${sup.length} pendientes se le preguntaron a supervisión.`] : []),
      ...resto.map((x) => `Falta: ${x}`),
    ],
    datos: { tablero: t },
  };
}

const clave = (texto: string) => crypto.createHash("sha1").update(texto.replace(/\d+/g, "#")).digest("hex").slice(0, 10);

/**
 * Calcula el tablero, lo entrega a dirección general y le deja a supervisión
 * una tarea por cada cosa que falta (una por semana: opKey con el lunes).
 */
export async function ejecutarTablero(strapi: any, opciones: { ahora?: Date; repetir?: boolean } = {}) {
  const ahora = opciones.ahora ?? new Date();
  const hoy = hoyLocal(ahora);
  const [s, equipo, extras] = await Promise.all([cargarSnapshot(strapi, hoy), cargarEquipo(strapi), cargarExtrasTablero(strapi, hoy)]);
  const t = calcularTablero(s, equipo, extras, hoy);
  const reporte = reporteTablero(t);
  let entregas = 0;
  for (const m of equipo.filter((x) => x.nivel === "direccion")) {
    const base = `tablero:${m.documentId}:${t.semana.desde}`;
    const r = await entregar(strapi, m, "tablero", hoy, reporte, opciones.repetir ? `${base}:manual:${ahora.getTime()}` : base, reporte);
    if (r.creada) entregas++;
  }
  const sup = supervisionDe(equipo);
  let preguntas = 0;
  if (sup) {
    const ctx = await contextoDeAsignacion(strapi, hoy);
    for (const f of t.frentes) for (const falta of f.supervision ?? []) {
      const r = await crearTareaServidor(
        strapi,
        {
          titulo: `Tablero: ${falta}`.slice(0, 200),
          tipo: "control",
          origen: "agente",
          prioridad: "normal",
          vencimiento: sumarDias(hoy, 2),
          motivo: `Del tablero semanal del Dr. Parra (${f.titulo}). Averigua con quien corresponda o pide que se capture; el asistente puede ayudar a capturarlo.`,
          opKey: `tablero:falta:${t.semana.desde}:${clave(falta)}`,
          responsableFijoId: sup.id,
        },
        ctx,
      );
      if (r.creada) preguntas++;
    }
  }
  return { semana: t.semana, entregas, preguntas, supervision: sup ? sup.nombre : null, texto: textoTablero(t) };
}
