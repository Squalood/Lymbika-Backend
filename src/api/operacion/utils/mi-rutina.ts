/**
 * Contexto individual de quien escribe: su función y rutina del documento de
 * rutinas individuales, qué bloque le toca ahora, qué debe registrar (con los
 * campos de cada registro) y cuánto lleva registrado hoy. Lo usan
 * GET /operacion/mi-rutina (el asistente) y el panel Hoy. La identidad sale
 * del JWT; nunca de un argumento del modelo.
 */

import { doctorDelUsuario, esDoctor } from "../../case/utils/alcance";
import { hoyLocal } from "../../case/utils/fechas";
import { leerFunciones } from "./ajustes";
import { dentroDeHorario, miembroPorId } from "./equipo";
import { bloqueActual, rutinaDe } from "./funciones";
import { defRegistro } from "./registros";

const ACT = "api::actividad.actividad";
const USER = "plugin::users-permissions.user";

/** Perfil de equipo aunque no tenga jornada capturada (dirección suele no tenerla). */
export async function perfilEquipo(strapi: any, userId: number) {
  const u = await strapi.db.query(USER).findOne({
    where: { id: userId },
    select: ["id", "documentId", "firstName", "lastName", "username", "areasTrabajo", "nivelEquipo", "veConfidencial"],
  });
  return {
    id: userId,
    documentId: u?.documentId ?? "",
    nombre: [u?.firstName, u?.lastName].filter(Boolean).join(" ") || u?.username || "",
    areas: (Array.isArray(u?.areasTrabajo) ? u.areasTrabajo : []) as string[],
    nivel: (u?.nivelEquipo ?? null) as string | null,
    veConfidencial: Boolean(u?.veConfidencial),
  };
}

/** Registros propios de un día, por tipo. */
export async function registradoDelDia(strapi: any, userId: number, dia: string) {
  const filas = await strapi.db.query(ACT).findMany({
    where: { autor: { id: { $eq: userId } }, tipoRegistro: { $notNull: true }, dia: { $eq: dia } },
    select: ["tipoRegistro", "cantidad"],
    limit: 1000,
  });
  const porTipo: Record<string, number> = {};
  for (const f of filas) porTipo[f.tipoRegistro] = (porTipo[f.tipoRegistro] ?? 0) + 1;
  return { total: filas.length, porTipo };
}

export async function miRutina(strapi: any, userId: number, ahora = new Date()) {
  const hoy = hoyLocal(ahora);
  const [perfil, m, guardadas, registrado, doctor] = await Promise.all([
    perfilEquipo(strapi, userId),
    miembroPorId(strapi, userId),
    leerFunciones(strapi),
    registradoDelDia(strapi, userId, hoy),
    doctorDelUsuario(strapi, userId),
  ]);
  const r = perfil.documentId ? rutinaDe(guardadas, perfil.documentId) : null;
  const b = r ? bloqueActual(r.bloques, ahora) : { ahora: null, siguiente: null };
  const cobertura = guardadas ? bloqueActual(guardadas.lineamientos.cobertura, ahora).ahora : null;
  const esperados = (r?.registros ?? [])
    .map((tipo) => defRegistro(tipo))
    .filter(Boolean)
    .map((d) => ({ tipo: d!.tipo, etiqueta: d!.etiqueta, campos: d!.campos, hoy: registrado.porTipo[d!.tipo] ?? 0 }));
  return {
    persona: {
      nombre: m?.nombre ?? perfil.nombre,
      areas: perfil.areas,
      nivel: perfil.nivel,
      horario: m && m.horasJornada > 0 ? `${m.inicio}–${m.fin}` : null,
      enJornada: Boolean(m && m.horasJornada > 0 && dentroDeHorario(m, ahora)),
      especialista: esDoctor(doctor),
    },
    rutina: r
      ? {
          documento: guardadas!.documento,
          puesto: r.puesto,
          horarioTexto: r.horarioTexto,
          mision: r.mision,
          nota: r.nota,
          ahora: b.ahora,
          siguiente: b.siguiente,
          bloques: r.bloques,
          registrar: r.registrar,
          resolver: r.resolver,
          semanal: r.semanal,
        }
      : null,
    esperados,
    lineamientos: guardadas?.lineamientos ?? null,
    coberturaAhora: cobertura,
    registradoHoy: registrado,
  };
}

/**
 * Versión corta para el panel Hoy. `mision` y `bloques` (todo el día) sirven a
 * la tarjeta "Mi jornada": le dice a cada quien en palabras qué toca ahora,
 * qué sigue y cómo va, sin que tenga que abrir el documento de rutinas.
 */
export async function rutinaParaPanel(strapi: any, userId: number, ahora = new Date()) {
  try {
    const c = await miRutina(strapi, userId, ahora);
    if (!c.rutina) return null;
    return {
      puesto: c.rutina.puesto,
      mision: c.rutina.mision || null,
      horarioTexto: c.rutina.horarioTexto || null,
      nota: c.rutina.nota,
      bloques: c.rutina.bloques,
      ahora: c.rutina.ahora,
      siguiente: c.rutina.siguiente,
      registrar: c.rutina.registrar,
      esperados: c.esperados.map(({ tipo, etiqueta, hoy }) => ({ tipo, etiqueta, hoy })),
    };
  } catch (error: any) {
    strapi.log.error(`[operacion] rutina para el panel: ${error.message}`);
    return null;
  }
}
