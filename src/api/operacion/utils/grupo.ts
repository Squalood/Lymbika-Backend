/**
 * Grupo de WhatsApp del equipo ("Lymbika Equipo"), parte de Strapi (dic-2026).
 * El webhook y el envío viven en el servicio del agente (agente/servicio);
 * aquí solo lo que necesita la base: quién es quién por su WhatsApp, una
 * sesión corta con los permisos de esa persona y el texto del resumen de la
 * mañana. Funciones puras: se prueban sin Strapi.
 *
 * Privacidad (lo lee todo el grupo): de cada paciente solo folio y nombre de
 * pila; lo confidencial sin detalle; nada de teléfonos.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import type { resumenEquipo } from "./rutinas";

/** Últimos 10 dígitos (México): así se compara el WhatsApp del perfil con el `wa_id` de Meta (52…). */
export function diezDigitos(valor: unknown): string | null {
  const d = String(valor ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : null;
}

/** Clave entre servidores (GRUPO_WHATSAPP_CLAVE): sin ella, las rutas del grupo no existen (404). */
export function claveGrupo(env: NodeJS.ProcessEnv = process.env): string | null {
  const v = env.GRUPO_WHATSAPP_CLAVE?.trim();
  return v && v.length >= 32 ? v : null;
}

/** Compara en tiempo constante (el hash iguala longitudes). */
export function claveValida(recibida: unknown, esperada: string) {
  if (typeof recibida !== "string" || !recibida) return false;
  const h = (v: string) => createHash("sha256").update(v, "utf8").digest();
  return timingSafeEqual(h(recibida), h(esperada));
}

/** "María Guadalupe Pérez" → "María". */
export function nombreDePila(fullName: unknown): string | null {
  const p = String(fullName ?? "").trim().split(/\s+/).filter(Boolean)[0];
  return p ?? null;
}

const LIMITE_PERSONAS = 10;
const LIMITE_TAREAS = 3;

/**
 * Texto plano para el grupo (WhatsApp no admite botones en grupos): pendientes
 * de hoy por persona y el aviso de vencidos de 3 días o más. `nombres` traduce
 * documentId de caso → nombre de pila.
 */
export function textoResumenGrupo(r: ReturnType<typeof resumenEquipo>, nombres: Map<string, string>, fechaLarga: string): string | null {
  if (!r.personas.length && !r.vencidos3.length) return null;
  const lineas = [`Buenos días, equipo. Pendientes de hoy (${fechaLarga}):`];
  for (const p of r.personas.slice(0, LIMITE_PERSONAS)) {
    const detalle = p.tareas.slice(0, LIMITE_TAREAS).map((t) => {
      const quien = t.folio ? `${t.folio}${t.caso && nombres.get(t.caso) ? ` ${nombres.get(t.caso)}` : ""}: ` : "";
      // Sin repetir el folio si el título ya lo trae.
      const titulo = t.folio && t.titulo.includes(t.folio) ? t.titulo.replace(`${t.folio}: `, "").replace(t.folio, "").trim() : t.titulo;
      return `${quien}${titulo}${t.diasAtraso ? ` (${t.diasAtraso} d de atraso)` : ""}`;
    });
    lineas.push(`• ${p.persona}: ${p.pendientes}${p.vencidas ? ` (${p.vencidas} vencida${p.vencidas === 1 ? "" : "s"})` : ""}${detalle.length ? ` — ${detalle.join("; ")}` : ""}`);
  }
  if (r.personas.length > LIMITE_PERSONAS) lineas.push(`• y ${r.personas.length - LIMITE_PERSONAS} personas más (ver el asistente)`);
  if (r.vencidos3.length) {
    lineas.push("", `Vencidos de 3 días o más: ${r.vencidos3.map((v) => `${v.persona} ${v.total} (hasta ${v.maxDias} d)`).join("; ")}.`);
  }
  lineas.push("", "Detalle y acciones en lymbika.com/dashboard/asistente.");
  return lineas.join("\n");
}
