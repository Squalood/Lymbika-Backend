import { sin } from '../../consulta/utils/alergias-receta';
import { esAine, sustanciasDe } from './sustancias';

/**
 * Enfermedades y medicamentos que ya toma la persona → qué sustancias de venta libre no sugerirle.
 *
 * Tabla con el visto bueno del Dr. Parra, sin cambios (30-dic-2026, avisado por Adrián). Se armó sin
 * fuente oficial y del lado conservador; cubre las sustancias de venta libre del catálogo. Cualquier
 * cambio necesita otra vez su visto bueno.
 * Lo que no esté aquí no se adivina: no se sugiere ningún medicamento y se manda a consultar.
 */

const GRUPOS = {
  aine: (s: string) => esAine(s),
  salicilato: (s: string) => /salicilat|acetilsalicilic/.test(s),
  descongestivo: (s: string) => /fenilefrina|efedrina|oximetazolina|nafazolina|xilometazolina/.test(s),
  antihistaminicoSedante: (s: string) => /clorfen|difenhidramina|dimenhidrinato|meclozina|doxilamina|hidroxizina|bromfeniramina/.test(s),
  anticolinergico: (s: string) => /hioscina|escopolamina|atropina/.test(s),
  paracetamol: (s: string) => /paracetamol|acetaminofen/.test(s),
  sodio: (s: string) => /bicarbonato de sodio|citrato de sodio/.test(s),
  antiacido: (s: string) => /magnesio|aluminio|magaldrato|carbonato de calcio/.test(s),
  cafeina: (s: string) => /cafeina/.test(s),
  dextrometorfano: (s: string) => /dextrometorfano/.test(s),
  amantadina: (s: string) => /amantadina/.test(s),
} as const;
type Grupo = keyof typeof GRUPOS;

interface Condicion {
  nombre: string;
  dice: RegExp;
  evita: Grupo[];
  /** También lo que cause somnolencia. */
  evitaSueno?: boolean;
  aviso?: string;
}

const PRESION: Grupo[] = ['descongestivo', 'aine', 'salicilato', 'sodio', 'cafeina'];
const SANGRADO: Grupo[] = ['aine', 'salicilato'];
const AZUCAR = 'con diabetes, revisar en el empaque que no tenga azúcar';

/** Se comparan sin acentos y en minúsculas. Un texto puede coincidir con varias. */
const CONDICIONES: Condicion[] = [
  // ── Enfermedades ──
  { nombre: 'hipertensión', dice: /hipertens|presion (?:arterial )?(?:alta|elevada)|alta presion/, evita: PRESION },
  { nombre: 'enfermedad del corazón', dice: /cardia|corazon|infarto|angina|arritmia|\bstent\b|marcapasos/, evita: [...PRESION, 'anticolinergico'] },
  { nombre: 'enfermedad del riñón', dice: /renal|rinon|dialisis/, evita: [...SANGRADO, 'sodio', 'antiacido'] },
  { nombre: 'enfermedad del hígado', dice: /higado|hepat|cirrosis/, evita: [...SANGRADO, 'paracetamol', 'sodio'] },
  { nombre: 'gastritis o úlcera', dice: /gastritis|ulcera|reflujo|sangrado (?:gastrico|gastrointestinal|digestivo)/, evita: SANGRADO },
  { nombre: 'asma', dice: /\basma/, evita: SANGRADO },
  { nombre: 'EPOC', dice: /\bepoc\b|enfisema/, evita: ['antihistaminicoSedante', 'dextrometorfano'], evitaSueno: true },
  { nombre: 'glaucoma', dice: /glaucoma/, evita: ['descongestivo', 'antihistaminicoSedante', 'anticolinergico', 'amantadina'] },
  { nombre: 'próstata', dice: /prostat|retencion urinaria/, evita: ['descongestivo', 'antihistaminicoSedante', 'anticolinergico'] },
  { nombre: 'hipertiroidismo', dice: /hipertiroid/, evita: ['descongestivo', 'cafeina'] },
  { nombre: 'hipotiroidismo', dice: /hipotiroid|levotiroxina|eutirox/, evita: ['antiacido'] },
  { nombre: 'epilepsia', dice: /epilep|convulsi/, evita: ['antihistaminicoSedante', 'amantadina', 'cafeina'] },
  { nombre: 'diabetes', dice: /diabet|azucar alta|metformina|insulina|glibenclamida|glimepirida|sitagliptina/, evita: ['descongestivo'], aviso: AZUCAR },
  { nombre: 'problemas de coagulación', dice: /coagul|hemofilia|trombosis|embolia|plaquetas/, evita: SANGRADO },
  { nombre: 'derrame cerebral', dice: /derrame cerebral|\bevc\b|cerebrovascular/, evita: PRESION },
  { nombre: 'dengue', dice: /dengue/, evita: SANGRADO },
  // ── Medicamentos que ya toma ──
  { nombre: 'anticoagulante', dice: /warfarina|acenocumarol|rivaroxaban|apixaban|dabigatran|heparina|enoxaparina|clopidogrel|ticagrelor|prasugrel|coumadin|xarelto|eliquis|plavix/, evita: SANGRADO },
  { nombre: 'antiinflamatorio o aspirina', dice: /aspirina|antiinflamatori|\baines?\b/, evita: SANGRADO },
  { nombre: 'medicamento para la presión', dice: /sartan\b|\w+pril\b|dipino\b|metoprolol|propranolol|atenolol|bisoprolol|carvedilol|hidroclorotiazida|clortalidona|furosemida|espironolactona|para la presion|antihipertensiv/, evita: PRESION },
  { nombre: 'antidepresivo', dice: /antidepresiv|fluoxetina|sertralina|paroxetina|citalopram|venlafaxina|duloxetina/, evita: [...SANGRADO, 'dextrometorfano'] },
  { nombre: 'inhibidor de la MAO', dice: /\bimao\b|selegilina|rasagilina|fenelzina|moclobemida|tranilcipromina/, evita: ['descongestivo', 'dextrometorfano', 'antihistaminicoSedante', 'cafeina'] },
  { nombre: 'medicamento que da sueño', dice: /\w+zepam\b|alprazolam|zolpidem|quetiapina|pregabalina|gabapentina|tramadol|para dormir|sedante/, evita: ['antihistaminicoSedante', 'dextrometorfano'], evitaSueno: true },
  { nombre: 'litio', dice: /\blitio\b/, evita: [...SANGRADO, 'sodio'] },
  { nombre: 'metotrexato', dice: /metotrexat/, evita: SANGRADO },
  { nombre: 'corticoide', dice: /prednison|prednisolon|dexametasona|deflazacort|cortico|cortison/, evita: SANGRADO },
  { nombre: 'paracetamol', dice: /paracetamol|acetaminofen|tempra|tylenol/, evita: ['paracetamol'] },
];

/** «ninguna», «no tiene», «nada»: el modelo a veces lo escribe en vez de mandar la lista vacía. */
const NADA = /^(?:no(?: (?:tiene|tengo|toma|tomo|padece|hay))?(?: (?:ningun[oa]?|nada))?|ningun[oa]?s?(?: \w+)?|nada|san[oa]|n\/?a)\.?$/;
const limpias = (textos: string[]) => textos.map((t) => sin(t).trim()).filter((t) => t && !NADA.test(t));

/** Lo que la persona dijo y la tabla no conoce: con eso no se sugiere ningún medicamento. */
export function sinRegla(textos: string[]): string[] {
  return limpias(textos).filter((t) => !CONDICIONES.some((c) => c.dice.test(t)) && !esAine(t));
}

/** Motivos por los que un medicamento no va con esas condiciones, y avisos si sí puede ir. */
export function revisarCondiciones(p: any, textos: string[]): { motivos: string[]; avisos: string[] } {
  const dichas = limpias(textos);
  if (!dichas.length) return { motivos: [], avisos: [] };
  const sustancias = sustanciasDe(p).map(sin);
  if (!sustancias.length) return { motivos: ['sin sustancias capturadas para compararlo con su enfermedad o medicamento'], avisos: [] };

  const motivos = new Set<string>();
  const avisos = new Set<string>();
  const daSueno = (p.composicion ?? []).some((c: any) => c?.principioActivo?.causaSomnolencia === true);
  for (const t of dichas) {
    // Un antiinflamatorio que ya toma («naproxeno») cuenta como la fila de antiinflamatorios.
    const filas = CONDICIONES.filter((c) => c.dice.test(t) || (c.nombre.startsWith('antiinflamatorio') && esAine(t)));
    if (!filas.length) motivos.add(`no tengo una regla para «${t}»: debe consultarlo con médico o farmacéutico`);
    for (const c of filas) {
      if (c.evita.some((g) => sustancias.some(GRUPOS[g])) || (c.evitaSueno && daSueno)) {
        motivos.add(`no recomendable con ${c.nombre}`);
      } else if (c.aviso) avisos.add(c.aviso);
    }
  }
  return { motivos: [...motivos], avisos: [...avisos] };
}
