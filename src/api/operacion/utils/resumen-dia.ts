/**
 * Resumen del día para dirección general (dic-2026), 19:00 en días hábiles.
 * Reemplaza para el Dr. Parra al «Cierre del día» (dirección médica lo sigue
 * recibiendo): toda la actividad del día en un correo.
 *
 * 1. Una línea: cómo fue el día contra el día hábil anterior.
 * 2. Casos: nuevos por canal, los que avanzaron de etapa, cotizaciones y cirugías.
 * 3. Equipo: cumplimiento por persona, tareas cerradas, vencidas y bloqueadas.
 * 4. Construir empresa: tareas del planeador y compromisos, avance por objetivo.
 * 5. Asistente: lo que se registró con él y las preguntas que no supo responder.
 * 6. Lo que espera de él: decisiones y escalaciones, con días de espera.
 * 7. Dinero, solo a quien ve lo confidencial (ND si no hay dato).
 *
 * Pacientes (decisión de la usuaria, 7-dic-2026): en el panel, nombre
 * completo; en el correo, nombre de pila y folio («María · LYM-0042»). Nunca
 * datos clínicos: solo etapa, cotización, cirugía. Sin modelo: todo son
 * cuentas del sistema; lo que no está es ND, nunca cero.
 */

import { diaLocal, sumarDias } from "../../case/utils/fechas";
import type { Miembro } from "./equipo";
import { contactosDelDia, cumplimientoPorPersona } from "./jornada";
import { enCorreo } from "./modo-correo";
import { quienTeEspera, type SugerenciaOp } from "./decisiones";
import type { Item, Reporte } from "./rutinas";
import type { Construccion } from "./semana";
import type { CasoOp, Snapshot } from "./snapshot";
import { ETIQUETA_ETAPA } from "./trabajo";
import { ESTADOS_ABIERTOS } from "./tipos";

export type ExtrasResumen = {
  /** documentId del caso → nombre completo del paciente. */
  nombres: Map<string, string>;
  construccion: Construccion | null;
  /** Preguntas que el asistente no supo responder hoy (aprendizajes «pregunta sin respuesta»). */
  preguntasSinRespuesta: number | null;
  sugerencias?: SugerenciaOp[];
};

const CANALES: Record<string, string> = { whatsapp: "WhatsApp", phone: "Llamada", web: "Landing", in_person: "Presencial" };
const MAX_LISTA = 8;
const etapa = (e: string | null | undefined) => (e ? (ETIQUETA_ETAPA[e] ?? e.replace(/_/g, " ")) : "sin etapa");
const dinero = (n: number) => `$${Math.round(n).toLocaleString("es-MX")}`;

/** Cómo se nombra a un paciente: completo en el panel; nombre de pila y folio en el correo. */
export function nombrar(c: Pick<CasoOp, "documentId" | "folio">, nombres: Map<string, string>): string {
  const completo = (nombres.get(c.documentId) ?? "").trim().replace(/\s+/g, " ");
  if (enCorreo()) {
    const pila = completo.split(" ")[0];
    return pila ? `${pila} · ${c.folio}` : c.folio;
  }
  return completo || c.folio;
}

const lista = (xs: string[]) => (xs.length > MAX_LISTA ? `${xs.slice(0, MAX_LISTA).join("; ")} y ${xs.length - MAX_LISTA} más` : xs.join("; "));

function nuevosDe(s: Snapshot, dia: string) {
  return s.casos.filter((c) => diaLocal(c.createdAt) === dia);
}
function avancesDe(s: Snapshot, dia: string) {
  const porCaso = new Map<string, { de: string | null; a: string | null }>();
  for (const a of s.actividades.filter((x) => x.tipo === "cambio_etapa" && diaLocal(x.fecha) === dia).sort((x, y) => x.fecha.localeCompare(y.fecha))) {
    const previo = porCaso.get(a.casoDocumentId);
    porCaso.set(a.casoDocumentId, { de: previo?.de ?? a.cambios?.estado?.de ?? null, a: a.cambios?.estado?.a ?? null });
  }
  return porCaso;
}
const cerradasDe = (s: Snapshot, dia: string) => s.tareas.filter((t) => t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) === dia);

export function resumenDia(lector: Miembro, equipo: Miembro[], s: Snapshot, hoy: string, ayer: string, ahora: Date, x: ExtrasResumen): Reporte {
  const casoPorDoc = new Map(s.casos.map((c) => [c.documentId, c]));
  const n = (c: CasoOp) => nombrar(c, x.nombres);
  const items: Item[] = [];

  // 2. Casos
  const nuevos = nuevosDe(s, hoy);
  const porCanal: Record<string, number> = {};
  for (const c of nuevos) porCanal[c.channel ? (CANALES[c.channel] ?? c.channel) : "Sin canal"] = (porCanal[c.channel ? (CANALES[c.channel] ?? c.channel) : "Sin canal"] ?? 0) + 1;
  items.push({
    texto: `Casos nuevos: ${nuevos.length}${nuevos.length ? ` (${Object.entries(porCanal).map(([k, v]) => `${k} ${v}`).join(", ")}): ${lista(nuevos.map(n))}` : ""}`,
    impacto: 70,
  });
  const avances = avancesDe(s, hoy);
  const avanzados = [...avances].map(([doc, e]) => ({ c: casoPorDoc.get(doc), e })).filter((v): v is { c: CasoOp; e: { de: string | null; a: string | null } } => Boolean(v.c));
  if (avanzados.length) items.push({ texto: `Avanzaron de etapa: ${avanzados.length} — ${lista(avanzados.map(({ c, e }) => `${n(c)} (${etapa(e.de)} → ${etapa(e.a ?? c.estado)})`))}`, impacto: 75 });
  const cotizados = s.casos.filter((c) => c.quotePresented && diaLocal(c.updatedAt) === hoy);
  if (cotizados.length) items.push({ texto: `Con cotización presentada y movimiento hoy: ${cotizados.length} — ${lista(cotizados.map(n))}`, impacto: 65 });
  const ahoraIso = ahora.toISOString();
  const cirugias = s.casos.filter((c) => c.surgeryDate && c.estado !== "closed_lost");
  const hoyCirugia = cirugias.filter((c) => diaLocal(c.surgeryDate!) === hoy);
  const proximas = cirugias.filter((c) => c.surgeryDate! > ahoraIso && diaLocal(c.surgeryDate!) > hoy && diaLocal(c.surgeryDate!) <= sumarDias(hoy, 7)).sort((a, b) => a.surgeryDate!.localeCompare(b.surgeryDate!));
  items.push({
    texto: `Cirugías: ${hoyCirugia.length} hoy${hoyCirugia.length ? ` (${lista(hoyCirugia.map(n))})` : ""}; ${proximas.length} en los próximos 7 días${proximas.length ? `: ${lista(proximas.map((c) => `${n(c)} ${diaLocal(c.surgeryDate!).slice(5)}${c.surgeryDateConfirmed ? "" : " sin confirmar"}`))}` : ""}`,
    impacto: 80,
  });

  // 3. Equipo
  const cumplimiento = cumplimientoPorPersona(equipo, s, hoy, ahora);
  const cerradas = cerradasDe(s, hoy);
  const porPersona = new Map<number, number>();
  for (const t of cerradas) if (t.responsableId != null) porPersona.set(t.responsableId, (porPersona.get(t.responsableId) ?? 0) + 1);
  const abiertas = s.tareas.filter((t) => (ESTADOS_ABIERTOS as readonly string[]).includes(t.estado));
  const vencidas = abiertas.filter((t) => t.vencimiento && t.vencimiento < hoy).length;
  const bloqueadas = s.tareas.filter((t) => t.estado === "bloqueada").length;
  items.push({
    texto: `Equipo: ${cerradas.length} tareas cerradas hoy, ${vencidas} vencidas, ${bloqueadas} bloqueadas. ${cumplimiento
      .map((c) => `${c.persona} ${c.porcentaje}% (${c.completadas} de ${c.meta})${c.faltaCaptura ? " sin registrar nada" : ""}`)
      .join("; ")}`,
    impacto: 70,
  });
  const contactos = contactosDelDia(equipo, s, hoy);
  items.push({ texto: `Contactos registrados: ${contactos.total}`, impacto: 40 });

  // 4. Construir empresa
  const delPlaneador = cerradas.filter((t) => t.origen === "planeador");
  const compromisosNuevos = s.tareas.filter((t) => t.origen === "compromiso" && diaLocal(t.createdAt) === hoy).length;
  const compromisosHechos = cerradas.filter((t) => t.origen === "compromiso").length;
  const avance = x.construccion?.avance ?? [];
  items.push({
    texto: `Construir empresa: ${delPlaneador.length} tareas del planeador hechas${delPlaneador.length ? ` (${lista(delPlaneador.map((t) => t.titulo))})` : ""}; compromisos: ${compromisosNuevos} nuevos, ${compromisosHechos} cumplidos${
      avance.length
        ? `. Atrasados: ${avance.filter((a) => a.estado === "atrasado").map((a) => a.objetivo).join("; ") || "ninguno"}`
        : ""
    }`,
    impacto: 60,
  });

  // 5. Asistente
  const conAsistente = s.actividades.filter((a) => a.tipo === "captura" && diaLocal(a.fecha) === hoy).length;
  items.push({ texto: `Asistente: ${conAsistente} registros aprobados en casos; preguntas sin respuesta: ${x.preguntasSinRespuesta ?? "ND"}`, impacto: 30 });

  // 6. Lo que espera de él
  const d = quienTeEspera(lector, s, equipo, hoy, ahora, x.sugerencias ?? []);
  if (d.total) {
    const top = d.items.slice(0, 5).map((i) => {
      const c = i.caso ? casoPorDoc.get(i.caso) : null;
      const quien = c ? ` · ${n(c)}` : "";
      const que = enCorreo() ? i.clase : i.que;
      return `${i.espera} espera ${i.dias === 0 ? "desde hoy" : `${i.dias} d`}: ${que}${quien}`;
    });
    items.push({ texto: `Te esperan ${d.total}: ${top.join("; ")}${d.total > 5 ? ` y ${d.total - 5} más` : ""}`, impacto: 95, siguientePaso: "Pregúntale al asistente «¿qué decido hoy?»" });
  } else items.push({ texto: "Nadie espera una decisión tuya.", impacto: 20 });

  // 7. Dinero (solo quien ve lo confidencial)
  const datos: Record<string, unknown> = {
    nuevos: nuevos.length,
    nuevosAyer: nuevosDe(s, ayer).length,
    avanzaron: avanzados.length,
    cerradas: cerradas.length,
    cerradasAyer: cerradasDe(s, ayer).length,
    vencidas,
    bloqueadas,
    cirugiasHoy: hoyCirugia.length,
    cirugiasProximas: proximas.length,
    decisiones: d.total,
    construccion: { planeadorHechas: delPlaneador.length, compromisosNuevos, compromisosHechos, avance },
  };
  if (lector.veConfidencial) {
    const emitidas = s.facturas?.filter((f) => f.estado === "emitida" && f.fecha && diaLocal(f.fecha) === hoy) ?? null;
    const pendientes = s.facturas?.filter((f) => f.estado === "emitida" && f.estadoPago !== "pagada") ?? null;
    items.push({
      texto: `Dinero: facturas emitidas hoy ${emitidas ? `${emitidas.length} (${dinero(emitidas.reduce((a, f) => a + f.total, 0))})` : "ND"}; pendientes de pago ${pendientes ? `${pendientes.length} (${dinero(pendientes.reduce((a, f) => a + f.total, 0))})` : "ND"}`,
      impacto: 50,
    });
    datos.dinero = { emitidasHoy: emitidas ? emitidas.length : "ND", pendientes: pendientes ? pendientes.length : "ND" };
  }

  // 1. La línea de arriba (cuentas, sin modelo)
  const linea = `Hoy: ${nuevos.length} casos nuevos (ayer ${datos.nuevosAyer}), ${avanzados.length} avanzaron de etapa, ${cerradas.length} tareas cerradas (ayer ${datos.cerradasAyer}), ${hoyCirugia.length} cirugías.`;
  return { titulo: `Resumen del día · ${hoy}`, items, notas: [linea, "ND = el dato no está en el sistema."], datos: { linea, ...datos } };
}
