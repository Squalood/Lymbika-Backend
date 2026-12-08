/**
 * Rutinas del agente (encargo LOS, puntos 2, 10, 11, 14, 15 y 16): brief,
 * excepciones, pregunta de seguimiento, reporte del día, supervisión para
 * control, planeación del lunes y WBR del viernes.
 *
 * Funciones puras sobre la foto de la operación (snapshot.ts). Sin IA y sin
 * nombres de pacientes: solo folios (regla 12). Lo que no está en el sistema
 * se reporta como "ND", nunca como cero.
 */

import { enCorreo, tareaEnCorreo } from "./modo-correo";
import { diaLocal, sumarDias } from "../../case/utils/fechas";
import { ultimoAvance } from "./jornada";
import { cargaMinutos, capacidadMinutos, coordinacionMedica, esOperativo, esSupervision, type Miembro } from "./equipo";
import { itemsProyectos } from "./proyectos";
import { avisoEquipo, diasAtraso, itemsDireccion, porPersona, textoDias, vencidosDelEquipo, DIAS_EQUIPO } from "./vencidos";
import { casosSinMovimiento, contactosDelDia, cumplimientoPorPersona, listaRosa, type RutinaEsperada } from "./jornada";
import type { CasoOp, EstudioOp, Snapshot, TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";
import { itemsConstruccion, type Construccion, type PropuestaViernes } from "./semana";

export type Item = {
  texto: string;
  folio?: string | null;
  caso?: string | null; // documentId
  tarea?: string | null; // documentId
  impacto: number;
  pregunta?: string;
  siguientePaso?: string;
};

export type Reporte = { titulo: string; items: Item[]; notas?: string[]; datos?: Record<string, unknown> };

const ND = "ND";
const abierta = (t: TareaOp) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado);
const esProspecto = (c: CasoOp) =>
  c.abierto && (["yes", "unsure"].includes(c.surgeryIndicated ?? "") || ["cost", "schedule"].includes(c.intent ?? ""));
const sinResultado = (e: EstudioOp) => ["solicitado", "agendado", "realizado"].includes(e.estado);
const diaCirugia = (c: CasoOp) => (c.surgeryDate ? diaLocal(c.surgeryDate) : null);
const ref = (folio: string | null | undefined) => folio ?? "sin caso";

/** Etiqueta para una tarea; si es confidencial y el lector no la ve, sin detalle. */
function textoTarea(t: TareaOp, veConfidencial: boolean) {
  if (t.confidencial && !veConfidencial) return "Tarea confidencial";
  if (enCorreo()) return tareaEnCorreo(t);
  // Sin repetir el folio si el título ya lo trae ("Retomar LYM-…: 48 h sin movimiento").
  return t.folio && !t.titulo.includes(t.folio) ? `${t.folio}: ${t.titulo}` : t.titulo;
}

function ordenar(items: Item[]) {
  return items.sort((a, b) => b.impacto - a.impacto);
}

function dedupe(items: Item[]) {
  const vistos = new Set<string>();
  return items.filter((i) => {
    const k = `${i.tarea ?? ""}|${i.caso ?? ""}|${i.texto}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

// ── Señales compartidas ─────────────────────────────────────────────────────

export function cirugiasEnRiesgo(s: Snapshot, hoy: string) {
  const res: Array<{ caso: CasoOp; motivo: string }> = [];
  for (const c of s.casos) {
    const dia = diaCirugia(c);
    if (!dia || c.estado === "closed_lost" || dia < hoy || dia > sumarDias(hoy, 7)) continue;
    const pendientes = s.estudios.filter((e) => e.casoDocumentId === c.documentId && e.requerido && sinResultado(e));
    if (pendientes.length && dia <= sumarDias(hoy, 3)) {
      res.push({ caso: c, motivo: `cirugía ${dia}: ${enCorreo() ? `${pendientes.length} estudio${pendientes.length === 1 ? "" : "s"}` : pendientes.map((e) => e.tipo).join(", ")} sin resultado` });
    }
  }
  return res;
}

/** Cirugías en 7 días con algo pendiente (estudios, confirmación; pago: ND). */
export function cirugiasConPendientes(s: Snapshot, hoy: string) {
  const res: Array<{ caso: CasoOp; pendientes: string[] }> = [];
  for (const c of s.casos) {
    const dia = diaCirugia(c);
    if (!dia || c.estado === "closed_lost" || dia < hoy || dia > sumarDias(hoy, 7)) continue;
    const pendientes: string[] = [];
    const est = s.estudios.filter((e) => e.casoDocumentId === c.documentId && e.requerido && sinResultado(e));
    if (est.length) pendientes.push(enCorreo() ? `${est.length} estudio${est.length === 1 ? "" : "s"} sin resultado` : `estudios sin resultado (${est.map((e) => e.tipo).join(", ")})`);
    if (!c.surgeryDateConfirmed) pendientes.push("fecha sin confirmar");
    if (pendientes.length) res.push({ caso: c, pendientes: [...pendientes, `pago: ${ND}`] });
  }
  return res;
}

export function prospectosSinContacto(s: Snapshot, hoy: string) {
  const limite = `${sumarDias(hoy, -3)}T23:59:59.999Z`;
  return s.casos
    .filter(esProspecto)
    .filter((c) => (c.ultimaActividad ?? c.updatedAt) < limite || (c.quotePresented && c.estado === "in_decision" && c.updatedAt < limite))
    .map((c) => ({
      caso: c,
      siguientePaso:
        c.quotePresented && c.estado === "in_decision"
          ? "Llamar para conocer la decisión sobre la cotización"
          : "Retomar contacto por WhatsApp o llamada y definir siguiente paso",
    }));
}

/** Casos detenidos por un estudio: estudio vencido sin resultado. */
export function detenidosPorEstudio(s: Snapshot, hoy: string) {
  const ids = new Set(
    s.estudios.filter((e) => sinResultado(e) && e.fechaPrometida && e.fechaPrometida < hoy).map((e) => e.casoDocumentId),
  );
  return s.casos.filter((c) => c.abierto && ids.has(c.documentId));
}

// ── Brief (9:00 o inicio del bloque) ────────────────────────────────────────

export function brief(m: Miembro, s: Snapshot, hoy: string, ahora: Date, equipo: Miembro[] = []): Reporte | null {
  const items: Item[] = [];
  const esDireccion = m.nivel === "direccion" || m.nivel === "direccion_medica";
  // Proyectos abiertos (Regulatorio Farma RC): arriba del brief de supervisión y de dirección hasta que se cierren.
  const proyectos = esSupervision(m) || esDireccion ? itemsProyectos(s, hoy) : [];
  // Vencidos de 7+ días del equipo: a dirección, cada día hasta que se resuelvan.
  const vencidos7 = esDireccion ? itemsDireccion(s, equipo, hoy, m.veConfidencial) : [];
  const mias = s.tareas.filter((t) => t.responsableId === m.id && abierta(t));
  const casosMios = s.casos.filter((c) => c.abierto && c.ownerId === m.id);
  const esDatos = m.areas.includes("datos") && m.nivel === "tecnico";

  for (const t of mias.filter((t) => t.aceptacion === "pendiente_aceptacion")) {
    items.push({ texto: `Por aceptar: ${textoTarea(t, true)}`, folio: t.folio, caso: t.casoDocumentId, tarea: t.documentId, impacto: 85 });
  }
  for (const t of mias.filter((t) => t.aceptacion !== "pendiente_aceptacion" && (!t.vencimiento || t.vencimiento <= hoy))) {
    const vencida = t.vencimiento && t.vencimiento < hoy;
    items.push({
      texto: `${vencida ? `Vencida, ${textoDias(diasAtraso(t, hoy))}` : "Hoy"}: ${textoTarea(t, true)}${t.estado === "bloqueada" ? " [bloqueada]" : ""}`,
      folio: t.folio,
      caso: t.casoDocumentId,
      tarea: t.documentId,
      impacto: (t.prioridad === "urgente" ? 95 : t.prioridad === "alta" ? 80 : 60) + (vencida ? 10 : 0),
    });
  }
  for (const c of casosMios) {
    const vence = c.nextActionDue && c.nextActionDue <= hoy;
    const revisar = c.nextReviewDate && c.nextReviewDate <= hoy;
    if (vence || revisar) {
      items.push({
        texto: `${c.folio}: ${enCorreo() ? (c.nextAction ? "siguiente paso" : "sin siguiente paso") : (c.nextAction ?? "sin siguiente paso")} (${vence ? `vence ${c.nextActionDue}` : `revisión ${c.nextReviewDate}`})`,
        folio: c.folio,
        caso: c.documentId,
        impacto: c.priority === "urgent" || c.emergencyFlag ? 100 : vence && c.nextActionDue! < hoy ? 70 : 55,
      });
    }
  }

  if (esDatos) {
    // Punto 2: para datos/técnico, máximo 5 puntos.
    const tecnicos: Item[] = [...items];
    const sinCanal = s.casos.filter((c) => c.abierto && !c.channel);
    if (sinCanal.length) tecnicos.push({ texto: `Datos inconsistentes: ${sinCanal.length} casos abiertos sin canal (${sinCanal.slice(0, 3).map((c) => c.folio).join(", ")})`, impacto: 50 });
    const perdidosSinMotivo = s.casos.filter((c) => c.estado === "closed_lost" && !c.closeReason);
    if (perdidosSinMotivo.length) tecnicos.push({ texto: `Datos inconsistentes: ${perdidosSinMotivo.length} casos perdidos sin motivo de cierre`, impacto: 45 });
    const cirugiaPasada = s.casos.filter((c) => c.estado === "scheduled" && diaCirugia(c) && diaCirugia(c)! < hoy);
    if (cirugiaPasada.length) tecnicos.push({ texto: `Datos inconsistentes: ${cirugiaPasada.length} casos programados con fecha de cirugía pasada (${cirugiaPasada.slice(0, 3).map((c) => c.folio).join(", ")})`, impacto: 55 });
    const sinResponsable = s.tareas.filter((t) => abierta(t) && !t.responsableId);
    if (sinResponsable.length) tecnicos.push({ texto: `Sistema: ${sinResponsable.length} tareas abiertas sin responsable`, impacto: 40 });
    return { titulo: `Brief de ${m.nombre} · ${hoy}`, items: ordenar(dedupe(tecnicos)).slice(0, 5) };
  }

  if (m.nivel === "direccion") {
    // Solo decisiones y excepciones de su nivel.
    const decisiones = items.filter((i) => s.tareas.find((t) => t.documentId === i.tarea)?.tipo === "decision_direccion");
    const todo = [...proyectos, ...ordenar(decisiones), ...vencidos7];
    if (!todo.length) return null;
    // Proyectos primero (van "arriba" por pedido), luego decisiones y vencidos de 7+ días.
    return { titulo: `Decisiones pendientes · ${hoy}`, items: todo };
  }

  // Trabajo del área (puntos 14, 15, 16).
  const relleno: Item[] = [];
  if (m.areas.includes("cotizaciones")) {
    for (const r of cirugiasEnRiesgo(s, hoy)) {
      items.push({ texto: `Cirugía en riesgo ${r.caso.folio}: ${r.motivo}`, folio: r.caso.folio, caso: r.caso.documentId, impacto: 98, siguientePaso: "Conseguir el resultado o reprogramar" });
    }
    for (const e of s.estudios.filter((e) => sinResultado(e) && (!e.fechaPrometida || e.fechaPrometida < hoy))) {
      items.push({
        texto: `Estudio ${e.fechaPrometida ? `vencido (${e.fechaPrometida})` : "sin fecha"}: ${ref(e.folio)} ${enCorreo() ? "estudio" : e.tipo} — ${e.estado}`,
        folio: e.folio,
        caso: e.casoDocumentId,
        impacto: e.fechaPrometida ? 65 : 45,
        siguientePaso: "Confirmar con el laboratorio la fecha del resultado",
      });
    }
    for (const r of cirugiasConPendientes(s, hoy)) {
      relleno.push({ texto: `Cirugía ${diaCirugia(r.caso)} ${r.caso.folio}: ${r.pendientes.join("; ")}`, folio: r.caso.folio, caso: r.caso.documentId, impacto: 75 });
    }
  }
  if (m.areas.includes("seguimiento")) {
    for (const c of detenidosPorEstudio(s, hoy)) {
      items.push({ texto: `${c.folio} detenido por un estudio sin resultado`, folio: c.folio, caso: c.documentId, impacto: 62, siguientePaso: "Avisar al paciente y coordinar con cotizaciones" });
    }
    for (const r of cirugiasConPendientes(s, hoy)) {
      relleno.push({ texto: `Paciente con cirugía ${diaCirugia(r.caso)} (${r.caso.folio}): ${r.pendientes.join("; ")}`, folio: r.caso.folio, caso: r.caso.documentId, impacto: 70 });
    }
  }
  // Prospectos: los del responsable; los que no tienen, para seguimiento.
  for (const p of prospectosSinContacto(s, hoy)) {
    const mio = p.caso.ownerId === m.id || (!p.caso.ownerId && m.areas.includes("seguimiento"));
    if (mio) items.push({ texto: `Prospecto sin contacto o cotización sin respuesta: ${p.caso.folio}`, folio: p.caso.folio, caso: p.caso.documentId, impacto: 58, siguientePaso: p.siguientePaso });
    else if (m.areas.includes("seguimiento") || m.areas.includes("agenda")) relleno.push({ texto: `Prospecto sin contacto: ${p.caso.folio}`, folio: p.caso.folio, caso: p.caso.documentId, impacto: 30, siguientePaso: p.siguientePaso });
  }
  if (m.veConfidencial && m.areas.includes("administracion")) {
    if (s.facturas) {
      const pend = s.facturas.filter((f) => f.estado === "emitida" && f.estadoPago !== "pagada");
      if (pend.length) relleno.push({ texto: `Administración: ${pend.length} facturas emitidas pendientes de pago`, impacto: 50 });
    }
    relleno.push({ texto: `Administración: pagos y depósitos por conciliar — ${ND} (no están en el sistema)`, impacto: 20 });
  }
  if (m.areas.includes("control")) {
    const sobre = s.tareas.filter((t) => abierta(t) && !t.responsableId && t.sugeridoId);
    if (sobre.length) relleno.push({ texto: `Control: ${sobre.length} tareas sin asignar por sobrecarga`, impacto: 60, pregunta: "¿A quién se reasignan?" });
    const vencidasEquipo = s.tareas.filter((t) => abierta(t) && t.vencimiento && t.vencimiento < hoy);
    if (vencidasEquipo.length) relleno.push({ texto: `Control: ${vencidasEquipo.length} tareas vencidas en el equipo`, impacto: 55 });
  }
  if (m.areas.includes("agenda")) {
    for (const c of s.casos.filter((c) => c.abierto && diaCirugia(c) && diaCirugia(c)! >= hoy && diaCirugia(c)! <= sumarDias(hoy, 7))) {
      relleno.push({ texto: `Agenda de cirugía ${diaCirugia(c)} (${c.folio}): confirmar hora, hospital y cita previa`, folio: c.folio, caso: c.documentId, impacto: 45 });
    }
    for (const c of s.casos.filter((c) => c.surgeryDate && c.estado !== "closed_lost")) {
      for (const n of [7, 30]) {
        const dia = sumarDias(diaCirugia(c)!, n);
        if (dia > hoy && dia <= sumarDias(hoy, 3)) relleno.push({ texto: `Revisión postoperatoria día ${n} de ${c.folio} el ${dia}: agendar cita`, folio: c.folio, caso: c.documentId, impacto: 40 });
      }
    }
    for (const c of s.casos.filter((c) => c.abierto && c.nextReviewDate && c.nextReviewDate > hoy && c.nextReviewDate <= sumarDias(hoy, 2))) {
      relleno.push({ texto: `Revisión programada ${c.nextReviewDate} de ${c.folio}: confirmar cita`, folio: c.folio, caso: c.documentId, impacto: 35 });
    }
  }
  // Lo clínico del día es de quien coordina (delega y da seguimiento); sin nadie configurado, de dirección médica.
  const coordina = equipo.length ? coordinacionMedica(equipo).some((x) => x.id === m.id) : m.areas.includes("direccion_medica");
  // La fuente de verdad es el trabajo abierto: un caso con tarea abierta ya lo lleva alguien.
  const conTrabajo = new Set(s.tareas.filter((t) => t.casoDocumentId && abierta(t)).map((t) => t.casoDocumentId!));
  if (coordina) {
    const quietos = s.casos.filter((c) => c.abierto && !conTrabajo.has(c.documentId));
    if (quietos.length)
      items.push({ texto: `${quietos.length === 1 ? "1 caso" : `${quietos.length} casos`} sin nadie trabajándolo`, impacto: 60, siguientePaso: "Delegar con «Coordinar este caso» o cerrarlos" });
    for (const r of cirugiasEnRiesgo(s, hoy)) {
      items.push({ texto: `Cirugía en riesgo ${r.caso.folio}: ${r.motivo}`, folio: r.caso.folio, caso: r.caso.documentId, impacto: 90, siguientePaso: "Decidir si se reprograma" });
    }
    for (const c of s.casos.filter((c) => c.abierto && (c.emergencyFlag || c.priority === "urgent"))) {
      items.push({ texto: `Urgente abierto: ${c.folio}`, folio: c.folio, caso: c.documentId, impacto: 95, siguientePaso: "Confirmar valoración clínica" });
    }
    for (const c of s.casos.filter((c) => c.abierto && diaCirugia(c) && diaCirugia(c)! >= hoy && diaCirugia(c)! <= sumarDias(hoy, 7))) {
      if (conTrabajo.has(c.documentId)) continue;
      relleno.push({ texto: `Cirugía ${diaCirugia(c)} ${c.folio} (${c.especialista ?? "sin especialista"}, ${c.hospital ?? "sin hospital"}): visto bueno médico`, folio: c.folio, caso: c.documentId, impacto: 50 });
    }
    for (const c of s.casos.filter((c) => c.abierto && !conTrabajo.has(c.documentId) && c.surgeryIndicated === "unsure")) {
      relleno.push({ texto: `${c.folio}: indicación quirúrgica sin definir`, folio: c.folio, caso: c.documentId, impacto: 40, siguientePaso: "Revisar con el especialista" });
    }
  }
  if (m.areas.includes("control")) {
    const hace24 = new Date(ahora.getTime() - 24 * 3600_000).toISOString();
    const bloqueos = s.tareas.filter((t) => t.estado === "bloqueada" && t.bloqueadaDesde && t.bloqueadaDesde < hace24);
    if (bloqueos.length) relleno.push({ texto: `Control: ${bloqueos.length} bloqueo${bloqueos.length === 1 ? "" : "s"} de más de 24 h`, impacto: 58, pregunta: "¿Qué se necesita para desbloquear y de quién?" });
    const porAceptar = s.tareas.filter((t) => abierta(t) && t.aceptacion === "pendiente_aceptacion");
    if (porAceptar.length) relleno.push({ texto: `Control: ${porAceptar.length} traspaso${porAceptar.length === 1 ? "" : "s"} sin aceptar`, impacto: 45 });
    const sinEvidencia = s.tareas.filter((t) => t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) === hoy && !t.evidencia);
    if (sinEvidencia.length) relleno.push({ texto: `Control: ${sinEvidencia.length} tarea${sinEvidencia.length === 1 ? "" : "s"} completada${sinEvidencia.length === 1 ? "" : "s"} hoy sin evidencia`, impacto: 42 });
    const sinNadie = s.casos.filter((c) => c.abierto && !conTrabajo.has(c.documentId));
    if (sinNadie.length) relleno.push({ texto: `Control: ${sinNadie.length} casos activos sin nadie trabajándolos`, impacto: 40 });
  }

  if (m.areas.includes("control")) {
    const aviso = avisoEquipo(s, equipo, hoy, m.veConfidencial);
    if (aviso) items.push(aviso);
  }
  items.push(...vencidos7);
  let lista = ordenar(dedupe(items));
  if (lista.length < 5) lista = [...lista, ...ordenar(dedupe(relleno)).filter((r) => !lista.some((i) => i.texto === r.texto))].slice(0, Math.max(5, lista.length));
  const notas = lista.length < 5 ? [`Solo hay ${lista.length} pendientes reales en tu área hoy.`] : undefined;
  if (!lista.length && !proyectos.length && !esOperativo(m)) return null;
  // Los proyectos van arriba siempre, fuera del orden por impacto y del tope de 10.
  return { titulo: `Brief de ${m.nombre} · ${hoy}`, items: [...proyectos, ...lista].slice(0, 10), notas };
}

// ── Excepciones (13:30): solo si hay algo ───────────────────────────────────

export function excepciones(m: Miembro, s: Snapshot, hoy: string): Reporte | null {
  const items: Item[] = [];
  for (const t of s.tareas.filter((t) => t.responsableId === m.id && abierta(t))) {
    if (t.estado === "bloqueada") items.push({ texto: `Bloqueada: ${textoTarea(t, true)}`, folio: t.folio, tarea: t.documentId, caso: t.casoDocumentId, impacto: 80 });
    else if (t.vencimiento && t.vencimiento < hoy) items.push({ texto: `Vencida, ${textoDias(diasAtraso(t, hoy))}: ${textoTarea(t, true)}`, folio: t.folio, tarea: t.documentId, caso: t.casoDocumentId, impacto: 70 });
  }
  const urgentesHoy = s.casos.filter(
    (c) => c.abierto && (c.priority === "urgent" || c.emergencyFlag) && diaLocal(c.createdAt) === hoy,
  );
  for (const c of urgentesHoy) {
    const mio = c.ownerId === m.id || (!c.ownerId && m.areas.includes("seguimiento")) || m.areas.includes("direccion_medica");
    if (mio) items.push({ texto: `Urgente nuevo: ${c.folio}`, folio: c.folio, caso: c.documentId, impacto: 100 });
  }
  if (!items.length) return null;
  return { titulo: `Excepciones · ${hoy}`, items: ordenar(dedupe(items)) };
}

// ── Recordatorio para entrar (2 h después de empezar, solo si no hay avance) ─

/**
 * Un empujón amable, no un reporte: si a las 2 h de su jornada la persona no
 * ha registrado ningún avance (empezar o cerrar una tarea, un registro, una
 * respuesta) y tiene pendientes, le llega un correo corto con lo primero que
 * toca. Si ya avanzó o no tiene pendientes, no sale nada.
 */
export function recordatorio(m: Miembro, s: Snapshot, hoy: string): Reporte | null {
  if (ultimoAvance(m, s, hoy)) return null;
  const pendientes = s.tareas
    .filter((t) => t.responsableId === m.id && abierta(t) && (!t.vencimiento || t.vencimiento <= hoy))
    .sort((a, b) => (a.vencimiento ?? "9").localeCompare(b.vencimiento ?? "9"));
  if (!pendientes.length) return null;
  return {
    titulo: `Tienes ${pendientes.length} ${pendientes.length === 1 ? "pendiente" : "pendientes"} hoy`,
    items: pendientes.slice(0, 3).map((t) => ({ texto: textoTarea(t, true), folio: t.folio, caso: t.casoDocumentId, tarea: t.documentId, impacto: 50 })),
  };
}

// ── Pregunta de seguimiento (13:30 y 17:00, dentro del horario) ─────────────

export function pregunta(m: Miembro, s: Snapshot, hoy: string): Reporte | null {
  const pendientes = s.tareas
    .filter((t) => t.responsableId === m.id && abierta(t) && (!t.vencimiento || t.vencimiento <= hoy))
    .sort((a, b) => (a.vencimiento ?? "").localeCompare(b.vencimiento ?? ""))
    .slice(0, 10);
  if (!pendientes.length) return null;
  const lista = pendientes.map((t) => textoTarea(t, true)).join("; ");
  return {
    titulo: `Seguimiento · ${hoy}`,
    items: pendientes.map((t) => ({ texto: textoTarea(t, true), folio: t.folio, tarea: t.documentId, caso: t.casoDocumentId, impacto: 50 })),
    notas: [`Tienes ${pendientes.length} pendiente${pendientes.length === 1 ? "" : "s"} de hoy: ${lista}. ¿Qué avanzaste en cada uno?`],
  };
}

// ── Reporte del día (17:00) desde la bitácora ───────────────────────────────

export function reporteDia(m: Miembro, s: Snapshot, hoy: string): Reporte {
  const completadas = s.tareas.filter((t) => t.responsableId === m.id && t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) === hoy);
  const actividadHoy = s.actividades.filter((a) => a.autorId === m.id && diaLocal(a.fecha) === hoy);
  const pendientes = s.tareas.filter((t) => t.responsableId === m.id && abierta(t) && (!t.vencimiento || t.vencimiento <= hoy));
  const items: Item[] = [
    ...completadas.map((t) => ({ texto: `Completado: ${textoTarea(t, true)}${t.evidencia ? "" : " (sin evidencia)"}`, folio: t.folio, tarea: t.documentId, impacto: 30 })),
    ...pendientes.map((t) => {
      const caso = s.casos.find((c) => c.documentId === t.casoDocumentId);
      return {
        texto: `Pendiente: ${textoTarea(t, true)}`,
        folio: t.folio,
        tarea: t.documentId,
        impacto: 60,
        siguientePaso: enCorreo() ? undefined : (caso?.nextAction ?? t.titulo),
      };
    }),
  ];
  const folios = [...new Set(actividadHoy.map((a) => a.folio).filter(Boolean))];
  return {
    titulo: `Reporte del día de ${m.nombre} · ${hoy}`,
    items: ordenar(items),
    datos: { completadas: completadas.length, pendientes: pendientes.length, registrosEnBitacora: actividadHoy.length },
    notas: [
      folios.length
        ? `En la bitácora: ${actividadHoy.length} registros en ${folios.join(", ")}.`
        : actividadHoy.length
          ? `En la bitácora: ${actividadHoy.length} registros.`
          : "Sin registros en la bitácora hoy.",
    ],
  };
}

// ── Supervisión para control (17:30): máximo 10, por impacto ────────────────

export function supervision(lector: Miembro, s: Snapshot, equipo: Miembro[], hoy: string, ahora: Date, rutinas: RutinaEsperada[] = []): Reporte {
  const nombre = (id: number | null) => (id == null ? "sin responsable" : (equipo.find((m) => m.id === id)?.nombre ?? "fuera del equipo"));
  const ve = lector.veConfidencial;
  const items: Item[] = [];
  const conActividadHoy = new Set(s.actividades.filter((a) => diaLocal(a.fecha) === hoy).map((a) => a.casoDocumentId));

  for (const c of s.casos.filter((c) => c.abierto && (c.emergencyFlag || c.priority === "urgent") && !conActividadHoy.has(c.documentId))) {
    items.push({ texto: `Urgente sin movimiento hoy: ${c.folio} (responsable: ${nombre(c.ownerId)})`, folio: c.folio, caso: c.documentId, impacto: 100, pregunta: `¿Quién está atendiendo ${c.folio} y qué se hizo hoy?` });
  }
  for (const r of cirugiasEnRiesgo(s, hoy)) {
    items.push({ texto: `Cirugía en riesgo ${r.caso.folio}: ${r.motivo}`, folio: r.caso.folio, caso: r.caso.documentId, impacto: 95, pregunta: `¿Cuándo llega el resultado para ${r.caso.folio} o hay que reprogramar?` });
  }
  // Compromisos vencidos por persona (lo confidencial, sin detalle).
  const vencidas = s.tareas.filter((t) => abierta(t) && t.vencimiento && t.vencimiento < hoy);
  const porPersona = new Map<number | null, TareaOp[]>();
  for (const t of vencidas) porPersona.set(t.responsableId, [...(porPersona.get(t.responsableId) ?? []), t]);
  for (const [id, ts] of porPersona) {
    const visibles = ts.filter((t) => ve || !t.confidencial);
    const conf = ts.length - visibles.length;
    const detalle = visibles.slice(0, 3).map((t) => `${textoTarea(t, ve)} (${textoDias(diasAtraso(t, hoy))})`).join("; ");
    items.push({
      texto: `${nombre(id)}: ${ts.length} compromiso${ts.length === 1 ? "" : "s"} vencido${ts.length === 1 ? "" : "s"}${detalle ? ` — ${detalle}` : ""}${conf ? ` (${conf} confidencial${conf === 1 ? "" : "es"} vencida${conf === 1 ? "" : "s"})` : ""}`,
      impacto: 80 + Math.min(ts.length, 9),
      pregunta: `¿Qué impide cerrar ${visibles[0] ? textoTarea(visibles[0], ve) : "esos pendientes"} y para cuándo queda?`,
    });
  }
  // Escalamiento de vencidos: a los 3 días, aviso en el resumen del equipo.
  const aviso3 = avisoEquipo(s, equipo, hoy, ve);
  if (aviso3) items.push(aviso3);
  const hace24 = new Date(ahora.getTime() - 24 * 3600_000).toISOString();
  for (const t of s.tareas.filter((t) => t.estado === "bloqueada" && t.bloqueadaDesde && t.bloqueadaDesde < hace24)) {
    items.push({ texto: `Bloqueo de más de 24 h: ${textoTarea(t, ve)} (${nombre(t.responsableId)})`, tarea: t.documentId, folio: ve || !t.confidencial ? t.folio : null, impacto: 72, pregunta: "¿Qué se necesita para desbloquearla y de quién?" });
  }
  // Quién no respondió el seguimiento de hoy.
  // Un solo punto con todos los que no respondieron: así caben las demás categorías en 10.
  const sinRespuesta = [...new Set(s.entregasHoy.filter((e) => e.tipo === "pregunta" && !e.respondida).map((e) => e.destinatarioId))]
    .filter((id) => id !== lector.id);
  if (sinRespuesta.length) {
    items.push({ texto: `No respondieron el seguimiento de hoy: ${sinRespuesta.map(nombre).join(", ")}`, impacto: 65, pregunta: "¿Qué avanzaste hoy en cada uno de tus pendientes?" });
  }
  const sinEvidencia = s.tareas.filter((t) => t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) === hoy && !t.evidencia);
  if (sinEvidencia.length) {
    items.push({
      texto: `${sinEvidencia.length} tarea${sinEvidencia.length === 1 ? "" : "s"} completada${sinEvidencia.length === 1 ? "" : "s"} hoy sin evidencia: ${sinEvidencia.slice(0, 3).map((t) => `${textoTarea(t, ve)} (${nombre(t.responsableId)})`).join("; ")}`,
      impacto: 50,
      pregunta: "¿Qué evidencia hay de que quedó resuelta (folio, comprobante, mensaje)?",
    });
  }
  const sinSiguiente = s.casos.filter((c) => c.abierto && !c.nextAction);
  if (sinSiguiente.length) {
    items.push({ texto: `${sinSiguiente.length} casos activos sin siguiente paso (${sinSiguiente.slice(0, 3).map((c) => c.folio).join(", ")})`, impacto: 45, pregunta: "¿Quién define hoy el siguiente paso de estos casos?" });
  }
  // Sobrecargas: tareas que no se asignaron por falta de tiempo y personas pasadas de su jornada.
  for (const m of equipo.filter(esOperativo)) {
    const carga = cargaMinutos(m, s.tareas.map((t) => ({ responsableId: t.responsableId, minutos: t.minutos, vencimiento: t.vencimiento, estado: t.estado })), hoy);
    const noAsignadas = s.tareas.filter((t) => abierta(t) && !t.responsableId && t.sugeridoId === m.id).length;
    if (carga > capacidadMinutos(m) || noAsignadas) {
      items.push({
        texto: `Sobrecarga de ${m.nombre}: ${Math.round(carga / 60 * 10) / 10} h comprometidas de ${m.horasJornada} h${noAsignadas ? `; ${noAsignadas} tarea${noAsignadas === 1 ? "" : "s"} sin asignar por falta de tiempo` : ""}`,
        impacto: 40,
        pregunta: `¿Reasignamos o reprogramamos parte del trabajo de ${m.nombre}?`,
      });
    }
  }
  // Ritmo (pedido del Dr. Parra): 3 h sin avance, compromisos vencidos, registros
  // que su rutina pide y no hizo, y jornadas sin ningún registro.
  for (const r of listaRosa(equipo, s, hoy, ahora, rutinas)) {
    items.push({
      texto: `${r.persona}: ${r.motivo}${r.siguiente ? ` — su siguiente tarea: ${r.siguiente}` : ""}`,
      impacto: r.minutos != null ? 85 : r.clase === "vencidos" ? 80 : 78,
      pregunta:
        r.minutos != null
          ? `¿Qué está atendiendo ${r.persona} y qué le falta para avanzar?`
          : r.clase === "vencidos"
            ? `¿Qué fecha nueva acuerda ${r.persona} para sus compromisos vencidos?`
            : `¿Qué atendió ${r.persona} hoy que no quedó registrado?`,
    });
  }
  const cumplimiento = cumplimientoPorPersona(equipo, s, hoy, ahora);
  return {
    titulo: `Supervisión · ${hoy}`,
    // Proyectos arriba, dentro del tope de 10.
    items: [...itemsProyectos(s, hoy), ...ordenar(items)].slice(0, 10),
    notas: cumplimiento.length ? [`Cumplimiento: ${cumplimiento.map((c) => `${c.persona} ${c.porcentaje}% (${c.completadas}/${c.meta})`).join(" · ")}`] : [],
    datos: { cumplimiento: cumplimiento.map((c) => ({ persona: c.persona, completadas: c.completadas, meta: c.meta, porcentaje: c.porcentaje, faltaCaptura: c.faltaCaptura })) },
  };
}

// ── Cierre del día para dirección ───────────────────────────────────────────

/**
 * Cumplimiento por persona con evidencia, falta de captura, contactos
 * registrados por persona y canal, y casos sin ningún movimiento. Solo folios.
 */
export function cierre(equipo: Miembro[], s: Snapshot, fecha: string, ahora: Date): Reporte {
  const cumplimiento = cumplimientoPorPersona(equipo, s, fecha, ahora);
  const contactos = contactosDelDia(equipo, s, fecha);
  const sinMov = casosSinMovimiento(s, fecha);
  const items: Item[] = [
    ...cumplimiento.map((c) => ({
      texto: `${c.persona}: ${c.porcentaje}% (${c.completadas} de ${c.meta})${c.faltaCaptura ? " — falta de captura: terminó sin registrar nada" : ""}${
        c.evidencia.length ? `. Evidencia: ${c.evidencia.slice(0, 3).map((e) => `${e.folio ? `${e.folio} ` : ""}${e.titulo}${e.evidencia ? ` (${e.evidencia})` : " (sin evidencia)"}`).join("; ")}` : ""
      }`,
      impacto: c.faltaCaptura ? 90 : 100 - c.porcentaje,
    })),
    {
      texto: `Contactos registrados: ${contactos.total}${contactos.total ? ` — ${contactos.porPersona.map((p) => `${p.persona}: ${p.total} (${Object.entries(p.canales).map(([k, v]) => `${k} ${v}`).join(", ")})`).join("; ")}` : ""}`,
      impacto: 60,
    },
    ...(sinMov.length ? [{ texto: `${sinMov.length} casos abiertos sin ningún movimiento hoy: ${sinMov.slice(0, 10).map((c) => c.folio).join(", ")}${sinMov.length > 10 ? "…" : ""}`, impacto: 55 }] : []),
  ];
  return {
    titulo: `Cierre del día · ${fecha}`,
    items: ordenar(items),
    datos: {
      cumplimiento: cumplimiento.map((c) => ({ persona: c.persona, completadas: c.completadas, meta: c.meta, porcentaje: c.porcentaje, faltaCaptura: c.faltaCaptura, evidencia: c.evidencia.slice(0, 10) })),
      contactos,
      sinMovimiento: { total: sinMov.length, folios: sinMov.slice(0, 50).map((c) => c.folio) },
    },
  };
}

// ── Planeación (lunes) y WBR (viernes) ──────────────────────────────────────

function porEtapa(casos: CasoOp[]) {
  const r: Record<string, number> = {};
  for (const c of casos.filter((c) => c.abierto)) r[c.estado] = (r[c.estado] ?? 0) + 1;
  return r;
}

const CANALES: Record<string, string> = { whatsapp: "WhatsApp", phone: "Llamada", web: "Landing", in_person: "Presencial" };

function nuevosPorCanal(casos: CasoOp[], desde: string, hasta: string) {
  const r: Record<string, number> = { WhatsApp: 0, Llamada: 0, Landing: 0, Presencial: 0, "Sin canal": 0 };
  for (const c of casos) {
    const d = diaLocal(c.createdAt);
    if (d < desde || d > hasta) continue;
    const k = c.channel ? (CANALES[c.channel] ?? c.channel) : "Sin canal";
    r[k] = (r[k] ?? 0) + 1;
  }
  return r;
}

export function capacidadEquipo(equipo: Miembro[], s: Snapshot, hoy: string) {
  return equipo.map((m) => {
    const carga = cargaMinutos(m, s.tareas.map((t) => ({ responsableId: t.responsableId, minutos: t.minutos, vencimiento: t.vencimiento, estado: t.estado })), hoy);
    const cap = capacidadMinutos(m);
    return {
      persona: m.nombre,
      horario: `${m.inicio}–${m.fin}`,
      horas: m.horasJornada,
      cargaHoras: Math.round((carga / 60) * 10) / 10,
      ocupacion: cap ? Math.round((carga / cap) * 100) : null,
      sobrecarga: cap > 0 && carga > cap,
      soloDecisiones: !esOperativo(m),
    };
  });
}

export function planeacion(equipo: Miembro[], s: Snapshot, hoy: string): Reporte {
  const desde = sumarDias(hoy, -7);
  const capacidad = capacidadEquipo(equipo, s, hoy);
  const items: Item[] = capacidad
    .filter((c) => !c.soloDecisiones)
    .map((c) => ({ texto: `${c.persona} (${c.horario}): ${c.cargaHoras} h comprometidas de ${c.horas} h${c.sobrecarga ? " — SOBRECARGA" : ""}`, impacto: c.sobrecarga ? 80 : 20 }));
  return {
    titulo: `Planeación de la semana · ${hoy}`,
    items: ordenar(items),
    datos: {
      casosPorEtapa: porEtapa(s.casos),
      casosSinResponsable: s.casos.filter((c) => c.abierto && !c.ownerId).length,
      nuevosSemanaAnteriorPorCanal: nuevosPorCanal(s.casos, desde, sumarDias(hoy, -1)),
      prospectosAbiertos: s.casos.filter(esProspecto).length,
      capacidad,
    },
  };
}

export function wbr(lector: Miembro, s: Snapshot, hoy: string, ahora: Date, semana: { construccion: Construccion; propuestas: PropuestaViernes[] } | null = null): Reporte {
  const desde = sumarDias(hoy, -6);
  const ahoraIso = ahora.toISOString();
  const cirugias = s.casos.filter((c) => c.surgeryDate && c.estado !== "closed_lost");
  const realizadas = cirugias.filter((c) => diaCirugia(c)! >= desde && c.surgeryDate! <= ahoraIso);
  const programadas = cirugias.filter((c) => c.surgeryDate! > ahoraIso && diaCirugia(c)! <= sumarDias(hoy, 7));
  const prospectos = s.casos.filter(esProspecto);
  const porEspecialidad: Record<string, number> = {};
  for (const p of prospectos) porEspecialidad[p.especialidad ?? "Sin especialidad"] = (porEspecialidad[p.especialidad ?? "Sin especialidad"] ?? 0) + 1;
  const prospectoIds = new Set(prospectos.map((p) => p.documentId));
  const avanzaron = new Set(
    s.actividades.filter((a) => a.tipo === "cambio_etapa" && prospectoIds.has(a.casoDocumentId) && diaLocal(a.fecha) >= desde).map((a) => a.casoDocumentId),
  ).size;

  const datos: Record<string, unknown> = {
    orquestacion: {
      casosPorEtapa: porEtapa(s.casos),
      bloqueos: s.casos.filter((c) => c.abierto && c.blocker).length + s.tareas.filter((t) => t.estado === "bloqueada" && (lector.veConfidencial || !t.confidencial)).length,
      cirugiasProgramadas7dias: programadas.length,
      cirugiasRealizadasSemana: realizadas.length,
    },
    crecimiento: {
      casosNuevosPorCanal: nuevosPorCanal(s.casos, desde, hoy),
      prospectosPorEspecialidad: porEspecialidad,
      prospectosQueAvanzaronDeEtapa: avanzaron,
    },
  };
  if (lector.veConfidencial) {
    const emitidas = s.facturas?.filter((f) => f.estado === "emitida" && f.fecha && diaLocal(f.fecha) >= desde) ?? null;
    const pendientes = s.facturas?.filter((f) => f.estado === "emitida" && f.estadoPago !== "pagada") ?? null;
    datos.economia = {
      facturasEmitidasSemana: emitidas ? { cantidad: emitidas.length, total: emitidas.reduce((a, f) => a + f.total, 0) } : ND,
      facturasPendientesDePago: pendientes ? { cantidad: pendientes.length, total: pendientes.reduce((a, f) => a + f.total, 0) } : ND,
      pagosPorConciliar: ND,
      depositosPorConciliar: ND,
    };
  }
  const items: Item[] = [
    { texto: `Cirugías: ${realizadas.length} realizadas esta semana, ${programadas.length} programadas en 7 días`, impacto: 90 },
    { texto: `Prospectos: ${prospectos.length} abiertos; ${avanzaron} avanzaron de etapa en la semana`, impacto: 70 },
  ];
  // Construir empresa (semana.ts): tareas del planeador y, para dirección, las propuestas del viernes.
  if (semana) {
    items.push(...itemsConstruccion(semana.construccion, semana.propuestas));
    datos.construccion = semana.construccion;
    if (semana.propuestas.length) datos.propuestas = semana.propuestas;
  }
  return { titulo: `WBR · semana al ${hoy}`, items, datos, notas: ["ND = el dato no está en el sistema."] };
}

// ── Texto para correo / dashboard ───────────────────────────────────────────

export function aTexto(r: Reporte) {
  const lineas = [r.titulo, ""];
  for (const n of r.notas ?? []) lineas.push(n, "");
  r.items.forEach((i, n) => {
    lineas.push(`${n + 1}. ${i.texto}`);
    if (i.siguientePaso) lineas.push(`   Siguiente paso: ${i.siguientePaso}`);
    if (i.pregunta) lineas.push(`   Pregunta sugerida: ${i.pregunta}`);
  });
  // `datos` es para el panel y el asistente, no para leerse en un correo.
  return lineas.join("\n");
}

// ── Resumen del equipo (supervisión, grupo de WhatsApp) ─────────────────────

/**
 * Pendientes de hoy por persona y vencidos de 3+ días, para el resumen que ve
 * todo el equipo (en el grupo de WhatsApp, parte 2). Sin datos de pacientes:
 * solo títulos de tarea y folio; lo confidencial nunca sale con detalle,
 * porque el grupo lo leen todos.
 */
export function resumenEquipo(s: Snapshot, equipo: Miembro[], hoy: string) {
  const personas = equipo
    .filter((m) => m.horasJornada > 0)
    .map((m) => {
      const suyas = s.tareas.filter((t) => t.responsableId === m.id && abierta(t) && (!t.vencimiento || t.vencimiento <= hoy));
      return {
        documentId: m.documentId,
        persona: m.nombre,
        pendientes: suyas.length,
        vencidas: suyas.filter((t) => diasAtraso(t, hoy) > 0).length,
        tareas: suyas
          .sort((a, b) => diasAtraso(b, hoy) - diasAtraso(a, hoy))
          .slice(0, 5)
          .map((t) => ({ titulo: textoTarea(t, false), folio: t.confidencial ? null : t.folio, caso: t.confidencial ? null : t.casoDocumentId, diasAtraso: diasAtraso(t, hoy) })),
      };
    })
    .filter((p) => p.pendientes > 0);
  const vencidos = vencidosDelEquipo(s, equipo, hoy, DIAS_EQUIPO, false);
  return {
    fecha: hoy,
    personas,
    vencidos3: porPersona(vencidos).map((p) => ({
      persona: p.persona,
      total: p.total,
      maxDias: p.maxDias,
      tareas: p.tareas.slice(0, 5).map((t) => ({ titulo: t.titulo, folio: t.folio, dias: t.dias, fechaCompromiso: t.fechaCompromiso })),
    })),
  };
}
