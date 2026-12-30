import { revisarAlergias, sin } from '../../consulta/utils/alergias-receta';
import { revisarCondiciones } from './condiciones';
import { sustanciasDe } from './sustancias';

/**
 * Reglas de seguridad del recomendador: qué producto se le puede sugerir a quién.
 *
 * Viven aquí, en código, y no en las instrucciones al modelo: el modelo solo ve lo que ya
 * pasó estos filtros y no puede mostrar una tarjeta de algo que no los pasó (ver
 * utils/chat.ts → mostrar_productos). Mismo criterio que precios y membresía.
 * Reglas acordadas en docs/ficha-clinica-productos.md §6.3, con una excepción decidida por
 * Adrián (2-dic-2026): mientras no haya fichas revisadas, también se recomiendan las
 * `pendiente` (generadas por IA) con aviso. `RECOMENDADOR_SOLO_REVISADAS=true` vuelve a la
 * regla estricta.
 *
 * Embarazo, lactancia y somnolencia se verifican sustancia por sustancia y se toma el caso
 * más restrictivo: un filtro de Strapi sobre la composición coincide si *alguna* sustancia lo
 * cumple, no todas (§6.2 de la guía).
 *
 * 30-dic-2026: lo que no se sabe tampoco pasa. Sin edad, o sin saber si hay embarazo o lactancia,
 * un medicamento no es apto y el modelo tiene que preguntarlo (`datosQueFaltan`).
 */

/** Interruptor por variable de entorno: acepta "true" con mayúsculas o espacios ("True ", "TRUE"). */
export const encendido = (variable: string) => process.env[variable]?.trim().toLowerCase() === 'true';

export const TIPOS_NO_MEDICAMENTO = ['suplemento', 'dermocosmetico', 'dispositivoMedico', 'higienePersonal', 'otro'];
export const FRACCIONES_VENTA_LIBRE = ['V', 'VI'];

/** 12 años: debajo de esto, un medicamento sin edad mínima capturada no se recomienda. */
const EDAD_ADULTO_MESES = 144;

export interface Perfil {
  /** Edad de quien lo va a usar, en meses. null = no se sabe. */
  edadMeses: number | null;
  embarazo: boolean | null;
  lactancia: boolean | null;
  evitarSomnolencia: boolean | null;
  sexo: 'hombre' | 'mujer' | null;
  /** Vacías si no tiene o no lo ha dicho: el modelo lo pregunta, pero no es obligatorio contestar. */
  alergias: string[];
  enfermedades: string[];
  medicamentosActuales: string[];
}

export const PERFIL_VACIO: Perfil = {
  edadMeses: null, embarazo: null, lactancia: null, evitarSomnolencia: null,
  sexo: null, alergias: [], enfermedades: [], medicamentosActuales: [],
};

/** De 12 a 55 años se pregunta por embarazo y lactancia, salvo a hombres. */
const EDAD_FERTIL_MESES = [144, 56 * 12];

/** Lo que hay que preguntar antes de sugerir un medicamento a esta persona. */
export function datosQueFaltan(perfil: Perfil): string[] {
  const falta: string[] = [];
  if (perfil.edadMeses === null) falta.push('edad de quien lo va a usar');
  const edad = perfil.edadMeses;
  const puedeEmbarazo = perfil.sexo !== 'hombre' && (edad === null || (edad >= EDAD_FERTIL_MESES[0] && edad < EDAD_FERTIL_MESES[1]));
  const seSabe = perfil.embarazo === true || (perfil.embarazo !== null && perfil.lactancia !== null);
  if (puedeEmbarazo && !seSabe) falta.push('si es mujer, si está embarazada o lactando');
  return falta;
}

/** Lo que se toma o se absorbe: necesita los datos de la persona. Un termómetro o un jabón, no. */
export const necesitaPerfil = (p: any) => ['medicamento', 'suplemento'].includes(p.tipoProducto);

export interface Evaluacion {
  /** Se puede recomendar a este perfil. */
  apto: boolean;
  /** Por qué no (vacío si es apto). Textos cortos para el modelo. */
  motivos: string[];
  /** La ficha del producto y la de todas sus sustancias están revisadas. */
  revisada: boolean;
  /** Avisos que el modelo debe mencionar aunque sea apto. */
  avisos: string[];
}

const principiosDe = (p: any) =>
  (p.composicion ?? []).map((c: any) => c.principioActivo).filter(Boolean);

export function fichaRevisada(p: any): boolean {
  return p.estadoFicha === 'revisada' && principiosDe(p).every((pa: any) => pa.estadoFicha === 'revisada');
}

/**
 * ¿Embarazo o lactancia lo permiten? Solo si todas sus sustancias están marcadas
 * `compatible`. Sin sustancias capturadas solo pasan dispositivos e higiene (condones,
 * termómetros, jabón): de una crema o un suplemento sin composición no sabemos nada.
 */
function compatibleCon(p: any, campo: 'embarazo' | 'lactancia'): boolean {
  const principios = principiosDe(p);
  if (!principios.length) return ['dispositivoMedico', 'higienePersonal'].includes(p.tipoProducto);
  return principios.every((pa: any) => pa[campo] === 'compatible');
}

/** Inicio del motivo cuando solo faltan datos de la persona. */
export const FALTA_PREGUNTAR = 'falta preguntar';

export interface OpcionesReglas {
  soloRevisadas: boolean;
  /** Alergia a una marca → sus sustancias según el catálogo (lo arma catalogo.ts). */
  sustanciasPorTermino?: Record<string, string[]>;
}

/** Motivo por el que choca con sus alergias, o null. «No pude comprobarlo» también descarta. */
function motivoAlergia(p: any, alergias: string[], extra: Record<string, string[]> = {}): string | null {
  const texto = alergias.join(', ');
  const sustancias = sustanciasDe(p);
  if (['dispositivoMedico', 'higienePersonal'].includes(p.tipoProducto)) {
    // Lo que importa es el material (condones, guantes, vendas adhesivas), esté o no capturado.
    const material = /latex|adhesiv|cinta|esparadrapo|metal|niquel/.test(sin(texto)) ? 'no pude comprobar el material por su alergia' : null;
    if (material || !sustancias.length) return material;
  }
  const [r] = revisarAlergias(texto, [{ nombre: p.productName ?? '', producto: sustancias.length ? 'p' : null }], () => sustancias, extra);
  if (r.estado === 'conflicto') return `choca con su alergia (${r.motivo})`;
  return r.estado === 'no_pude' ? 'no pude comprobarlo contra su alergia' : null;
}

export function evaluar(p: any, perfil: Perfil, opciones: OpcionesReglas): Evaluacion {
  const motivos: string[] = [];
  const avisos: string[] = [];
  const revisada = fichaRevisada(p);
  const principios = principiosDe(p);

  if (!p.active) motivos.push('no está a la venta');
  if (!p.estadoFicha) motivos.push('sin ficha clínica');
  else if (opciones.soloRevisadas && !revisada) motivos.push('ficha sin revisar');

  if (p.conReceta === true) motivos.push('requiere receta médica');
  else if (!p.tipoProducto) motivos.push('sin tipo de producto');
  else if (p.tipoProducto === 'medicamento' && !FRACCIONES_VENTA_LIBRE.includes(p.fraccion)) {
    motivos.push(p.fraccion ? 'requiere receta médica' : 'sin fracción sanitaria capturada');
  }

  if (!((p.stock_central ?? 0) > 0)) motivos.push('sin existencia');

  if (!(p.price > 0)) motivos.push('sin precio');

  if (necesitaPerfil(p)) {
    const falta = datosQueFaltan(perfil);
    if (falta.length) motivos.push(`${FALTA_PREGUNTAR}: ${falta.join('; ')}`);
    const c = revisarCondiciones(p, [...perfil.enfermedades, ...perfil.medicamentosActuales]);
    motivos.push(...c.motivos);
    avisos.push(...c.avisos);
  }
  if (perfil.alergias.length) {
    const alergia = motivoAlergia(p, perfil.alergias, opciones.sustanciasPorTermino);
    if (alergia) motivos.push(alergia);
  }

  if (perfil.edadMeses !== null) {
    if (p.edadMinimaMeses != null && perfil.edadMeses < p.edadMinimaMeses) {
      motivos.push(`no apto para menores de ${textoEdad(p.edadMinimaMeses)}`);
    } else if (p.edadMinimaMeses == null && p.tipoProducto === 'medicamento' && perfil.edadMeses < EDAD_ADULTO_MESES) {
      motivos.push('sin edad mínima capturada para niños');
    }
  }
  if (perfil.embarazo && !compatibleCon(p, 'embarazo')) motivos.push('no confirmado como seguro en el embarazo');
  if (perfil.lactancia && !compatibleCon(p, 'lactancia')) motivos.push('no confirmado como seguro en la lactancia');

  const daSueno = principios.some((pa: any) => pa.causaSomnolencia === true);
  if (daSueno) {
    if (perfil.evitarSomnolencia) motivos.push('puede causar somnolencia');
    else avisos.push('puede causar somnolencia');
  }
  if (!revisada) avisos.push('ficha en revisión por el farmacéutico');

  return { apto: motivos.length === 0, motivos, revisada, avisos };
}

export function textoEdad(meses: number): string {
  if (meses < 24) return `${meses} meses`;
  return `${Math.floor(meses / 12)} años`;
}

/**
 * Edad que dio el modelo (años, con decimales para bebés) → meses. Fuera de rango = no se
 * sabe: mejor no filtrar por edad que filtrar con un número absurdo.
 */
export function mesesDeAnios(anios: unknown): number | null {
  if (typeof anios !== 'number' || !Number.isFinite(anios) || anios < 0 || anios > 120) return null;
  return Math.round(anios * 12);
}
