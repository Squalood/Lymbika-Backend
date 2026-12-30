import { leerAlergenos, sin } from '../../consulta/utils/alergias-receta';
import { datosQueFaltan, encendido, evaluar, FALTA_PREGUNTAR, fichaRevisada, textoEdad, TIPOS_NO_MEDICAMENTO, FRACCIONES_VENTA_LIBRE, type OpcionesReglas, type Perfil } from './reglas';
import { sinRegla } from './condiciones';
import { choqueEntre, sustanciasDe } from './sustancias';

/**
 * Lectura del catálogo para el recomendador. Todo con el Document Service y solo lo
 * publicado: lo mismo que ve la tienda.
 */

const UID = 'api::product.product';

/** Para comparar sin mayúsculas, acentos ni espacios (igual que el import del CSV). */
export const clave = (v: string) =>
  v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[\s_\-.]+/g, '');

const soloRevisadas = () => encendido('RECOMENDADOR_SOLO_REVISADAS');

// Campos que necesitan las reglas, el modelo y la tarjeta del frontend (ProductCard).
const CAMPOS = [
  'productName', 'slug', 'sal', 'price', 'priceMember', 'conReceta', 'active', 'stock_central',
  'tipoProducto', 'fraccion', 'edadMinimaMeses', 'estadoFicha', 'formaFarmaceutica',
  'contenidoCantidad', 'contenidoUnidad', 'sinAzucar',
];
const POPULATE: any = {
  images: { fields: ['url'] },
  category: { fields: ['categoryName', 'slug'] },
  indicaciones: { fields: ['nombre'] },
  composicion: {
    populate: {
      principioActivo: { fields: ['nombre', 'embarazo', 'lactancia', 'causaSomnolencia', 'estadoFicha'] },
    },
  },
};

// ── Indicaciones ─────────────────────────────────────────────────────────────

export interface Indicacion {
  documentId: string;
  nombre: string;
  sinonimos: string | null;
  senalesAlarma: string | null;
  especialidades: string[];
}

// Son ~150 y cambian poco: se cachean 10 min. El prompt del sistema las lista, así que
// mientras no cambian el prefijo es idéntico y la caché de Anthropic lo reaprovecha.
let cacheIndicaciones: { hasta: number; lista: Indicacion[] } | null = null;

export async function indicaciones(): Promise<Indicacion[]> {
  if (cacheIndicaciones && cacheIndicaciones.hasta > Date.now()) return cacheIndicaciones.lista;
  const filas = await strapi.documents('api::indicacion.indicacion').findMany({
    fields: ['nombre', 'sinonimos', 'senalesAlarma'],
    populate: { especialidades: { fields: ['serviceName'] } } as any,
    sort: 'nombre:asc',
  });
  const lista = (filas as any[]).map((i) => ({
    documentId: i.documentId,
    nombre: i.nombre,
    sinonimos: i.sinonimos,
    senalesAlarma: i.senalesAlarma,
    especialidades: (i.especialidades ?? []).map((e: any) => e.serviceName).filter(Boolean),
  }));
  cacheIndicaciones = { hasta: Date.now() + 10 * 60_000, lista };
  return lista;
}

/** Resuelve los nombres que eligió el modelo contra la lista (nombre o sinónimo). */
export async function resolverIndicaciones(nombres: string[]) {
  const lista = await indicaciones();
  const encontradas: Indicacion[] = [];
  const noEncontradas: string[] = [];
  for (const nombre of nombres) {
    const k = clave(nombre);
    const ind = lista.find((i) => clave(i.nombre) === k)
      ?? lista.find((i) => (i.sinonimos ?? '').split(/[,;\n]/).some((s) => s.trim() && clave(s) === k));
    if (ind && !encontradas.includes(ind)) encontradas.push(ind);
    else if (!ind) noEncontradas.push(nombre);
  }
  return { encontradas, noEncontradas };
}

// ── Productos ────────────────────────────────────────────────────────────────

/** Lo que ve el modelo de un producto: corto, sin precios (los pone la tarjeta). */
function resumen(p: any, ev: ReturnType<typeof evaluar>) {
  const contenido = p.contenidoCantidad && p.contenidoUnidad ? `${p.contenidoCantidad} ${p.contenidoUnidad}` : null;
  return {
    slug: p.slug,
    nombre: p.productName?.trim(),
    tipo: p.tipoProducto,
    sustancias: p.sal?.trim() || null,
    forma: p.formaFarmaceutica ?? null,
    contenido,
    edadMinima: p.edadMinimaMeses != null ? textoEdad(p.edadMinimaMeses) : null,
    sinAzucar: p.sinAzucar ?? null,
    paraQue: (p.indicaciones ?? []).map((i: any) => i.nombre),
    apto: ev.apto,
    ...(ev.motivos.length ? { motivos: ev.motivos } : {}),
    ...(ev.avisos.length ? { avisos: ev.avisos } : {}),
  };
}

/** Lo que pinta el frontend con su ProductCard: misma forma que la API REST de productos. */
export function tarjeta(p: any) {
  return {
    id: p.id,
    documentId: p.documentId,
    productName: p.productName,
    slug: p.slug,
    sal: p.sal,
    price: p.price,
    priceMember: p.priceMember,
    conReceta: p.conReceta,
    images: (p.images ?? []).map((i: any) => ({ url: i.url })),
    category: p.category ? { categoryName: p.category.categoryName, slug: p.category.slug } : null,
    fichaRevisada: fichaRevisada(p),
  };
}

/**
 * Candidatos para unas indicaciones y un perfil. La consulta ya descarta lo obvio (receta,
 * inactivo, sin ficha); `evaluar` vuelve a revisar todo y aplica lo que depende de la persona.
 * Regresa los aptos (máx. 8, primero los revisados) y cuántos se descartaron por qué.
 */
export async function candidatos(ids: string[], perfilDicho: Perfil, molestias: string[] = []) {
  const perfil = sinMolestiaActual(perfilDicho, molestias);
  const filas = await strapi.documents(UID).findMany({
    status: 'published',
    fields: CAMPOS as any,
    populate: POPULATE,
    filters: {
      active: true,
      estadoFicha: soloRevisadas() ? { $eq: 'revisada' } : { $notNull: true },
      stock_central: { $gt: 0 },
      indicaciones: { documentId: { $in: ids } },
      $and: [
        { $or: [{ conReceta: false }, { conReceta: { $null: true } }] },
        {
          $or: [
            { tipoProducto: { $in: TIPOS_NO_MEDICAMENTO } },
            { tipoProducto: 'medicamento', fraccion: { $in: FRACCIONES_VENTA_LIBRE } },
          ],
        },
      ],
    } as any,
    limit: 200,
  });

  const opciones = await opcionesPara(perfil);
  const aptos: any[] = [];
  const descartados: Record<string, number> = {};
  for (const p of filas as any[]) {
    const ev = evaluar(p, perfil, opciones);
    if (ev.apto) aptos.push({ p, ev });
    else for (const m of ev.motivos) descartados[m] = (descartados[m] ?? 0) + 1;
  }
  aptos.sort((a, b) => Number(b.ev.revisada) - Number(a.ev.revisada) || (a.p.price ?? 0) - (b.p.price ?? 0));
  const elegidos = aptos.slice(0, 8);
  return {
    productos: elegidos.map(({ p, ev }) => resumen(p, ev)),
    aptos: elegidos.map(({ p }) => p),
    descartados,
    faltaPreguntar: Object.keys(descartados).some((m) => m.startsWith(FALTA_PREGUNTAR)) ? datosQueFaltan(perfil) : [],
  };
}

/**
 * El modelo a veces pone la molestia de hoy («gripa») como enfermedad. Si la tabla no la conoce y es
 * justo lo que se está buscando, no cuenta; las que sí conoce (gastritis) siguen contando.
 */
function sinMolestiaActual(perfil: Perfil, molestias: string[]): Perfil {
  if (!perfil.enfermedades.length || !molestias.length) return perfil;
  const actuales = new Set(molestias.map(clave));
  const desconocidas = new Set(sinRegla(perfil.enfermedades));
  return { ...perfil, enfermedades: perfil.enfermedades.filter((e) => !(desconocidas.has(sin(e).trim()) && actuales.has(clave(e)))) };
}

/** Reglas para este perfil. Una alergia a una marca («Voltaren») se traduce por el catálogo. */
async function opcionesPara(perfil: Perfil): Promise<OpcionesReglas> {
  const sustanciasPorTermino: Record<string, string[]> = {};
  if (perfil.alergias.length) {
    const { terminos } = leerAlergenos(perfil.alergias.join(', '));
    const catalogo = terminos.length ? await indice() : [];
    for (const t of terminos.slice(0, 6)) {
      const k = clave(t);
      const subs = catalogo.filter((p) => clave(p.nombre).includes(k)).slice(0, 5).flatMap((p) => p.sustancias);
      sustanciasPorTermino[t] = [...new Set(subs)].filter((s) => sin(s) !== t);
    }
  }
  return { soloRevisadas: soloRevisadas(), sustanciasPorTermino };
}

// ── Búsqueda por nombre ──────────────────────────────────────────────────────

interface Entrada { documentId: string; nombre: string; sustancias: string[]; texto: string; pegado: string }

/**
 * Índice en memoria del catálogo activo (nombre, sal, sustancias y sus sinónimos), sin acentos: en
 * Postgres «acetilsalicilico» no encuentra «acetilsalicílico». Existencia y precio no van aquí: se
 * leen al momento con los productos encontrados.
 */
let cacheIndice: { hasta: number; lista: Promise<Entrada[]> } | null = null;

function indice(): Promise<Entrada[]> {
  if (cacheIndice && cacheIndice.hasta > Date.now()) return cacheIndice.lista;
  const lista = leerIndice();
  cacheIndice = { hasta: Date.now() + 10 * 60_000, lista };
  lista.catch(() => { cacheIndice = null; });
  return lista;
}

async function leerIndice(): Promise<Entrada[]> {
  const filas = await strapi.documents(UID).findMany({
    status: 'published',
    fields: ['productName', 'sal'] as any,
    populate: { composicion: { populate: { principioActivo: { fields: ['nombre', 'sinonimos'] } } } } as any,
    filters: { active: true } as any,
    limit: 10_000,
  });
  return (filas as any[]).map((p) => {
    const sinonimos = (p.composicion ?? []).map((c: any) => `${c.principioActivo?.nombre ?? ''} ${c.principioActivo?.sinonimos ?? ''}`);
    const texto = sin([p.productName, p.sal, ...sinonimos].filter(Boolean).join(' '));
    return { documentId: p.documentId, nombre: sin(p.productName).trim(), sustancias: sustanciasDe(p), texto, pegado: texto.replace(/\s+/g, '') };
  });
}

const PRESENTACION = new Set((
  'mg g gr mcg ml ui l tableta tabletas tab tabs pastilla pastillas capsula capsulas cap caps jarabe suspension solucion ' +
  'gotas crema gel pomada unguento sobre sobres caja frasco pieza piezas pza con de del la el los las para sin y o un una ' +
  'en quiero busco tienes tienen medicamento medicina producto generico'
).split(' '));

/** Separa lo que identifica al producto («loratadina») de la dosis y presentación («10 mg tabletas»). */
export function partesDeBusqueda(texto: string) {
  const t = sin(texto).slice(0, 80);
  const dosis = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(mg|mcg|ml|g|ui|%)/g)].map((m) => m[1].replace(',', '.') + m[2]);
  const todas = t.replace(/\d+(?:[.,]\d+)?\s*(?:mg|mcg|ml|g|ui|%)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const detalles = todas.filter((w) => PRESENTACION.has(w) && w.length > 3);
  return { palabras: todas.filter((w) => !PRESENTACION.has(w) && (w.length > 1 || /\d/.test(w))), dosis, detalles };
}

/** Los que más se parecen. Si ninguno tiene todas las palabras, los que tengan alguna de 4 letras o más. */
export function ordenarBusqueda(lista: Entrada[], texto: string, max = 20): { e: Entrada; puntos: number }[] {
  const { palabras, dosis, detalles } = partesDeBusqueda(texto);
  if (!palabras.some((w) => w.length >= 3)) return [];
  const largas = palabras.filter((w) => w.length >= 4);
  const conTodas = lista.filter((e) => palabras.every((w) => e.texto.includes(w)));
  const base = conTodas.length ? conTodas : lista.filter((e) => largas.some((w) => e.texto.includes(w)));
  return base.map((e) => {
    let puntos = palabras.filter((w) => e.texto.includes(w)).length * 10;
    if (e.nombre.startsWith(palabras[0])) puntos += 6;
    else if (palabras.some((w) => e.nombre.includes(w))) puntos += 3;
    if (e.sustancias.length === 1) puntos += 1; // el de una sola sustancia antes que el combinado
    puntos += dosis.filter((d) => new RegExp(`(?<![\\d.])${d.replace('.', '\\.')}`).test(e.pegado)).length * 2;
    puntos += detalles.filter((w) => e.texto.includes(w.replace(/s$/, ''))).length;
    return { e, puntos };
  }).sort((a, b) => b.puntos - a.puntos || a.e.nombre.localeCompare(b.e.nombre)).slice(0, max);
}

/** Búsqueda por nombre o sustancia (incluye los que requieren receta, marcados como no aptos). */
export async function buscar(texto: string, perfil: Perfil) {
  const hallados = ordenarBusqueda(await indice(), texto);
  if (!hallados.length) return { productos: [], aptos: [], faltaPreguntar: [] };
  const filas = await strapi.documents(UID).findMany({
    status: 'published',
    fields: CAMPOS as any,
    populate: POPULATE,
    filters: { active: true, documentId: { $in: hallados.map(({ e }) => e.documentId) } } as any,
    limit: hallados.length,
  });
  const puntos = new Map(hallados.map(({ e, puntos: n }) => [e.documentId, n]));
  const valor = (p: any) => (puntos.get(p.documentId) ?? 0) + (p.stock_central > 0 && p.price > 0 ? 5 : 0);
  const opciones = await opcionesPara(perfil);
  const evaluados = (filas as any[]).sort((a, b) => valor(b) - valor(a)).slice(0, 6).map((p) => ({ p, ev: evaluar(p, perfil, opciones) }));
  return {
    productos: evaluados.map(({ p, ev }) => resumen(p, ev)),
    aptos: evaluados.filter(({ ev }) => ev.apto).map(({ p }) => p),
    faltaPreguntar: evaluados.some(({ ev }) => ev.motivos.length === 1 && ev.motivos[0].startsWith(FALTA_PREGUNTAR)) ? datosQueFaltan(perfil) : [],
  };
}

// ── Kits ─────────────────────────────────────────────────────────────────────

/**
 * Un producto por necesidad, sin sustancias repetidas ni dos antiinflamatorios. Prueba las
 * combinaciones y se queda con la que cubre más necesidades (y, a igualdad, los primeros de cada
 * lista). Un producto puede cubrir dos: un antigripal ya trae para la fiebre.
 */
export function combinarKit(opciones: any[][]): (any | null)[] {
  let mejor: { cubre: number; costo: number; elegidos: (any | null)[] } = { cubre: -1, costo: 0, elegidos: [] };
  const probar = (i: number, elegidos: (any | null)[], costo: number) => {
    if (i === opciones.length) {
      const cubre = elegidos.filter(Boolean).length;
      if (cubre > mejor.cubre || (cubre === mejor.cubre && costo < mejor.costo)) mejor = { cubre, costo, elegidos };
      return;
    }
    opciones[i].slice(0, 6).forEach((p, lugar) => {
      const yaVa = elegidos.some((e) => e?.slug === p.slug);
      if (yaVa || !elegidos.some((e) => e && choqueEntre(e, p))) probar(i + 1, [...elegidos, p], costo + lugar);
    });
    probar(i + 1, [...elegidos, null], costo);
  };
  probar(0, [], 0);
  return mejor.elegidos;
}

export async function armarKit(necesidades: Indicacion[], perfil: Perfil) {
  const nombres = necesidades.map((n) => n.nombre);
  const porNecesidad = await Promise.all(necesidades.map((n) => candidatos([n.documentId], perfil, nombres)));
  const faltaPreguntar = [...new Set(porNecesidad.flatMap((c) => c.faltaPreguntar))];
  if (faltaPreguntar.length) return { faltaPreguntar, productos: [], kit: [], sinProducto: [] };

  const elegidos = combinarKit(porNecesidad.map((c) => c.aptos));
  const kit = [...new Map(elegidos.filter(Boolean).map((p) => [p.slug, p])).values()];
  return {
    faltaPreguntar,
    kit,
    productos: kit.map((p) => ({
      ...porNecesidad.flatMap((c) => c.productos).find((r) => r.slug === p.slug)!,
      cubre: nombres.filter((_, i) => elegidos[i]?.slug === p.slug),
    })),
    sinProducto: nombres.flatMap((necesidad, i) => (elegidos[i] ? [] : [{
      necesidad,
      motivos: porNecesidad[i].aptos.length ? ['repetiría una sustancia del kit'] : Object.keys(porNecesidad[i].descartados),
    }])),
  };
}

const recorte = (v: unknown, max = 500) => {
  if (typeof v !== 'string' || !v.trim()) return null;
  const s = v.trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
};

/** Ficha para responder dudas de un producto ("¿da sueño?", "¿lo puedo tomar embarazada?"). */
export async function ficha(slug: string, perfil: Perfil) {
  const p: any = await strapi.documents(UID).findFirst({
    status: 'published',
    filters: { slug, active: true } as any,
    fields: [...CAMPOS, 'posologia', 'advertenciasAdicionales', 'requiereRefrigeracion'] as any,
    populate: {
      ...POPULATE,
      composicion: {
        populate: {
          principioActivo: {
            fields: [
              'nombre', 'embarazo', 'lactancia', 'causaSomnolencia', 'esAntibiotico', 'estadoFicha',
              'contraindicaciones', 'advertencias', 'interacciones', 'efectosAdversos',
            ],
          },
        },
      },
    },
  });
  if (!p) return { error: 'No encontré ese producto' };
  const ev = evaluar(p, perfil, await opcionesPara(perfil));
  return {
    producto: resumen(p, ev),
    // Solo si viene del empaque o del instructivo: el pre-llenado con IA nunca la llena.
    comoSeUsa: recorte(p.posologia, 800),
    advertenciasDelProducto: recorte(p.advertenciasAdicionales),
    requiereRefrigeracion: p.requiereRefrigeracion ?? null,
    sustancias: (p.composicion ?? []).map((c: any) => c.principioActivo).filter(Boolean).map((pa: any) => ({
      nombre: pa.nombre,
      embarazo: pa.embarazo ?? 'sinDatos',
      lactancia: pa.lactancia ?? 'sinDatos',
      causaSomnolencia: pa.causaSomnolencia ?? null,
      esAntibiotico: pa.esAntibiotico ?? null,
      contraindicaciones: recorte(pa.contraindicaciones),
      advertencias: recorte(pa.advertencias),
      interacciones: recorte(pa.interacciones),
      efectosAdversos: recorte(pa.efectosAdversos),
    })),
    apto: ev.apto ? p : null,
  };
}
