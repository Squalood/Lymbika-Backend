/**
 * Importa el catálogo maestro de cirugías (scripts/catalogo-cirugias/catalogo-maestro.json)
 * a la colección `catalogo-cirugia` por la API REST, con un API token del entorno destino.
 *
 *   STRAPI_URL=https://lymbika-backend.onrender.com STRAPI_TOKEN=... \
 *     node scripts/importar-catalogo-cirugias.js            # simulación: no escribe nada
 *   ... node scripts/importar-catalogo-cirugias.js --aplicar # escribe
 *
 * Reglas (por qué así):
 * - Va por REST y no cargando Strapi: así el destino es explícito (URL + token) y el script
 *   no puede conectarse por accidente a la BD que tenga el .env local.
 * - Idempotente por `clave` (uid). Si la clave ya existe, en borrador o publicada, el registro
 *   NO se toca: lo que el equipo haya editado o publicado en el admin manda. Repetir la
 *   importación solo crea lo que falte; nunca duplica.
 * - Se valida por combinación procedimiento-hospital. Solo el catálogo web (medical-service y
 *   sus hospitals en Strapi) confirma una sede. El selector del prototipo y el "SÍ" del Excel
 *   solo proponen: van a `sedesPorConfirmar` y a la nota de validación, ambos privados.
 * - Se publica si tiene al menos una sede confirmada (en cualquier hospital); si no, entra como
 *   borrador para que el equipo lo valide. Un registro publicado solo aparece en el subsitio de
 *   las sedes confirmadas.
 * - No escribe precios ni service-rates: las tarifas validadas por hospital siguen donde están.
 * - Hospitales, especialidades y medical-services se resuelven por slug en el destino; si
 *   alguno no existe se omite esa relación y se avisa, sin abortar el resto.
 */

const fs = require('node:fs');
const path = require('node:path');

const URL_BASE = (process.env.STRAPI_URL || '').replace(/\/$/, '');
const TOKEN = process.env.STRAPI_TOKEN || '';
const APLICAR = process.argv.includes('--aplicar');
const ARCHIVO = path.join(__dirname, 'catalogo-cirugias', 'catalogo-maestro.json');

if (!URL_BASE || !TOKEN) {
  console.error('Faltan STRAPI_URL y STRAPI_TOKEN (API token de tipo full access o con create/find de catalogo-cirugia, hospital, service y medical-service).');
  process.exit(2);
}

// ── HTTP ─────────────────────────────────────────────────────────────────
async function api(metodo, ruta, cuerpo) {
  const res = await fetch(URL_BASE + '/api' + ruta, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await res.text();
  const json = texto ? JSON.parse(texto) : null;
  if (!res.ok) throw new Error(`${metodo} ${ruta} → ${res.status} ${json?.error?.message || texto.slice(0, 200)}`);
  return json;
}

async function todos(ruta, campos) {
  const q = campos.map((c, i) => `fields[${i}]=${c}`).join('&');
  const sep = ruta.includes('?') ? '&' : '?';
  return (await api('GET', `${ruta}${sep}${q}&pagination[pageSize]=5000`)).data;
}

// ── Principal ────────────────────────────────────────────────────────────
(async () => {
  const { registros } = JSON.parse(fs.readFileSync(ARCHIVO, 'utf8'));

  const porSlug = (lista) => new Map(lista.map((x) => [x.slug, x.documentId]));
  const hospitales = porSlug(await todos('/hospitals', ['slug']));
  const especialidades = porSlug(await todos('/services', ['slug']));
  const servicios = porSlug(await todos('/medical-services', ['slug']));
  // status=draft devuelve la versión borrador de TODOS los documentos (publicados o no),
  // así una clave ya publicada también cuenta como existente.
  const existentes = new Set((await todos('/catalogo-cirugias?status=draft', ['clave'])).map((x) => x.clave));

  const avisos = [];
  const ids = (slugs, mapa, que, clave) =>
    slugs.flatMap((s) => (mapa.has(s) ? [mapa.get(s)] : (avisos.push(`${clave}: ${que} "${s}" no existe en el destino`), [])));

  const cuenta = { existentes: 0, publicados: 0, borradores: 0, errores: 0 };
  for (const r of registros) {
    if (existentes.has(r.clave)) { cuenta.existentes++; continue; }

    const sedes = ids(r.sedes, hospitales, 'hospital', r.clave);
    const data = {
      clave: r.clave,
      nombrePaciente: r.nombrePaciente,
      nombreMedico: r.nombreMedico,
      sinonimos: r.sinonimos.join(', '),
      grupo: r.grupo || null,
      tecnica: r.tecnica || null,
      destacado: r.destacado,
      orden: r.orden,
      fuente: r.fuente,
      notaValidacion: r.notaValidacion || null,
      sedes: { connect: sedes },
      sedesPorConfirmar: { connect: ids(r.sedesPorConfirmar, hospitales, 'hospital', r.clave) },
    };
    if (r.especialidad) {
      const [esp] = ids([r.especialidad], especialidades, 'especialidad', r.clave);
      if (esp) data.especialidad = { connect: [esp] };
    }
    if (r.medicalService) {
      const [ms] = ids([r.medicalService], servicios, 'medical-service', r.clave);
      if (ms) data.medical_service = { connect: [ms] };
    }

    const publicar = sedes.length > 0;
    publicar ? cuenta.publicados++ : cuenta.borradores++;
    if (!APLICAR) continue;
    try {
      await api('POST', '/catalogo-cirugias' + (publicar ? '' : '?status=draft'), { data });
    } catch (err) {
      cuenta.errores++;
      if (publicar) cuenta.publicados--; else cuenta.borradores--;
      console.error('[importar]', r.clave, err.message);
    }
  }

  avisos.forEach((a) => console.warn('[aviso]', a));
  console.log(
    `${APLICAR ? 'Importación' : 'Simulación (usa --aplicar para escribir)'}: ` +
      `${cuenta.publicados} publicados, ${cuenta.borradores} en borrador, ${cuenta.existentes} ya existían sin cambios, ${cuenta.errores} errores.`,
  );
  if (cuenta.errores) process.exit(1);
})().catch((err) => {
  console.error('[importar]', err.message);
  process.exit(1);
});
