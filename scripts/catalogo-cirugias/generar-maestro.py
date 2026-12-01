"""Genera catalogo-maestro.json cruzando:
  - Strapi producción (medical-service type=procedure + hospitals)  -> sede CONFIRMADA
  - selector de cada sede del paquete unidades-lymbika (config.js / ume.js) -> sede pendiente
  - Lymbika_Cirugías_Master_v2.xlsx (columnas SÍ/NO por hospital)    -> sede pendiente
Se valida por combinación procedimiento-hospital: solo el catálogo web confirma una sede.
Entradas: ms.json = GET /api/medical-services (fields name, slug, type + populate hospitals);
dump.txt = volcado de texto del Excel (una fila por línea, celdas separadas por |).
Uso: python3 -I scripts/catalogo-cirugias/generar-maestro.py <ms.json> <dump.txt> <salida.json> <reporte.md>
"""
import json, sys, re, unicodedata

ms_path, dump_path, out_path, rep_path = sys.argv[1:5]

H = {'SM': 'star-medica', 'UME': 'ume', 'EMA': 'hospital-ema', 'CE': 'cirugia-especializada',
     'SOL': 'hospital-del-sol', 'ANG': 'hospital-angeles'}
NOMBRE_H = {'Star Médica': 'star-medica', 'UME': 'ume', 'Hospital EMA': 'hospital-ema',
            'Cirugía Especializada': 'cirugia-especializada', 'Hospital Sol': 'hospital-del-sol',
            'Hospital Ángeles': 'hospital-angeles', 'Poliplaza Médica': 'poliplaza-medica'}

# ── Strapi ───────────────────────────────────────────────────────────────
ms = {m['slug']: m for m in json.load(open(ms_path))['data'] if m['type'] == 'procedure'}

# ── Excel: hoja "Cirugias y Procedimientos" ──────────────────────────────
xl = {}
sec = None
for line in open(dump_path, encoding='utf-8'):
    if line.startswith('#### SHEET'):
        sec = line.strip()
        continue
    if sec != '#### SHEET Cirugias y Procedimientos 57 18':
        continue
    parts = line.rstrip('\n').split(' ', 1)
    if len(parts) < 2 or not parts[0].isdigit() or int(parts[0]) < 3:
        continue
    c = parts[1].split('|')
    sedes = [H[k] for k, v in zip(['SM', 'UME', 'EMA', 'CE', 'SOL'], c[11:16]) if v.strip().upper() in ('SI', 'SÍ')]
    xl[c[2]] = {'nombre': c[1], 'especialidad': c[4], 'sedes': sedes}

# ── Selector de cada sede en el paquete (config.js / ume.js) ─────────────
PROTO = {
    'star-medica': ['Microdiscectomía', 'Descompresión lumbar', 'Miomectomía', 'Histerectomía', 'Cesárea',
                    'Quistectomía ovárica laparoscópica', 'Ligadura de trompas', 'Legrado uterino',
                    'Conización cervical', 'Reparación de hernia', 'Colecistectomía',
                    'Apendicectomía laparoscópica', 'Reparación de hernia pediátrica', 'Orquidopexia',
                    'Ureteroscopia', 'Vasectomía'],
    'ume': ['Microdiscectomía', 'Descompresión lumbar', 'Reparación de hernia', 'Colecistectomía',
            'Apendicectomía laparoscópica'],
}

E = []


def e(clave, paciente, medico, esp, ms_slug=None, xls=(), proto=(), grupo=None, tecnica=None, sin='', dest=False, nota=''):
    E.append(dict(clave=clave, nombrePaciente=paciente, nombreMedico=medico, especialidad=esp, medicalService=ms_slug,
                  xls=list(xls), proto=list(proto), grupo=grupo, tecnica=tecnica,
                  sinonimos=[s.strip() for s in sin.split(',') if s.strip()], destacado=dest, nota=nota))


G, GO, PED, NEU, ORT, URO, CAR, ANG, ORL, PLA, BAR, ONC, NEF, PRO = (
    'cirugia-general', 'gineco-obstetricia', 'cirugia-pediatrica', 'neurocirugia', 'ortopedia', 'urologia',
    'cardiologia', 'angiologia-vascular', 'otorrinolaringologia-1', 'cirugia-plastica', 'cirugia-bariatrica',
    'cirugia-oncologica', 'nefrologia', 'proctologia')

# ── Cirugía general ──
e('colecistectomia-laparoscopica', 'Cirugía de vesícula', 'Colecistectomía laparoscópica', G,
  'colecistectomia-laparoscopica-vesicula', ['cirugia-de-vesicula'], ['Colecistectomía'],
  sin='vesícula, vesícula biliar, piedras en la vesícula, cálculos biliares, colelitiasis, colecistitis, colecistectomía, quitar la vesícula, hiel', dest=True)
e('apendicectomia-laparoscopica', 'Cirugía de apéndice', 'Apendicectomía laparoscópica', G,
  'apendicectomia-laparoscopica', ['apendicectomia'], ['Apendicectomía laparoscópica'],
  sin='apéndice, apendicitis, apendicectomía, apendicetomía')
e('hernia-abdominal', 'Cirugía de hernia abdominal', 'Hernioplastia de pared abdominal', G,
  'reparacion-de-hernia-abdominal', ['reparacion-de-hernia-abdominal'], ['Reparación de hernia'],
  sin='hernia, hernia abdominal, hernia ventral, hernia incisional, eventración, hernia de pared, plastía abdominal, hernioplastia, reparación de hernia, bulto en el abdomen', dest=True,
  nota='En Strapi también existe "Plastía abdominal (hernia)" (plastia-abdominal-hernia, sin hospitales): probable duplicado.')
e('hernia-inguinal-unilateral', 'Cirugía de hernia inguinal', 'Plastía inguinal unilateral laparoscópica', G,
  'plastia-inguinal-unilateral-laparoscopica', grupo='hernia-inguinal', tecnica='Laparoscópica, de un lado',
  sin='hernia, hernia inguinal, hernia en la ingle, bulto en la ingle, plastía inguinal, hernioplastia inguinal, herniorrafia', dest=True)
e('hernia-inguinal-bilateral', 'Cirugía de hernia inguinal', 'Plastía inguinal bilateral laparoscópica', G,
  'plastia-inguinal-bilateral-laparoscopica', grupo='hernia-inguinal', tecnica='Laparoscópica, de ambos lados',
  sin='hernia, hernia inguinal, hernia en la ingle, hernia bilateral, plastía inguinal')
e('hernia-umbilical', 'Cirugía de hernia umbilical', 'Plastía umbilical', G, 'plastia-umbilical',
  sin='hernia, hernia umbilical, hernia en el ombligo, ombligo salido, hernioplastia umbilical')
e('tiroidectomia', 'Cirugía de tiroides', 'Tiroidectomía', G, 'tiroidectomia',
  sin='tiroides, bocio, nódulo tiroideo, nódulo en la tiroides, quitar la tiroides')
e('reseccion-de-lipoma', 'Retiro de lipoma (bolita de grasa)', 'Resección de lipoma con anestesia local', G,
  'reseccion-de-lipoma-anestesia-local', ['reseccion-de-lipoma-quiste'],
  sin='lipoma, bolita de grasa, bulto de grasa, quiste sebáceo, quiste en la piel, bolita debajo de la piel')
e('funduplicatura-de-nissen', 'Cirugía para el reflujo', 'Funduplicatura de Nissen laparoscópica', G,
  'funduplicatura-de-nissen', ['fundoplicatura-de-nissen'],
  sin='reflujo, reflujo gastroesofágico, ERGE, hernia hiatal, hernia de hiato, agruras, fundoplicatura, funduplicatura, Nissen')
e('biopsia-anestesia-general', 'Toma de biopsia', 'Biopsia con anestesia general', G, 'biopsia-anestesia-general',
  grupo='biopsia', tecnica='Con anestesia general', sin='biopsia, muestra de tejido, estudio de patología')
e('biopsia-local-sedacion', 'Toma de biopsia', 'Biopsia con anestesia local y sedación', G, 'biopsia-local-y-sedacion',
  grupo='biopsia', tecnica='Con anestesia local y sedación', sin='biopsia, muestra de tejido, estudio de patología')
e('hemorroidectomia', 'Cirugía de hemorroides', 'Hemorroidectomía', PRO, 'hemorroidectomia', ['hemorroidectomia'],
  sin='hemorroides, almorranas, hemorroidectomía, sangrado al evacuar')
# ── Bariátrica ──
e('manga-gastrica', 'Manga gástrica', 'Gastrectomía en manga laparoscópica', BAR, None, ['manga-gastrica'],
  sin='manga, bajar de peso, obesidad, cirugía bariátrica, cirugía para adelgazar, sleeve')
e('bypass-gastrico', 'Bypass gástrico', 'Bypass gástrico en Y de Roux', BAR, None, ['bypass-gastrico'],
  sin='bypass, bajar de peso, obesidad, cirugía bariátrica, cirugía para adelgazar')
e('minibypass-gastrico', 'Mini bypass gástrico', 'Bypass gástrico de una anastomosis', BAR, 'minibypass-gastrico',
  sin='minibypass, mini bypass, bajar de peso, obesidad, cirugía bariátrica',
  nota='En Strapi está bajo Cirugía General; el Excel lo agrupa en Cirugía Bariátrica.')
e('balon-intragastrico', 'Balón gástrico', 'Balón intragástrico endoscópico', BAR, None, ['balon-intragastrico'],
  sin='balón, balón gástrico, bajar de peso, obesidad')
# ── Oncológica ──
e('tiroidectomia-oncologica', 'Cirugía de cáncer de tiroides', 'Tiroidectomía oncológica', ONC, None, ['tiroidectomia-oncologica'],
  sin='cáncer de tiroides, tiroides, tiroidectomía, nódulo maligno')
e('cancer-de-colon', 'Cirugía de cáncer de colon', 'Resección colorrectal oncológica', ONC, None, ['cirugia-de-cancer-de-colon-colorrectal'],
  sin='cáncer de colon, cáncer colorrectal, colectomía, hemicolectomía, tumor en el intestino')
e('cancer-de-mama', 'Cirugía de cáncer de mama', 'Mastectomía o tumorectomía', ONC, None, ['cirugia-de-cancer-de-mama-mastectomia-tumorectomia'],
  sin='cáncer de mama, mastectomía, tumorectomía, cuadrantectomía, bolita en el seno, tumor de mama')
e('cateter-puerto-quimioterapia', 'Catéter para quimioterapia', 'Colocación de reservorio venoso (port)', ONC, None, ['biopsia-colocacion-de-cateter-para-quimioterapia-port'],
  sin='port, puerto, catéter puerto, reservorio, quimioterapia')
e('prostatectomia-radical', 'Cirugía de cáncer de próstata', 'Prostatectomía radical', ONC, None, ['prostatectomia-radical'],
  sin='cáncer de próstata, próstata, prostatectomía')
# ── Pediátrica ──
e('hernia-inguinal-pediatrica', 'Cirugía de hernia en niños', 'Herniorrafia inguinal pediátrica', PED, None, (), ['Reparación de hernia pediátrica'],
  sin='hernia, hernia en niños, hernia en bebé, hernia infantil, hernia inguinal infantil, bulto en la ingle del niño')
e('orquidopexia', 'Cirugía de testículo no descendido', 'Orquidopexia', PED, None, (), ['Orquidopexia'],
  sin='testículo no descendido, criptorquidia, testículo en la ingle, orquidopexia')
e('circuncision-pediatrica', 'Circuncisión en niños', 'Circuncisión pediátrica', PED, 'circuncision-pediatrica',
  sin='circuncisión, fimosis, prepucio, circuncisión infantil')
# ── Neurocirugía / columna ──
e('hernia-discal-lumbar', 'Cirugía de hernia de disco lumbar', 'Microdiscectomía lumbar', NEU, 'cirugia-de-hernias-lumbares',
  ['cirugia-de-hernias-lumbares'], ['Microdiscectomía'], grupo='hernia-discal-lumbar', tecnica='Microdiscectomía',
  sin='hernia, hernia de disco, hernia discal, hernia lumbar, ciática, columna, columna lumbar, disco, discectomía, microdiscectomía, dolor de espalda baja', dest=True)
e('discectomia-endoscopica', 'Cirugía de hernia de disco lumbar', 'Discectomía endoscópica de columna', NEU, None,
  ['cirugia-endoscopica-de-columna'], grupo='hernia-discal-lumbar', tecnica='Endoscópica',
  sin='hernia, hernia de disco, columna, endoscopia de columna, cirugía endoscópica de columna',
  nota='El Excel la ubica en Traumatología y Ortopedia.')
e('descompresion-lumbar', 'Cirugía para estenosis lumbar', 'Descompresión lumbar', NEU, None, ['cirugia-de-columna-lumbar'], ['Descompresión lumbar'],
  sin='estenosis lumbar, canal estrecho, columna lumbar, cirugía de columna, laminectomía, espalda baja, compresión de nervios')
e('hernia-discal-cervical', 'Cirugía de hernia de disco en el cuello', 'Discectomía cervical', NEU, 'cirugia-de-hernias-cervicales',
  ['cirugia-de-hernias-cervicales'], sin='hernia, hernia cervical, hernia de disco, cuello, columna cervical, hormigueo en brazos, cervicalgia')
e('remodelacion-selar', 'Cirugía de silla turca vacía', 'Remodelación selar transesfenoidal', NEU, 'aracnocele-sellar',
  ['cirugia-de-remodelacion-selar'], sin='silla turca vacía, aracnocele, hipófisis, remodelación selar')
e('tumor-cerebral', 'Cirugía de tumor cerebral', 'Craneotomía para resección de tumor', NEU, None, ['cirugia-de-tumor-cerebral'],
  sin='tumor cerebral, tumor en la cabeza, craneotomía')
e('infiltracion-de-columna', 'Infiltración de columna', 'Bloqueo e infiltración de columna', NEU, 'infiltracion-de-columna',
  sin='infiltración, bloqueo, ciática, hernia, dolor de espalda, columna')
e('bloqueo-trigemino', 'Infiltración para dolor en la cara', 'Bloqueo del nervio trigémino', NEU, 'infiltracion-nervio-trigemino',
  sin='trigémino, neuralgia, dolor facial, dolor en la cara')
# ── Ginecología y obstetricia ──
e('miomectomia-laparoscopica', 'Cirugía de miomas', 'Miomectomía laparoscópica', GO, 'miomectomia-laparoscopica',
  ['miomectomia-laparoscopica'], ['Miomectomía'], grupo='miomectomia', tecnica='Laparoscópica',
  sin='miomas, mioma, fibromas, mioma uterino, miomectomía')
e('miomectomia-abdominal', 'Cirugía de miomas', 'Miomectomía abdominal', GO, 'miomectomia-abdominal',
  grupo='miomectomia', tecnica='Abierta (abdominal)', sin='miomas, mioma, fibromas, miomectomía')
e('histerectomia-abdominal', 'Cirugía para retirar la matriz', 'Histerectomía abdominal', GO, 'histerectomia-abdominal',
  (), ['Histerectomía'], grupo='histerectomia', tecnica='Abierta (abdominal)',
  sin='matriz, útero, quitar la matriz, quitar el útero, histerectomía', dest=True)
e('histerectomia-laparoscopica', 'Cirugía para retirar la matriz', 'Histerectomía laparoscópica', GO, 'histerectomia-laparoscopica',
  ['histerectomia-total'], grupo='histerectomia', tecnica='Laparoscópica',
  sin='matriz, útero, quitar la matriz, histerectomía, histerectomía total',
  nota='En Strapi también existe "Histerectomia Total" (histerectomia-total, sin landing ni hospitales): el Excel la tarifa como laparoscópica. Probable duplicado.')
e('histerectomia-vaginal', 'Cirugía para retirar la matriz', 'Histerectomía vaginal', GO, 'histerectomia-vaginal',
  grupo='histerectomia', tecnica='Vaginal', sin='matriz, útero, histerectomía')
e('quiste-de-ovario', 'Cirugía de quiste de ovario', 'Resección de quiste de ovario', GO, 'reseccion-de-quiste-de-ovario',
  grupo='quiste-de-ovario', sin='quiste de ovario, quiste en el ovario, ovario, quistectomía')
e('quiste-de-ovario-laparoscopico', 'Cirugía de quiste de ovario', 'Quistectomía ovárica laparoscópica', GO,
  'reseccion-de-quiste-de-ovario-laparoscopico', ['quistectomia-ovarica-laparoscopica'], ['Quistectomía ovárica laparoscópica'],
  grupo='quiste-de-ovario', tecnica='Laparoscópica', sin='quiste de ovario, ovario, quistectomía, laparoscopia',
  nota='En Strapi también existe "Quistectomía ovárica (laparoscópica)" (quistectomia-ovarica-laparoscopica, sin landing): probable duplicado.')
e('ligadura-de-trompas', 'Ligadura de trompas', 'Oclusión tubárica bilateral (OTB) laparoscópica', GO, None,
  ['ligadura-de-trompas-esterilizacion'], ['Ligadura de trompas'],
  sin='OTB, salpingoclasia, ligar trompas, esterilización, no tener más hijos, operación para no tener hijos')
e('legrado-uterino', 'Legrado uterino', 'Legrado (dilatación y curetaje)', GO, 'legrado-d-and-c',
  ['legrado-dilatacion-y-curetaje-dc'], ['Legrado uterino'], sin='legrado, raspado, D&C, curetaje, aborto incompleto')
e('conizacion-cervical', 'Conización del cuello del útero', 'Conización cervical', GO, None, (), ['Conización cervical'],
  sin='cono, conización, cuello del útero, cérvix, papanicolaou alterado, displasia, NIC, VPH')
e('histeroscopia', 'Revisión del útero con cámara', 'Histeroscopía diagnóstica u operatoria', GO,
  'histeroscopia-diagnostica-operativa', ['histeroscopia-diagnostica-operativa'],
  sin='histeroscopía, histeroscopia, pólipo uterino, polipectomía, cámara en el útero')
e('bartolino', 'Cirugía de quiste de Bartolino', 'Marsupialización de glándula de Bartolino', GO,
  'marsupializacion-glandula-de-bartolini', sin='Bartolino, Bartolini, quiste vaginal, absceso de Bartolino')
e('embarazo-ectopico', 'Cirugía de embarazo fuera del útero', 'Manejo laparoscópico de embarazo ectópico', GO,
  'embarazo-ectopico-laparoscopico', sin='embarazo ectópico, ectópico, embarazo en la trompa, salpingectomía')
e('cesarea', 'Cesárea', 'Operación cesárea', GO, 'cesarea-1', ['parto-por-cesarea'], ['Cesárea'],
  sin='cesárea, cesarea, nacimiento, parto por cesárea, bebé', dest=True)
e('parto-natural', 'Parto natural', 'Atención de parto vaginal', GO, 'parto', ['parto-normal'],
  sin='parto, parto normal, nacimiento, bebé')
e('parto-sin-dolor', 'Parto sin dolor', 'Parto vaginal con analgesia epidural', GO, 'parto-sin-dolor', ['parto-sin-dolor'],
  sin='parto, epidural, bloqueo, nacimiento, bebé')
# ── Urología ──
e('rtu-prostata', 'Cirugía de próstata', 'Resección transuretral de próstata (RTU)', URO, 'rtu-prostata',
  ['cirugia-de-prostata-rtu-laser'], sin='próstata, próstata crecida, hiperplasia prostática, HPB, RTU, RTUP, orinar con dificultad')
e('ureteroscopia-rigida', 'Cirugía de piedras en el riñón o uréter', 'Ureteroscopía rígida', URO, 'ureteroscopia',
  (), ['Ureteroscopia'], grupo='calculos-urinarios', tecnica='Ureteroscopía rígida',
  sin='piedras, piedras en el riñón, cálculos, cálculos renales, litiasis, uréter, ureteroscopía, cólico renal')
e('ureteroscopia-flexible', 'Cirugía de piedras en el riñón o uréter', 'Ureteroscopía flexible', URO, 'ureteroscopia-flexible',
  grupo='calculos-urinarios', tecnica='Ureteroscopía flexible',
  sin='piedras, piedras en el riñón, cálculos, cálculos renales, litiasis, uréter, ureteroscopía, láser')
e('litotricia', 'Cirugía de piedras en el riñón o uréter', 'Litotricia', URO, None, ['litotricia-para-calculos-renales'],
  grupo='calculos-urinarios', tecnica='Litotricia (ondas de choque)',
  sin='piedras, cálculos renales, litotricia, LEOCH, ondas de choque')
e('vasectomia', 'Vasectomía', 'Vasectomía', URO, 'vasectomia', ['vasectomia'], ['Vasectomía'],
  sin='vasectomía, esterilización masculina, operación para no tener hijos')
e('varicocele', 'Cirugía de varicocele', 'Varicocelectomía', URO, None, ['cirugia-de-varicocele'],
  sin='varicocele, várices en el testículo, dolor testicular, fertilidad')
e('circuncision-laser', 'Circuncisión', 'Circuncisión láser', URO, 'circuncision-laser', grupo='circuncision', tecnica='Láser',
  sin='circuncisión, fimosis, prepucio, frenillo',
  nota='En Strapi está bajo Cirugía Pediátrica; aquí se agrupa con la circuncisión de adultos (Urología).')
e('circuncision-convencional', 'Circuncisión', 'Circuncisión convencional con sedación', URO, 'circuncision-convencional-con-sedacion',
  ['circuncision'], grupo='circuncision', tecnica='Convencional con sedación', sin='circuncisión, fimosis, prepucio, frenillo')
e('cateter-jj-colocacion', 'Colocación de catéter doble J', 'Colocación de catéter JJ', URO, 'colocacion-de-cateter-jj',
  sin='catéter JJ, doble J, stent ureteral, catéter en el uréter',
  nota='En Strapi hay dos registros: colocacion-de-cateter-jj (sin especialidad) y colocacion-cateter-jj (Urología, sin landing). Probable duplicado.')
e('cateter-jj-retiro', 'Retiro de catéter doble J', 'Retiro de catéter JJ', URO, 'retiro-de-cateter-jj',
  sin='catéter JJ, doble J, retiro de stent ureteral')
e('nefrectomia-laparoscopica', 'Cirugía para retirar un riñón', 'Nefrectomía laparoscópica', URO, 'nefrectomia-laparoscopica',
  sin='riñón, nefrectomía, quitar el riñón, tumor de riñón')
# ── Cardiología ──
e('cateterismo-diagnostico', 'Cateterismo cardiaco', 'Cateterismo cardiaco diagnóstico', CAR, 'cateterismo-diagnostico',
  sin='cateterismo, corazón, coronarias, angiografía coronaria')
e('cateterismo-con-stent', 'Colocación de stent en el corazón', 'Angioplastia coronaria con stent', CAR, 'cateterismo-con-stent-1',
  sin='stent, cateterismo, angioplastia, arteria tapada, infarto, corazón')
e('marcapasos', 'Marcapasos', 'Implante de marcapasos', CAR, 'marcapasos',
  sin='marcapasos, corazón lento, bradicardia, arritmia')
# ── Angiología ──
e('safenectomia-unilateral', 'Cirugía de várices', 'Safenectomía convencional, una pierna', ANG, 'safenectomia-safenolisis-unilateral',
  ['safenectomia'], grupo='varices', tecnica='Convencional, una pierna',
  sin='várices, varices, venas varicosas, safena, safenectomía, safenólisis, insuficiencia venosa')
e('safenectomia-bilateral', 'Cirugía de várices', 'Safenectomía convencional, ambas piernas', ANG, 'safenectomia-o-safenolisis-bilateral',
  grupo='varices', tecnica='Convencional, ambas piernas', sin='várices, varices, venas varicosas, safena, safenectomía')
e('safenectomia-laser-unilateral', 'Cirugía de várices', 'Safenólisis láser, una pierna', ANG, 'safenectomia-o-safenolisis-unilateral-laser',
  ['tratamiento-de-varices-con-laser-endovenoso'], grupo='varices', tecnica='Láser, una pierna',
  sin='várices, varices, láser endovenoso, safena, safenólisis')
e('safenectomia-laser-bilateral', 'Cirugía de várices', 'Safenólisis láser, ambas piernas', ANG, 'safenectomia-o-safenolisis-bilateral-laser',
  grupo='varices', tecnica='Láser, ambas piernas', sin='várices, varices, láser endovenoso, safena, safenólisis')
e('escleroterapia', 'Tratamiento de arañitas en las piernas', 'Escleroterapia', ANG, None, ['escleroterapia-de-aranas-vasculares'],
  sin='arañitas, arañas vasculares, venitas, escleroterapia, várices pequeñas')
# ── Otorrinolaringología ──
e('amigdalectomia', 'Cirugía de amígdalas', 'Amigdalectomía', ORL, 'amigdalectomia', ['amigdalectomia'],
  sin='amígdalas, anginas, amigdalitis, quitar las anginas, amigdalectomía')
e('adenoamigdalectomia-tubos', 'Cirugía de amígdalas y adenoides con tubos en los oídos', 'Adenoamigdalectomía con tubos de ventilación', ORL,
  'adenoamigdalectomia-con-tubos-de-ventilacion', sin='amígdalas, anginas, adenoides, tubos, tubos de ventilación, oídos, otitis')
e('adenoidectomia', 'Cirugía de adenoides', 'Adenoidectomía', ORL, 'adenoidectomia',
  sin='adenoides, carnosidad, vegetaciones, ronquido en niños')
e('septoplastia', 'Cirugía de tabique nasal', 'Septoplastia / rinoplastia funcional', ORL, None, ['septoplastia-rinoplastia-funcional'],
  sin='tabique, tabique desviado, desviación de tabique, nariz tapada, respirar mejor, septoplastia')
e('cirugia-senos-paranasales', 'Cirugía de sinusitis', 'Cirugía endoscópica de senos paranasales', ORL, None, ['cirugia-endoscopica-de-senos-paranasales'],
  sin='sinusitis, senos paranasales, pólipos nasales, endoscopia nasal')
e('timpanoplastia', 'Cirugía de tímpano perforado', 'Timpanoplastia', ORL, None, ['timpanoplastia'],
  sin='tímpano, oído, perforación de tímpano, timpanoplastia')
# ── Ortopedia ──
e('artroscopia-de-rodilla', 'Artroscopia de rodilla', 'Artroscopia de rodilla', ORT, 'artroscopia-de-rodilla', ['artroscopia-de-rodilla'],
  sin='rodilla, menisco, ligamento, lesión de rodilla, artroscopía')
e('protesis-de-rodilla', 'Prótesis de rodilla', 'Reemplazo total de rodilla', ORT, 'reemplazo-total-de-rodilla', ['protesis-de-rodilla-cadera'],
  sin='prótesis, rodilla, reemplazo de rodilla, artroplastia, desgaste de rodilla, artrosis')
e('protesis-de-cadera', 'Prótesis de cadera', 'Reemplazo total de cadera', ORT, 'protesis-de-cadera',
  sin='prótesis, cadera, reemplazo de cadera, artroplastia, desgaste de cadera, artrosis')
e('manguito-rotador', 'Cirugía de hombro (manguito rotador)', 'Reparación artroscópica del manguito rotador', ORT, None, ['reparacion-de-manguito-rotador'],
  sin='hombro, manguito rotador, tendón del hombro, artroscopía de hombro')
e('tunel-carpiano', 'Cirugía de túnel del carpo', 'Liberación del túnel carpiano', ORT, None, ['liberacion-de-tunel-carpiano'],
  sin='túnel del carpo, túnel carpiano, manos dormidas, muñeca, hormigueo en la mano')
e('rafi-cerrada', 'Cirugía de fractura sin abrir', 'Reducción cerrada y fijación (RAFI cerrada)', ORT, 'rafi-cerrada',
  sin='fractura, hueso roto, clavos, fijación, RAFI')
e('tenodesis', 'Cirugía de tendón', 'Tenodesis', ORT, 'tenodesis', sin='tendón, tenodesis, bíceps, lesión de tendón',
  nota='En Strapi no tiene especialidad asignada.')
# ── Cirugía plástica ──
e('aumento-mamario', 'Aumento de busto', 'Mamoplastia de aumento', PLA, 'aumento-mamario', ['aumento-mamario'],
  sin='implantes, busto, senos, pechos, aumento de senos, mamoplastia, prótesis mamarias',
  nota='En Strapi también existe "Mamoplastia en aumento" (mamoplastia-en-aumento, sin hospitales): probable duplicado.')
e('mastopexia', 'Levantamiento de busto', 'Mastopexia', PLA, 'mastopexia', sin='levantar busto, senos caídos, mastopexia')
e('lipoabdominoplastia', 'Lipo y abdominoplastia', 'Lipoabdominoplastia', PLA, 'lipoabdominoplastia',
  sin='abdomen, panza, abdominoplastia, tummy tuck, quitar piel del abdomen, lipo')
e('lipopapada', 'Lipo de papada', 'Liposucción de papada', PLA, 'lipopapada', sin='papada, lipo de papada, cuello')
e('liposuccion', 'Liposucción', 'Liposucción', PLA, 'liposuccion', sin='lipo, liposucción, grasa localizada')
e('lipo-360', 'Lipo 360', 'Lipoescultura 360°', PLA, 'lipo-360', ['lipo-360'], sin='lipo, lipo 360, lipoescultura, cintura')
e('lipo-360-transferencia', 'Lipo 360 con grasa a glúteos', 'Lipoescultura 360° con transferencia de grasa', PLA,
  'lipo-360-trasnferencia', ['lipo-360-c-transferencia'], sin='lipo, lipo 360, BBL, glúteos, transferencia de grasa')
e('lipo-mamoplastia', 'Lipo y aumento de busto', 'Liposucción + mamoplastia de aumento', PLA, 'liposuccion-mamoplastia',
  sin='lipo, busto, implantes, combinada')
e('lipo-abdomino-mamoplastia', 'Lipo, abdomen y busto', 'Liposucción + abdominoplastia + mamoplastia', PLA, 'liposuccion-abdomino-mamoplastia',
  sin='lipo, abdomen, busto, combinada')
e('abdominoplastia-implantes', 'Abdomen e implantes de busto', 'Abdominoplastia + implantes mamarios', PLA, 'abdominoplastia-implantes-mamarios',
  sin='abdominoplastia, implantes, busto, abdomen, combinada')
e('mommy-makeover', 'Mommy makeover', 'Abdominoplastia, liposucción y cirugía de mama combinadas', PLA, 'mommy-makeover', ['mommy-makeover'],
  sin='mommy makeover, después del embarazo, abdomen y busto')
e('blefaroplastia', 'Cirugía de párpados', 'Blefaroplastia superior e inferior', PLA, 'blefaroplastia-superior-e-inferior', ['blefaroplastia'],
  sin='párpados, bolsas en los ojos, ojos caídos, blefaroplastia')
e('ritidectomia', 'Lifting facial', 'Ritidectomía', PLA, 'ritidectomia', sin='lifting, estiramiento facial, arrugas, ritidectomía')
e('gluteo-implante', 'Aumento de glúteos con implante', 'Gluteoplastia de aumento con implante', PLA, 'gluteo-en-aumento-implante',
  sin='glúteos, pompas, implantes de glúteo')
e('rinoplastia', 'Cirugía de nariz', 'Rinoplastia estética', PLA, None, ['rinoplastia-estetica'], sin='nariz, rinoplastia, operación de nariz')
# ── Nefrología (procedimientos) ──
e('biopsia-renal', 'Biopsia de riñón', 'Biopsia renal percutánea', NEF, 'biopsia-renal', sin='biopsia renal, riñón, daño renal')
e('cateter-hemodialisis', 'Catéter para hemodiálisis', 'Colocación de catéter para hemodiálisis', NEF, 'colocacion-de-cateter',
  sin='catéter, hemodiálisis, diálisis, acceso vascular')
e('trasplante-renal', 'Trasplante de riñón', 'Trasplante renal', NEF, 'trasplante-renal', sin='trasplante, riñón, donador')
# ── Endoscopia (sin especialidad en Strapi) ──
e('endoscopia-alta', 'Endoscopia', 'Endoscopia digestiva alta', None, None, ['endoscopia-digestiva-alta'],
  sin='endoscopia, gastritis, úlcera, estómago, cámara por la boca',
  nota='Strapi no tiene especialidad de Gastroenterología/Endoscopia.')
e('colonoscopia', 'Colonoscopia', 'Colonoscopia', None, None, ['colonoscopia'],
  sin='colonoscopia, colon, pólipos, sangrado rectal',
  nota='Strapi no tiene especialidad de Gastroenterología/Endoscopia.')

NOMBRE_INV = {v: k for k, v in NOMBRE_H.items()}
ETIQUETA = {'selector_sede': 'selector del prototipo', 'master_v2': 'Excel maestro v2'}
# ── Cruce ────────────────────────────────────────────────────────────────
claves = [x['clave'] for x in E]
assert len(claves) == len(set(claves)), 'claves duplicadas'
usados_ms, usados_xl, usados_proto = set(), set(), {k: set() for k in PROTO}
salida = []
for x in E:
    # Regla: una sede está CONFIRMADA solo si el catálogo web (Strapi) ya liga ese
    # procedimiento con ese hospital. El selector del prototipo y el "SÍ" del Excel
    # solo proponen: quedan como asignación pendiente, con su fuente, por hospital.
    conf, fuentes = [], []
    pend = {}  # hospital -> [fuentes]
    if x['medicalService']:
        m = ms.get(x['medicalService'])
        assert m, 'slug de Strapi inexistente: ' + x['medicalService']
        usados_ms.add(x['medicalService'])
        fuentes.append('catalogo_web')
        conf += [NOMBRE_H[h['hospitalName']] for h in m.get('hospitals') or []]
    for sede, lista in PROTO.items():
        for p in x['proto']:
            if p in lista:
                usados_proto[sede].add(p)
                pend.setdefault(sede, []).append('selector_sede')
                if 'selector_sede' not in fuentes:
                    fuentes.append('selector_sede')
    for s_ in x['xls']:
        assert s_ in xl, 'slug de Excel inexistente: ' + s_
        usados_xl.add(s_)
        if 'master_v2' not in fuentes:
            fuentes.append('master_v2')
        for h in xl[s_]['sedes']:
            pend.setdefault(h, []).append('master_v2')
    conf = sorted(set(conf))
    pend = {h: sorted(set(f)) for h, f in pend.items() if h not in conf}
    nota = [x['nota']] if x['nota'] else []
    for h, f in sorted(pend.items()):
        nota.append(f"Sede pendiente: {NOMBRE_INV[h]} (solo {' y '.join(ETIQUETA[k] for k in f)}).")
    salida.append({
        'clave': x['clave'], 'nombrePaciente': x['nombrePaciente'], 'nombreMedico': x['nombreMedico'],
        'sinonimos': x['sinonimos'], 'especialidad': x['especialidad'], 'grupo': x['grupo'], 'tecnica': x['tecnica'],
        'medicalService': x['medicalService'], 'sedes': conf, 'sedesPorConfirmar': sorted(pend),
        'pendientes': [{'sede': h, 'fuentes': f} for h, f in sorted(pend.items())],
        'fuente': fuentes[0] if fuentes else 'equipo', 'fuentes': fuentes, 'destacado': x['destacado'],
        'nuevo': x['medicalService'] is None, 'notaValidacion': ' '.join(nota),
    })
for i, s in enumerate(salida):
    s['orden'] = (0 if s['destacado'] else 100) + i

json.dump({'version': 1, 'generado': '2026-12-01',
           'fuentes': {'catalogo_web': 'Strapi producción: medical-service type=procedure y su relación hospitals',
                       'selector_sede': 'unidades-lymbika.zip: procedimientos de config.js (Star Médica) y ume.js (UME)',
                       'master_v2': 'Lymbika_Cirugías_Master_v2.xlsx, hoja Cirugias y Procedimientos (columnas SÍ/NO por hospital)'},
           'registros': salida}, open(out_path, 'w'), ensure_ascii=False, indent=1)

# ── Reporte ─────────────────────────────────────────────────────────────
nom = {v: k for k, v in NOMBRE_H.items()}
L = ['# Catálogo maestro de cirugías: comparación de fuentes', '',
     f'Registros en el catálogo maestro: **{len(salida)}**. Procedimientos publicados en Strapi: {len(ms)}. Filas del Excel: {len(xl)}.', '']
L += ['## Procedimientos nuevos (no existen como medical-service en Strapi)', '', '| Clave | Paciente | Médico | Fuente | Sede confirmada | Sede por confirmar |', '|---|---|---|---|---|---|']
for s in salida:
    if s['nuevo']:
        L.append(f"| {s['clave']} | {s['nombrePaciente']} | {s['nombreMedico']} | {', '.join(s['fuentes'])} | {', '.join(nom[h] for h in s['sedes']) or '—'} | {', '.join(nom[h] for h in s['sedesPorConfirmar']) or '—'} |")
DEC = []
for s_ in salida:
    for pnd in s_['pendientes']:
        if pnd['sede'] in ('star-medica', 'ume'):
            DEC.append((s_, pnd))
L += ['', '## Decisiones pendientes por procedimiento y sede (Star Médica / UME)', '',
      f"{len(DEC)} asignaciones procedimiento-hospital en {len({d[0]['clave'] for d in DEC})} procedimientos distintos. Ninguna se publica en la sede hasta que se confirme.", '',
      '| Paciente | Nombre médico | Hospital | Fuente | ¿Otra sede confirmada? |', '|---|---|---|---|---|']
for s_, pnd in DEC:
    otras = ', '.join(nom[h] for h in s_['sedes']) or 'no (queda en borrador)'
    L.append(f"| {s_['nombrePaciente']} | {s_['nombreMedico']} | {nom[pnd['sede']]} | {' + '.join(ETIQUETA[k] for k in pnd['fuentes'])} | {otras} |")
L += ['', '## Registros sin ninguna sede confirmada (quedan en borrador)', '']
L += [f"- {s['clave']} — {s['nombrePaciente']}" for s in salida if not s['sedes']]
L += ['', '## Procedimientos de Strapi que no entran al catálogo de cirugías', '']
L += [f"- {k} — {ms[k]['name'].strip()}" for k in sorted(set(ms) - usados_ms)]
L += ['', '## Filas del Excel sin registro en el catálogo', '']
L += [f"- {k} — {xl[k]['nombre']}" for k in sorted(set(xl) - usados_xl)]
for sede, lista in PROTO.items():
    falt = [p for p in lista if p not in usados_proto[sede]]
    if falt:
        L += ['', f'## Selector {sede} sin mapear', ''] + [f'- {p}' for p in falt]
L += ['', '## Notas de validación', '']
L += [f"- **{s['clave']}**: {s['notaValidacion']}" for s in salida if s['notaValidacion']]
open(rep_path, 'w').write('\n'.join(L) + '\n')
print(len(salida), 'registros;', sum(s['nuevo'] for s in salida), 'nuevos')
