import { encendido, evaluar, fichaRevisada, PERFIL_VACIO, textoEdad, TIPOS_NO_MEDICAMENTO, FRACCIONES_VENTA_LIBRE, type Perfil } from './reglas';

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
export async function candidatos(ids: string[], perfil: Perfil) {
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

  const opciones = { soloRevisadas: soloRevisadas() };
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
  };
}

/** Búsqueda por nombre o sustancia (incluye los que requieren receta, marcados como no aptos). */
export async function buscar(texto: string, perfil: Perfil) {
  const t = texto.trim().slice(0, 80);
  if (t.length < 3) return { productos: [], aptos: [] };
  const filas = await strapi.documents(UID).findMany({
    status: 'published',
    fields: CAMPOS as any,
    populate: POPULATE,
    filters: { active: true, $or: [{ productName: { $containsi: t } }, { sal: { $containsi: t } }] } as any,
    limit: 6,
  });
  const opciones = { soloRevisadas: soloRevisadas() };
  const evaluados = (filas as any[]).map((p) => ({ p, ev: evaluar(p, perfil, opciones) }));
  return {
    productos: evaluados.map(({ p, ev }) => resumen(p, ev)),
    aptos: evaluados.filter(({ ev }) => ev.apto).map(({ p }) => p),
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
  const ev = evaluar(p, perfil ?? PERFIL_VACIO, { soloRevisadas: soloRevisadas() });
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
