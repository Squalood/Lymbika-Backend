/**
 * Llena el `slug` de los principios activos e indicaciones que no lo tienen.
 *
 * Los que se crearon por API antes de diciembre de 2026 (pre-llenado con IA, import del
 * POS) quedaron sin slug: el admin lo llena al escribir el nombre, la API no. Desde entonces
 * lo completa el lifecycle de cada colección (src/utils/slug.ts); esto arregla los viejos.
 *
 *   node scripts/llenar-slugs.js              → solo muestra qué haría
 *   node scripts/llenar-slugs.js --confirmar  → escribe
 *
 * Variables (.env): LYMBIKA_API_URL (default: producción) y LYMBIKA_API_TOKEN (token Custom
 * con find y update de Principio-activo e Indicacion; el del pre-llenado ya los tiene).
 */
require('dotenv').config();

const API_URL = (process.env.LYMBIKA_API_URL || 'https://lymbika-backend.onrender.com').replace(/\/$/, '');
const TOKEN = process.env.LYMBIKA_API_TOKEN;
const CONFIRMAR = process.argv.includes('--confirmar');

// Misma regla que src/utils/slug.ts (este script es JS y no importa TS).
const slugDe = (nombre) =>
  nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function api(ruta, opciones = {}) {
  const r = await fetch(`${API_URL}/api${ruta}`, {
    ...opciones,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', ...opciones.headers },
  });
  if (!r.ok) throw new Error(`${opciones.method ?? 'GET'} ${ruta}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
}

async function todos(coleccion) {
  const filas = [];
  for (let pagina = 1; ; pagina++) {
    const j = await api(`/${coleccion}?fields[0]=nombre&fields[1]=slug&pagination[page]=${pagina}&pagination[pageSize]=100`);
    filas.push(...j.data);
    if (pagina >= j.meta.pagination.pageCount) return filas;
  }
}

async function llenar(coleccion) {
  const filas = await todos(coleccion);
  const usados = new Set(filas.map((f) => f.slug).filter(Boolean));
  const faltan = filas.filter((f) => !f.slug && f.nombre);
  console.log(`\n${coleccion}: ${filas.length} en total, ${faltan.length} sin slug`);

  for (const f of faltan) {
    const base = slugDe(f.nombre) || 'sin-nombre';
    let slug = base;
    for (let n = 2; usados.has(slug); n++) slug = `${base}-${n}`;
    usados.add(slug);
    console.log(`  ${f.nombre} → ${slug}`);
    if (CONFIRMAR) {
      await api(`/${coleccion}/${f.documentId}`, { method: 'PUT', body: JSON.stringify({ data: { slug } }) });
    }
  }
}

(async () => {
  if (!TOKEN) throw new Error('Falta LYMBIKA_API_TOKEN en .env');
  console.log(`${CONFIRMAR ? 'Escribiendo en' : 'Simulación (sin --confirmar no se escribe nada) contra'} ${API_URL}`);
  await llenar('principios-activos');
  await llenar('indicaciones');
  if (!CONFIRMAR) console.log('\nPara aplicar: node scripts/llenar-slugs.js --confirmar');
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
