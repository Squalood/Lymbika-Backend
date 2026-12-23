/**
 * Carga la lista de estudios de imagen de una farmacia para cobrarlos en el POS, por la API
 * REST y con un API token del entorno destino.
 *
 *   STRAPI_URL=https://lymbika-backend.onrender.com STRAPI_TOKEN=... \
 *     node scripts/importar-estudios.js <documentId de la farmacia>             # simulación
 *   ... node scripts/importar-estudios.js <documentId de la farmacia> --aplicar  # escribe
 *
 * Por cada estudio de scripts/estudios-imagen/rc-farma.json: un medical-service tipo `study`,
 * un service-rate con el precio y la relación en `consultas` de la farmacia.
 *
 * Reglas (por qué así):
 * - Va por REST, como importar-catalogo-cirugias.js: el destino es explícito y no puede ser
 *   por accidente la BD del .env local.
 * - Idempotente por slug (`estudio-…`). Lo que ya existe no se toca: el precio editado en el
 *   POS o en el admin manda. Repetirlo solo crea lo que falte, también si se cortó a la mitad.
 * - `consultas` se agrega con `connect`: nunca quita las que la farmacia ya tiene.
 * - Sin especialidad ni doctor, a propósito: la tienda oculta los estudios sin especialidad, y
 *   con doctor saldrían en su perfil público.
 * - El precio va sin IVA; el POS lo suma al cobrar.
 */

const fs = require('node:fs');
const path = require('node:path');

const URL_BASE = (process.env.STRAPI_URL || '').replace(/\/$/, '');
const TOKEN = process.env.STRAPI_TOKEN || '';
const APLICAR = process.argv.includes('--aplicar');
const FARMACIA = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ARCHIVO = path.join(__dirname, 'estudios-imagen', 'rc-farma.json');

if (!URL_BASE || !TOKEN || !FARMACIA) {
  console.error('Faltan STRAPI_URL, STRAPI_TOKEN o el documentId de la farmacia (token con find/create de medical-service y service-rate, y findOne/update de pharmacy).');
  process.exit(2);
}

async function api(metodo, ruta, cuerpo) {
  const res = await fetch(URL_BASE + '/api' + ruta, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await res.text();
  const json = texto ? JSON.parse(texto) : null;
  if (!res.ok) throw new Error(`${metodo} ${ruta.split('?')[0]} → ${res.status} ${json?.error?.message || texto.slice(0, 200)}`);
  return json;
}

const slugDe = (nombre) =>
  'estudio-' + nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

(async () => {
  const estudios = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')).map((e) => ({ ...e, slug: slugDe(e.nombre) }));
  if (new Set(estudios.map((e) => e.slug)).size !== estudios.length) throw new Error('Hay estudios con el mismo slug en el archivo.');

  const farmacia = (await api('GET', `/pharmacies/${FARMACIA}?fields[0]=nombre&populate[consultas][fields][0]=documentId`)).data;
  const asignados = new Set((farmacia.consultas ?? []).map((c) => c.documentId));
  console.log(`Destino: ${URL_BASE} · farmacia: ${farmacia.nombre} · ya asignados: ${asignados.size}`);

  const FILTRO = 'filters[slug][$startsWith]=estudio-&fields[0]=slug&pagination[pageSize]=5000';
  const servicios = new Map((await api('GET', `/medical-services?${FILTRO}`)).data.map((s) => [s.slug, s.documentId]));
  // Un borrador sin publicar no sale en el POS y crear otro lo duplicaría: se avisa y se omite.
  const borradores = new Set((await api('GET', `/medical-services?status=draft&${FILTRO}`)).data.map((s) => s.slug).filter((s) => !servicios.has(s)));
  const tarifas = new Map(
    (await api('GET', '/service-rates?filters[medical_service][slug][$startsWith]=estudio-&fields[0]=price&populate[medical_service][fields][0]=slug&pagination[pageSize]=5000'))
      .data.filter((t) => t.medical_service)
      .map((t) => [t.medical_service.slug, t.documentId]),
  );

  const cuenta = { servicios: 0, tarifas: 0, existentes: 0, errores: 0 };
  const porAsignar = [];
  const cargar = async (e) => {
    if (borradores.has(e.slug)) return console.warn('[aviso] en borrador, se omite:', e.nombre);
    try {
      let servicio = servicios.get(e.slug);
      let tarifa = tarifas.get(e.slug);
      if (tarifa) cuenta.existentes++;
      if (!servicio) {
        if (APLICAR) servicio = (await api('POST', '/medical-services', { data: { name: e.nombre, slug: e.slug, type: 'study' } })).data.documentId;
        cuenta.servicios++;
      }
      if (!tarifa) {
        if (APLICAR) tarifa = (await api('POST', '/service-rates', { data: { price: e.precio, medical_service: { connect: [servicio] } } })).data.documentId;
        cuenta.tarifas++;
      }
      if (!tarifa || !asignados.has(tarifa)) porAsignar.push(tarifa);
    } catch (err) {
      cuenta.errores++;
      console.error('[estudios]', e.nombre, err.message);
    }
  };
  // De 6 en 6: cada escritura tarda 1–3 s y uno por uno eran diez minutos.
  const cola = [...estudios];
  await Promise.all(Array.from({ length: 6 }, async () => { while (cola.length) await cargar(cola.shift()); }));

  if (APLICAR && porAsignar.length) await api('PUT', `/pharmacies/${FARMACIA}`, { data: { consultas: { connect: porAsignar } } });

  console.log(
    `${APLICAR ? 'Carga' : 'Simulación (usa --aplicar para escribir)'}: ${cuenta.servicios} servicios y ${cuenta.tarifas} tarifas nuevas, ` +
      `${cuenta.existentes} ya existían sin cambios, ${porAsignar.length} asignados a ${farmacia.nombre}, ${cuenta.errores} errores.`,
  );
  if (cuenta.errores) process.exit(1);
})().catch((err) => {
  console.error('[estudios]', err.message);
  process.exit(1);
});
