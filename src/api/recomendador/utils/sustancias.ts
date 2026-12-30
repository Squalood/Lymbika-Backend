import { FAMILIAS, sin, sustanciasDeSal } from '../../consulta/utils/alergias-receta';

/** Sustancias de un producto y cuándo dos productos repiten una. Puro: sin base de datos. */

/** Sales, presentaciones y palabras que no cambian la sustancia. */
const NO_CAMBIA = new Set((
  'sodico sodica potasico potasica calcico magnesico clorhidrato hidrocloruro bromhidrato trihidrato monohidrato ' +
  'anhidro maleato fumarato succinato besilato tartrato mesilato dosis extracto aceite tableta tabletas capsula capsulas'
).split(' '));

/** Todas las que se conocen: principios activos de la composición y el texto de `sal`. */
export function sustanciasDe(p: any): string[] {
  const nombres = [
    ...(p.composicion ?? []).map((c: any) => c?.principioActivo?.nombre).filter(Boolean),
    ...sustanciasDeSal(p.sal),
  ].map((s: string) => String(s).trim());
  return [...new Set(nombres)].filter((s) => claveSustancia(s));
}

/** «Paracetamol 500 mg» y «paracetamol» → la misma clave. Vacía si no nombra una sustancia («1 dosis»). */
export function claveSustancia(s: string): string {
  return sin(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
    .filter((w) => w.length >= 4 && !/\d/.test(w) && !NO_CAMBIA.has(w))
    .sort().join(' ');
}

const AINES = new Set(FAMILIAS.find((f) => f.clave === 'aines')!.sustancias.map(claveSustancia));
export const esAine = (s: string) => AINES.has(claveSustancia(s));

/**
 * ¿Estos dos productos no van juntos? Misma sustancia (dos con paracetamol son sobredosis) o dos
 * antiinflamatorios distintos. Devuelve cuál, para decírselo al modelo.
 */
export function choqueEntre(a: any, b: any): string | null {
  // En un dispositivo, `sal` trae el material («plástico»): dos iguales no son sobredosis.
  if ([a, b].some((p) => ['dispositivoMedico', 'higienePersonal'].includes(p.tipoProducto))) return null;
  const deA = sustanciasDe(a);
  const deB = sustanciasDe(b);
  const claves = new Set(deB.map(claveSustancia));
  const repetida = deA.find((s) => claves.has(claveSustancia(s)));
  if (repetida) return `repite ${repetida}`;
  return deA.some(esAine) && deB.some(esAine) ? 'dos antiinflamatorios' : null;
}
