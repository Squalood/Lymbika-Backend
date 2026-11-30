/**
 * Funciones y horarios de cada integrante (documento de rutinas individuales),
 * guardados en Ajustes de operación (`rutinas`). Es la base de conocimiento que
 * el asistente usa para saber qué le toca a quien escribe, a qué hora, qué
 * debe registrar y con quién se coordina. El documento con nombres reales no
 * vive en el repositorio (es público): lo sube dirección desde la
 * configuración. Aquí solo hay estructura, validación y cálculo.
 */

import { aMinutos, horaLocal } from "./equipo";
import { registrosDesdeTexto, sinAcentos, tiposValidos, type TipoRegistro } from "./registros";

export type Bloque = { hora: string; que: string };

export type PersonaFunciones = {
  nombre: string;
  puesto: string;
  horarioTexto: string;
  mision: string;
  /** Actualización de dirección sobre el documento (p. ej. cambio de función). */
  nota: string;
  bloques: Bloque[];
  registrar: string;
  resolver: string;
  semanal: string;
  registros: TipoRegistro[];
  /** documentId del usuario del equipo (null: sin cuenta, p. ej. alguien externo). */
  persona: string | null;
};

export type Lineamientos = { principio: string; cobertura: Bloque[]; momentos: string; reglaRegistro: string; porConfirmar: string };

export type EstructuraFunciones = { documento: string; titulo: string; lineamientos: Lineamientos; personas: PersonaFunciones[] };

export type Guardadas = EstructuraFunciones & { cargado: string };

/** Perfil que puede aplicarse al usuario (mismos campos que Configuración › Equipo). */
export type PerfilSugerido = {
  bloqueInicio?: string | null;
  bloqueFin?: string | null;
  horasJornada?: number | null;
  areas?: string[];
  nivel?: string;
  veConfidencial?: boolean;
};

export class EstructuraInvalida extends Error {}

const txt = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const bloques = (v: unknown, max = 20): Bloque[] =>
  Array.isArray(v)
    ? v
        .filter((b) => b && typeof b === "object")
        .slice(0, max)
        .map((b: any) => ({ hora: txt(b.hora, 60), que: txt(b.que, 1000) }))
        .filter((b) => b.hora || b.que)
    : [];
const DOC_ID = /^[a-z0-9]{20,32}$/;

/**
 * Normaliza la estructura que llega de un .json o del formulario de vista
 * previa: recorta textos, descarta lo desconocido y deriva los registros
 * esperados de "Qué registrar" si no vienen. No valida que la persona exista
 * (eso lo hace el controller contra el equipo).
 */
export function normalizarEstructura(v: unknown): EstructuraFunciones & { perfiles: Array<PerfilSugerido | null>; aplicar: boolean[] } {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new EstructuraInvalida("El contenido debe ser un objeto con documento, lineamientos y personas.");
  const o = v as any;
  if (!Array.isArray(o.personas) || !o.personas.length) throw new EstructuraInvalida("No hay personas en el documento.");
  if (o.personas.length > 30) throw new EstructuraInvalida("Máximo 30 personas por documento.");
  const L = o.lineamientos && typeof o.lineamientos === "object" ? o.lineamientos : {};
  const perfiles: Array<PerfilSugerido | null> = [];
  const aplicar: boolean[] = [];
  const personas = o.personas.map((p: any, i: number) => {
    if (!p || typeof p !== "object") throw new EstructuraInvalida(`Persona ${i + 1} inválida.`);
    const nombre = txt(p.nombre, 80);
    if (!nombre) throw new EstructuraInvalida(`Persona ${i + 1}: falta el nombre.`);
    const persona = p.persona == null || p.persona === "" ? null : String(p.persona);
    if (persona && !DOC_ID.test(persona)) throw new EstructuraInvalida(`${nombre}: integrante inválido.`);
    const registrar = txt(p.registrar, 2000);
    // Si no vienen (o vienen vacíos), se derivan de "Qué registrar".
    const dados = tiposValidos(p.registros);
    const registros = dados.length ? dados : registrosDesdeTexto(registrar);
    const horarioTexto = txt(p.horarioTexto, 120);
    perfiles.push(p.perfil && typeof p.perfil === "object" ? (p.perfil as PerfilSugerido) : perfilDeHorario(horarioTexto));
    aplicar.push(p.aplicarPerfil === true);
    return {
      nombre,
      puesto: txt(p.puesto, 120),
      horarioTexto,
      mision: txt(p.mision, 2000),
      nota: txt(p.nota, 1000),
      bloques: bloques(p.bloques),
      registrar,
      resolver: txt(p.resolver, 2000),
      semanal: txt(p.semanal, 2000),
      registros,
      persona,
    } satisfies PersonaFunciones;
  });
  // Una cuenta puede cubrir varios perfiles del documento (alguien que hace
  // dos papeles): su rutina los junta (`rutinaDe`).
  return {
    documento: txt(o.documento, 60),
    titulo: txt(o.titulo, 120),
    lineamientos: {
      principio: txt(L.principio, 2000),
      cobertura: bloques(L.cobertura),
      momentos: txt(L.momentos, 2000),
      reglaRegistro: txt(L.reglaRegistro, 2000),
      porConfirmar: txt(L.porConfirmar, 2000),
    },
    personas,
    perfiles,
    aplicar,
  };
}

const pad = (hhmm: string) => (hhmm.length === 4 ? `0${hhmm}` : hhmm);
const RANGO = /(\d{1,2}:\d{2})\s*(?:[–—-]|a)\s*(\d{1,2}:\d{2})/;

/** Primer rango "HH:MM–HH:MM" del horario → bloque y horas (redondeadas a media hora). Sin rango → null. */
export function perfilDeHorario(horarioTexto: string): PerfilSugerido | null {
  const m = RANGO.exec(horarioTexto ?? "");
  if (!m) return null;
  const ini = pad(m[1]);
  const fin = pad(m[2]);
  const min = aMinutos(fin) - aMinutos(ini);
  if (!(min > 0) || aMinutos(ini) >= 24 * 60 || aMinutos(fin) >= 24 * 60) return null;
  const horas = Math.round((min / 60) * 2) / 2;
  if (horas > 12) return null;
  return { bloqueInicio: ini, bloqueFin: fin, horasJornada: horas };
}

const HONORIFICOS = /^(dr|dra|lic|ing|mtro|mtra)\.?$/i;
const tokens = (s: string | null | undefined) =>
  sinAcentos(s ?? "")
    .toLowerCase()
    .split(/[\s._-]+/)
    .filter((t) => t && !HONORIFICOS.test(t));

/** documentId del integrante cuyo nombre, apellido o usuario coincide (solo si es uno). */
export function coincidir(nombre: string, equipo: Array<{ documentId: string; firstName?: string | null; lastName?: string | null; username?: string | null }>): string | null {
  const buscados = tokens(nombre);
  if (!buscados.length) return null;
  const hallados = equipo.filter((u) => {
    const suyos = new Set([...tokens(u.firstName), ...tokens(u.lastName), ...tokens(u.username)]);
    return buscados.some((t) => suyos.has(t));
  });
  return hallados.length === 1 ? hallados[0].documentId : null;
}

/** Rango HH:MM–HH:MM de un bloque, en minutos; null si la hora es relativa ("Primeros 15 min"). */
export function rangoDe(hora: string): [number, number] | null {
  const m = RANGO.exec(hora ?? "");
  if (!m) return null;
  const a = aMinutos(pad(m[1]));
  const b = aMinutos(pad(m[2]));
  return b > a ? [a, b] : null;
}

/** Bloque que corre ahora y el siguiente (solo con horas fijas). */
export function bloqueActual(lista: Bloque[], ahora: Date): { ahora: Bloque | null; siguiente: Bloque | null } {
  const t = aMinutos(horaLocal(ahora));
  const conRango = lista.map((b) => ({ b, r: rangoDe(b.hora) })).filter((x) => x.r) as Array<{ b: Bloque; r: [number, number] }>;
  const actual = conRango.find((x) => t >= x.r[0] && t < x.r[1]) ?? null;
  const siguiente = conRango.filter((x) => x.r[0] > t).sort((a, b) => a.r[0] - b.r[0])[0] ?? null;
  return { ahora: actual?.b ?? null, siguiente: siguiente?.b ?? null };
}

/** Lo guardado en ajustes, tolerante a basura (nunca lanza). */
export function leerGuardadas(v: unknown): Guardadas | null {
  if (!v || typeof v !== "object") return null;
  try {
    const n = normalizarEstructura(v);
    return { documento: n.documento, titulo: n.titulo, lineamientos: n.lineamientos, personas: n.personas, cargado: txt((v as any).cargado, 40) };
  } catch {
    return null;
  }
}

/** Minutos de inicio de un bloque ("08:00–09:00" → 480); sin hora, al final y en su orden. */
const inicioDeBloque = (hora: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(hora.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.POSITIVE_INFINITY;
};

/**
 * Rutina de una cuenta. Si cubre varios perfiles del documento, se juntan: puestos,
 * misiones y textos uno tras otro, bloques ordenados por hora y los registros de todos.
 */
export function rutinaDe(g: Guardadas | null, documentId: string): PersonaFunciones | null {
  const mias = g?.personas.filter((p) => p.persona === documentId) ?? [];
  if (mias.length <= 1) return mias[0] ?? null;
  const unir = (k: "puesto" | "horarioTexto" | "mision" | "nota" | "registrar" | "resolver" | "semanal", sep: string) =>
    mias
      .map((p) => p[k])
      .filter(Boolean)
      .join(sep);
  return {
    ...mias[0],
    nombre: mias.map((p) => p.nombre).join(" / "),
    puesto: unir("puesto", " + "),
    horarioTexto: unir("horarioTexto", " · "),
    mision: unir("mision", " "),
    nota: unir("nota", " "),
    bloques: mias
      .flatMap((p) => p.bloques)
      .map((b, i) => ({ b, i }))
      .sort((x, y) => inicioDeBloque(x.b.hora) - inicioDeBloque(y.b.hora) || x.i - y.i)
      .map((x) => x.b),
    registrar: unir("registrar", "\n"),
    resolver: unir("resolver", "\n"),
    semanal: unir("semanal", "\n"),
    registros: [...new Set(mias.flatMap((p) => p.registros))],
  };
}
