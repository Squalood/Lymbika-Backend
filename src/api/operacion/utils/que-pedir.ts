/**
 * «Qué pedirle a cada quien esta semana» (dic-2026, Dr. Parra: «quiero que me
 * dé qué pedirles a todos en la semana, hay muchas inconsistencias»). Sin IA:
 * por persona del equipo, lo que el sistema ve chueco en lo suyo y la pregunta
 * concreta para destrabarlo. Cada punto trae su dato (días, folio) para que no
 * suene a regaño genérico.
 *
 * Qué cuenta como inconsistencia:
 * - tarea vencida sin movimiento (no se sabe si se hizo: «sin registro» ≠ «no se hizo»);
 * - tarea bloqueada 2+ días;
 * - tarea cerrada esta semana sin evidencia;
 * - caso que coordina abierto sin siguiente acción, con la acción vencida o sin
 *   movimiento en 7+ días;
 * - cirugía con fecha ya pasada y el caso todavía en programada;
 * - cirugía en los próximos 7 días sin fecha confirmada;
 * - estudio a su cargo con fecha prometida vencida;
 * - ningún registro ni cierre en toda la semana.
 * Por punto físico (a sus encargados): sin pedidos de resurtido en la semana y
 * sin consultas registradas.
 *
 * Regla 12: de un caso solo el folio; las tareas confidenciales sin texto.
 */

import { diaLocal, sumarDias } from "../../case/utils/fechas";
import type { Miembro } from "./equipo";
import { enlaceWhatsapp } from "./trabajo";
import type { Snapshot, TareaOp } from "./snapshot";
import { ESTADOS_ABIERTOS } from "./tipos";
import { diasAtraso } from "./vencidos";

export type Pedido = { que: string; porque: string };
export type PedirPersona = { persona: string; documentId: string; pedidos: Pedido[]; texto: string; enlace: string | null };
/** Lo mínimo de un punto que usa esta función (sale de resumenPunto). */
export type PuntoParaPedir = {
  punto: string;
  responsables: number[];
  resurtido: { pedidos: { semana: number } } | null;
  consultas: { semana: number };
  esperaPedidos: boolean;
};

// Corto para WhatsApp (21-dic-2026, «menos cantidad»): lo más importante primero, máximo 3.
const MAX_POR_PERSONA = 3;
const abierta = (estado: string) => (ESTADOS_ABIERTOS as readonly string[]).includes(estado);
const dias = (desde: string, hoy: string) => Math.max(0, Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${diaLocal(desde)}T12:00:00Z`)) / 86_400_000));
const titulo = (t: TareaOp) => (t.confidencial ? "una tarea confidencial" : `«${t.titulo.replace(/\s+/g, " ").trim().slice(0, 90)}»`);
const plural = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;

export function quePedir(s: Snapshot, equipo: Miembro[], hoy: string, puntos: PuntoParaPedir[] = []): PedirPersona[] {
  const desde7 = sumarDias(hoy, -6);
  const en7 = sumarDias(hoy, 7);
  return equipo
    .filter((m) => m.horasJornada > 0 && m.nivel !== "direccion")
    .map((m) => {
      const p: Pedido[] = [];
      const suyas = s.tareas.filter((t) => t.responsableId === m.id);

      // Tareas.
      const vencidas = suyas.filter((t) => abierta(t.estado) && t.estado !== "bloqueada" && diasAtraso(t, hoy) > 0 && !/^(pm|captura):/.test(t.opKey ?? "")).sort((a, b) => diasAtraso(b, hoy) - diasAtraso(a, hoy));
      for (const t of vencidas.slice(0, 3)) {
        p.push({ que: `${titulo(t)} tiene que quedar hoy, sin falta. Si ya quedó, mándame la evidencia.`, porque: `${diasAtraso(t, hoy)} días vencida y sin registro${t.folio ? ` (${t.folio})` : ""}` });
      }
      if (vencidas.length > 3) p.push({ que: `Tienes ${vencidas.length - 3} vencidas más: hoy me dices cuáles ya quedaron y cuáles se cancelan.`, porque: "vencidas sin movimiento" });
      for (const t of suyas.filter((t) => t.estado === "bloqueada" && t.bloqueadaDesde && dias(t.bloqueadaDesde, hoy) >= 2).slice(0, 2)) {
        p.push({ que: `Destraba ${titulo(t)} hoy: dime qué falta y quién lo tiene.`, porque: `bloqueada hace ${dias(t.bloqueadaDesde!, hoy)} días` });
      }
      const sinEvidencia = suyas.filter((t) => t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) >= desde7 && !(t.evidencia ?? "").trim());
      if (sinEvidencia.length) p.push({ que: `Manda la evidencia de lo que cerraste: ${sinEvidencia.slice(0, 2).map(titulo).join(" y ")}${sinEvidencia.length > 2 ? ` y ${sinEvidencia.length - 2} más` : ""}.`, porque: `${plural(sinEvidencia.length, "cerrada", "cerradas")} esta semana sin evidencia` });

      // Casos que coordina (o cuya siguiente acción es suya).
      const casos = s.casos.filter((c) => c.abierto && (c.coordinadorId === m.id || c.ownerId === m.id));
      const sinAccion = casos.filter((c) => !c.nextAction);
      if (sinAccion.length) p.push({ que: `Hoy registra el siguiente paso de ${sinAccion.slice(0, 3).map((c) => c.folio).join(", ")}${sinAccion.length > 3 ? ` y ${sinAccion.length - 3} más` : ""}.`, porque: `${plural(sinAccion.length, "caso abierto", "casos abiertos")} sin siguiente acción` });
      const accionVencida = casos.filter((c) => c.nextAction && c.nextActionDue && c.nextActionDue < hoy);
      if (accionVencida.length) p.push({ que: `La siguiente acción de ${accionVencida.slice(0, 3).map((c) => c.folio).join(", ")} ya venció: hazla hoy y regístrala.`, porque: `fecha de la acción ya pasó` });
      const quietos = casos.filter((c) => c.nextAction && !(c.nextActionDue && c.nextActionDue < hoy) && dias(c.ultimaActividad ?? c.updatedAt, hoy) >= 7);
      if (quietos.length) p.push({ que: `Contacta hoy ${quietos.slice(0, 3).map((c) => c.folio).join(", ")} y registra el contacto.`, porque: `${plural(quietos.length, "caso", "casos")} sin movimiento en 7+ días` });
      const cirugiaPasada = casos.filter((c) => c.surgeryDate && diaLocal(c.surgeryDate) < hoy && ["scheduled", "in_surgery"].includes(c.estado));
      if (cirugiaPasada.length) p.push({ que: `Actualiza hoy la etapa de ${cirugiaPasada.map((c) => c.folio).join(", ")}: ¿ya se operaron?`, porque: "la fecha de cirugía ya pasó y sigue como programada" });
      const sinConfirmar = casos.filter((c) => c.surgeryDate && diaLocal(c.surgeryDate) >= hoy && diaLocal(c.surgeryDate) <= en7 && !c.surgeryDateConfirmed);
      if (sinConfirmar.length) p.push({ que: `Confirma hoy, sin falta, la fecha de cirugía de ${sinConfirmar.map((c) => c.folio).join(", ")}.`, porque: "cirugía en los próximos 7 días sin fecha confirmada" });

      // Estudios a su cargo.
      const estudios = s.estudios.filter((e) => e.responsableId === m.id && e.fechaPrometida && e.fechaPrometida < hoy && ["solicitado", "agendado"].includes(e.estado));
      if (estudios.length) p.push({ que: `Consigue hoy los resultados de ${estudios.slice(0, 3).map((e) => `${e.tipo}${e.folio ? ` (${e.folio})` : ""}`).join(", ")}?`, porque: "fecha prometida vencida" });

      // Puntos que lleva.
      for (const x of puntos.filter((x) => x.responsables.includes(m.id))) {
        if (x.esperaPedidos && (x.resurtido?.pedidos.semana ?? 0) === 0) p.push({ que: `Hoy confirma con ${x.punto} su pedido de resurtido y dímelo para registrarlo.`, porque: "sin pedidos registrados en 7 días" });
        if (x.consultas.semana === 0) p.push({ que: `Que el doctor de ${x.punto} capture hoy sus consultas en el consultorio.`, porque: "sin consultas registradas en 7 días" });
      }

      // Nada en la semana.
      const registros = s.actividades.filter((a) => a.autorId === m.id && diaLocal(a.fecha) >= desde7).length;
      const cerradas = suyas.filter((t) => t.estado === "hecha" && t.completadaEn && diaLocal(t.completadaEn) >= desde7).length;
      if (!registros && !cerradas) p.push({ que: "No hay nada tuyo registrado esta semana: hoy me dices qué hiciste y lo registro. Registrar no es opcional.", porque: "0 registros y 0 tareas cerradas en 7 días" });

      const pedidos = p.slice(0, MAX_POR_PERSONA);
      const pila = m.nombre.trim().split(/\s+/)[0] ?? m.nombre;
      const texto = pedidos.length
        ? [`Hola ${pila} 👋`, "Esto tiene que quedar sí o sí:", ...pedidos.map((x, i) => `*${i + 1}.* ${x.que}`), "Contéstame hoy con el número de cada uno cuando quede."].join("\n\n")
        : "";
      return { persona: m.nombre, documentId: m.documentId, pedidos, texto, enlace: pedidos.length ? enlaceWhatsapp(m.whatsapp, texto) : null };
    })
    .filter((x) => x.pedidos.length)
    .sort((a, b) => b.pedidos.length - a.pedidos.length);
}
