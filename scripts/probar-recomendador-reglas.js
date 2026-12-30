/**
 * Pruebas de las reglas, los kits y la búsqueda del recomendador, sin modelo ni base de datos.
 *
 *   npx tsc -p . && node scripts/probar-recomendador-reglas.js
 */
const path = require('path');
const assert = require('node:assert/strict');
const U = path.join(__dirname, '..', 'dist', 'src', 'api', 'recomendador', 'utils');
const { evaluar, datosQueFaltan, PERFIL_VACIO } = require(path.join(U, 'reglas.js'));
const { choqueEntre } = require(path.join(U, 'sustancias.js'));
const { unirTexto, nombrados } = require(path.join(U, 'chat.js'));
const { combinarKit, ordenarBusqueda } = require(path.join(U, 'catalogo.js'));

const med = (productName, sal, extra = {}) => ({
  slug: productName.toLowerCase().replace(/\W+/g, '-'), productName, sal, active: true, estadoFicha: 'pendiente', tipoProducto: 'medicamento',
  fraccion: 'VI', stock_central: 5, price: 50, edadMinimaMeses: null, composicion: [], ...extra,
});
const hombre = (extra = {}) => ({ ...PERFIL_VACIO, edadMeses: 360, sexo: 'hombre', ...extra });
const mujer = (extra = {}) => ({ ...PERFIL_VACIO, edadMeses: 360, sexo: 'mujer', embarazo: false, lactancia: false, ...extra });
const ev = (p, perfil, extra = {}) => evaluar(p, perfil, { soloRevisadas: false, ...extra });
const apto = (p, perfil, extra) => ev(p, perfil, extra).apto;

const aspirina = med('Aspirina', 'Ácido acetilsalicílico 500 mg');
const paracetamol = med('Paracetamol MK', 'Paracetamol 500 mg');
const antigripal = med('Antigripal', 'Paracetamol 500 mg, Fenilefrina 5 mg, Clorfenamina 4 mg');
const ibuprofeno = med('Ibuprofeno', 'Ibuprofeno 400 mg');
const loratadina = med('Loratadina', 'Loratadina 10 mg');
const termometro = med('Termómetro', null, { tipoProducto: 'dispositivoMedico', fraccion: null });

const PRUEBAS = {
  'sin edad no hay medicamento, sí termómetro': () => {
    assert.equal(apto(paracetamol, { ...PERFIL_VACIO, sexo: 'hombre' }), false);
    assert.equal(apto(termometro, PERFIL_VACIO), true);
  },
  'embarazo: se pregunta de 12 a 55 salvo hombres': () => {
    const falta = (p) => datosQueFaltan({ ...PERFIL_VACIO, ...p }).length;
    assert.equal(falta({ edadMeses: 30 * 12 }), 1);
    assert.equal(falta({ edadMeses: 30 * 12, sexo: 'hombre' }), 0);
    assert.equal(falta({ edadMeses: 30 * 12, embarazo: false }), 1);
    assert.equal(falta({ edadMeses: 30 * 12, embarazo: true }), 0);
    assert.equal(falta({ edadMeses: 11 * 12 }), 0);
    assert.equal(falta({ edadMeses: 55 * 12, sexo: 'mujer' }), 1);
    assert.equal(falta({ edadMeses: 56 * 12, sexo: 'mujer' }), 0);
    assert.equal(falta({}), 2);
    assert.equal(apto(paracetamol, mujer()), true);
  },
  'alergias por sustancia, familia y marca': () => {
    assert.equal(apto(aspirina, hombre({ alergias: ['aspirina'] })), false);
    assert.equal(apto(ibuprofeno, hombre({ alergias: ['aspirina'] })), false);
    assert.equal(apto(paracetamol, hombre({ alergias: ['aspirina'] })), true);
    assert.equal(apto(paracetamol, hombre({ alergias: ['penicilina'] })), true);
    assert.equal(apto(paracetamol, hombre({ alergias: [] })), true);
    assert.equal(apto(paracetamol, hombre({ alergias: ['ninguna'] })), true);
    assert.equal(apto(paracetamol, hombre({ alergias: ['xyzmarca'] })), false, 'lo no reconocido descarta');
    assert.equal(apto(paracetamol, hombre({ alergias: ['tempra'] }), { sustanciasPorTermino: { tempra: ['Paracetamol'] } }), false);
    assert.equal(apto(termometro, hombre({ alergias: ['aspirina'] })), true);
    assert.equal(apto(termometro, hombre({ alergias: ['látex'] })), false);
    const condon = { ...termometro, productName: 'Condón', sal: 'Látex natural' };
    assert.equal(apto(condon, hombre({ alergias: ['látex'] })), false);
    assert.equal(apto(condon, hombre({ alergias: ['aspirina'] })), true);
  },
  'enfermedades y medicamentos actuales': () => {
    const con = (enfermedades, medicamentosActuales = []) => hombre({ enfermedades, medicamentosActuales });
    for (const e of ['hipertensión', 'soy hipertenso', 'presión alta', 'hipertensión no controlada', 'no controlo mi presión alta']) {
      assert.equal(apto(antigripal, con([e])), false, e);
      assert.equal(apto(loratadina, con([e])), true, e);
    }
    assert.equal(apto(ibuprofeno, con(['gastritis'])), false);
    assert.equal(apto(ibuprofeno, con([], ['warfarina'])), false);
    assert.equal(apto(paracetamol, con([], ['warfarina'])), true);
    assert.equal(apto(ibuprofeno, con([], ['naproxeno'])), false);
    assert.equal(apto(antigripal, con([], ['losartán'])), false);
    assert.equal(apto(ibuprofeno, con([], ['Escitalopram 10 mg'])), false);
    assert.equal(apto(paracetamol, con(['cirrosis'])), false);
    assert.equal(apto(loratadina, con(['lupus'])), false, 'sin regla no se sugiere');
    assert.equal(apto(loratadina, con(['ninguna'], ['no'])), true);
    assert.equal(apto(termometro, con(['lupus'])), true);
    assert.equal(apto(med('Misterio', 'N/A'), con(['diabetes'])), false, 'sin sustancias no se puede comparar');
    assert.ok(ev(loratadina, con(['diabetes'])).avisos.some((a) => /azúcar/.test(a)));
  },
  'sin precio no se sugiere': () => {
    assert.equal(apto({ ...paracetamol, price: 0 }, hombre()), false);
    assert.equal(apto({ ...paracetamol, price: null }, hombre()), false);
  },
  'productos que no van juntos': () => {
    assert.ok(choqueEntre(paracetamol, antigripal));
    assert.ok(choqueEntre(aspirina, ibuprofeno));
    assert.equal(choqueEntre(paracetamol, ibuprofeno), null);
    assert.equal(choqueEntre(med('A', 'Loratadina 5 mg / 1 dosis'), med('B', 'Ambroxol 30 mg / 1 dosis')), null);
    assert.ok(choqueEntre(med('A', 'Maleato de clorfenamina 2 mg'), med('B', 'Clorfenamina maleato 4 mg')));
    const plastico = { ...termometro, sal: 'Plástico' };
    assert.equal(choqueEntre(plastico, plastico), null);
  },
  'kit: cubre lo más posible sin repetir sustancia': () => {
    const kit = combinarKit([[antigripal, loratadina], [paracetamol], [termometro]]);
    assert.deepEqual(kit.map((p) => p?.productName), ['Loratadina', 'Paracetamol MK', 'Termómetro']);
    const doble = combinarKit([[antigripal], [paracetamol, antigripal]]);
    assert.deepEqual(doble.map((p) => p?.slug), ['antigripal', 'antigripal'], 'uno puede cubrir dos necesidades');
    assert.deepEqual(combinarKit([[aspirina], [ibuprofeno], []]).filter(Boolean).length, 1);
    const muchos = Array.from({ length: 8 }, (_, i) => med(`P${i}`, `Sustancia${'abcdefgh'[i]}`));
    const t = Date.now();
    combinarKit(Array.from({ length: 5 }, () => muchos));
    assert.ok(Date.now() - t < 1000, `tardó ${Date.now() - t} ms`);
  },
  'búsqueda por palabras, sin acentos ni dosis': () => {
    const e = (nombre, texto, n = 1) => ({ documentId: nombre, nombre, sustancias: Array(n).fill('x'), texto: `${nombre} ${texto}`, pegado: `${nombre} ${texto}`.replace(/\s+/g, '') });
    const lista = [
      e('clarityne d', 'loratadina 5 mg, pseudoefedrina', 2), e('loratadina gi', 'loratadina 10 mg tabletas'), e('loratadina infantil', 'loratadina 5 mg jarabe'),
      e('aspirina', 'acido acetilsalicilico 500 mg'), e('vitamina c', 'acido ascorbico'),
    ];
    const primero = (q) => ordenarBusqueda(lista, q)[0]?.e.documentId;
    assert.equal(primero('loratadina 10 mg tabletas'), 'loratadina gi');
    assert.equal(primero('Loratadina jarabe'), 'loratadina infantil');
    assert.equal(primero('ácido acetilsalicílico'), 'aspirina');
    assert.equal(primero('acido acetilsalicilico 500mg'), 'aspirina');
    assert.equal(primero('loratadina bayer'), 'loratadina gi');
    assert.deepEqual(ordenarBusqueda(lista, '10 mg tabletas'), []);
    assert.deepEqual(ordenarBusqueda(lista, 'zzzz'), []);
  },
  'productos nombrados en el texto': () => {
    const lista = [med('Laritol g frasco', 'x'), med('Vick vaporub', 'x'), med('Histina 10mg', 'x')];
    assert.deepEqual(nombrados('Te sugiero **Laritol jarabe** y Vick VapoRub.', lista).map((p) => p.productName), ['Laritol g frasco', 'Vick vaporub']);
    assert.deepEqual(nombrados('Consulta a tu médico.', lista), []);
  },
  'texto repetido entre rondas': () => {
    const r = 'Para la tos seca tienes caramelos Ricola, que calman la garganta. Acude al médico si dura más de tres semanas.';
    assert.equal(unirTexto(r, r.replace('tienes', 'tengo estos')).match(/Ricola/g).length, 1);
    assert.equal(unirTexto('Te sugiero Histina.', 'Puede causar somnolencia, evita manejar.').includes('Histina'), true);
    assert.equal(unirTexto('', r), r);
    assert.equal(unirTexto(r, ''), r);
  },
};

let fallas = 0;
for (const [nombre, prueba] of Object.entries(PRUEBAS)) {
  try { prueba(); console.log(`✔ ${nombre}`); } catch (e) { fallas++; console.log(`✘ ${nombre}\n   ${e.message}`); }
}
console.log(fallas ? `\n✘ ${fallas} prueba(s) con problemas` : '\n✔ Todas pasaron');
process.exit(fallas ? 1 : 0);
