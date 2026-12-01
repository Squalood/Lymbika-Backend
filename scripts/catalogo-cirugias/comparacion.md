# Catálogo maestro de cirugías: comparación de fuentes

Registros en el catálogo maestro: **100**. Procedimientos publicados en Strapi: 83. Filas del Excel: 55.

## Procedimientos nuevos (no existen como medical-service en Strapi)

| Clave | Paciente | Médico | Fuente | Sede confirmada | Sede por confirmar |
|---|---|---|---|---|---|
| manga-gastrica | Manga gástrica | Gastrectomía en manga laparoscópica | master_v2 | — | Star Médica |
| bypass-gastrico | Bypass gástrico | Bypass gástrico en Y de Roux | master_v2 | — | Star Médica |
| balon-intragastrico | Balón gástrico | Balón intragástrico endoscópico | master_v2 | — | — |
| tiroidectomia-oncologica | Cirugía de cáncer de tiroides | Tiroidectomía oncológica | master_v2 | — | Star Médica, UME |
| cancer-de-colon | Cirugía de cáncer de colon | Resección colorrectal oncológica | master_v2 | — | Star Médica |
| cancer-de-mama | Cirugía de cáncer de mama | Mastectomía o tumorectomía | master_v2 | — | — |
| cateter-puerto-quimioterapia | Catéter para quimioterapia | Colocación de reservorio venoso (port) | master_v2 | — | — |
| prostatectomia-radical | Cirugía de cáncer de próstata | Prostatectomía radical | master_v2 | — | — |
| hernia-inguinal-pediatrica | Cirugía de hernia en niños | Herniorrafia inguinal pediátrica | selector_sede | Star Médica | — |
| orquidopexia | Cirugía de testículo no descendido | Orquidopexia | selector_sede | Star Médica | — |
| discectomia-endoscopica | Cirugía de hernia de disco lumbar | Discectomía endoscópica de columna | master_v2 | — | — |
| descompresion-lumbar | Cirugía para estenosis lumbar | Descompresión lumbar | selector_sede, master_v2 | Star Médica, UME | — |
| tumor-cerebral | Cirugía de tumor cerebral | Craneotomía para resección de tumor | master_v2 | — | — |
| ligadura-de-trompas | Ligadura de trompas | Oclusión tubárica bilateral (OTB) laparoscópica | selector_sede, master_v2 | Star Médica | — |
| conizacion-cervical | Conización del cuello del útero | Conización cervical | selector_sede | Star Médica | — |
| litotricia | Cirugía de piedras en el riñón o uréter | Litotricia | master_v2 | — | — |
| varicocele | Cirugía de varicocele | Varicocelectomía | master_v2 | — | Cirugía Especializada, UME |
| escleroterapia | Tratamiento de arañitas en las piernas | Escleroterapia | master_v2 | — | — |
| septoplastia | Cirugía de tabique nasal | Septoplastia / rinoplastia funcional | master_v2 | — | — |
| cirugia-senos-paranasales | Cirugía de sinusitis | Cirugía endoscópica de senos paranasales | master_v2 | — | — |
| timpanoplastia | Cirugía de tímpano perforado | Timpanoplastia | master_v2 | — | — |
| manguito-rotador | Cirugía de hombro (manguito rotador) | Reparación artroscópica del manguito rotador | master_v2 | — | UME |
| tunel-carpiano | Cirugía de túnel del carpo | Liberación del túnel carpiano | master_v2 | — | — |
| rinoplastia | Cirugía de nariz | Rinoplastia estética | master_v2 | — | — |
| endoscopia-alta | Endoscopia | Endoscopia digestiva alta | master_v2 | — | — |
| colonoscopia | Colonoscopia | Colonoscopia | master_v2 | — | — |

## Necesitan validación por sede (Star Médica / UME)

El Excel marca SÍ, pero ni Strapi ni el selector del paquete lo confirman.

| Clave | Paciente | Por confirmar |
|---|---|---|
| funduplicatura-de-nissen | Cirugía para el reflujo | Star Médica, UME |
| manga-gastrica | Manga gástrica | Star Médica |
| bypass-gastrico | Bypass gástrico | Star Médica |
| tiroidectomia-oncologica | Cirugía de cáncer de tiroides | Star Médica, UME |
| cancer-de-colon | Cirugía de cáncer de colon | Star Médica |
| histerectomia-laparoscopica | Cirugía para retirar la matriz | Star Médica, UME |
| quiste-de-ovario-laparoscopico | Cirugía de quiste de ovario | UME |
| legrado-uterino | Legrado uterino | UME |
| histeroscopia | Revisión del útero con cámara | Star Médica |
| varicocele | Cirugía de varicocele | UME |
| amigdalectomia | Cirugía de amígdalas | UME |
| artroscopia-de-rodilla | Artroscopia de rodilla | UME |
| manguito-rotador | Cirugía de hombro (manguito rotador) | UME |

## Registros sin ninguna sede confirmada (quedan en borrador)

- hernia-inguinal-bilateral — Cirugía de hernia inguinal
- funduplicatura-de-nissen — Cirugía para el reflujo
- biopsia-anestesia-general — Toma de biopsia
- biopsia-local-sedacion — Toma de biopsia
- manga-gastrica — Manga gástrica
- bypass-gastrico — Bypass gástrico
- minibypass-gastrico — Mini bypass gástrico
- balon-intragastrico — Balón gástrico
- tiroidectomia-oncologica — Cirugía de cáncer de tiroides
- cancer-de-colon — Cirugía de cáncer de colon
- cancer-de-mama — Cirugía de cáncer de mama
- cateter-puerto-quimioterapia — Catéter para quimioterapia
- prostatectomia-radical — Cirugía de cáncer de próstata
- discectomia-endoscopica — Cirugía de hernia de disco lumbar
- remodelacion-selar — Cirugía de silla turca vacía
- tumor-cerebral — Cirugía de tumor cerebral
- infiltracion-de-columna — Infiltración de columna
- bloqueo-trigemino — Infiltración para dolor en la cara
- miomectomia-abdominal — Cirugía de miomas
- histerectomia-laparoscopica — Cirugía para retirar la matriz
- histerectomia-vaginal — Cirugía para retirar la matriz
- histeroscopia — Revisión del útero con cámara
- bartolino — Cirugía de quiste de Bartolino
- litotricia — Cirugía de piedras en el riñón o uréter
- varicocele — Cirugía de varicocele
- escleroterapia — Tratamiento de arañitas en las piernas
- septoplastia — Cirugía de tabique nasal
- cirugia-senos-paranasales — Cirugía de sinusitis
- timpanoplastia — Cirugía de tímpano perforado
- manguito-rotador — Cirugía de hombro (manguito rotador)
- tunel-carpiano — Cirugía de túnel del carpo
- mastopexia — Levantamiento de busto
- liposuccion — Liposucción
- lipo-360 — Lipo 360
- lipo-360-transferencia — Lipo 360 con grasa a glúteos
- lipo-mamoplastia — Lipo y aumento de busto
- lipo-abdomino-mamoplastia — Lipo, abdomen y busto
- mommy-makeover — Mommy makeover
- blefaroplastia — Cirugía de párpados
- ritidectomia — Lifting facial
- gluteo-implante — Aumento de glúteos con implante
- rinoplastia — Cirugía de nariz
- trasplante-renal — Trasplante de riñón
- endoscopia-alta — Endoscopia
- colonoscopia — Colonoscopia

## Procedimientos de Strapi que no entran al catálogo de cirugías

- aplicacion-de-quimioterapia — Sesion de Quimioterapia
- colocacion-cateter-jj — Colocación catéter JJ
- hemodialisis-de-paso — Hemodiálisis de paso
- histerectomia-total — Histerectomia Total
- mamoplastia-en-aumento — Mamoplastia en aumento
- plastia-abdominal-hernia — Plastía abdominal (hernia)
- quistectomia-ovarica-laparoscopica — Quistectomía ovárica (laparoscópica)
- servicio-de-ambulancia-a-pueblos — Servicio de ambulancia a pueblos
- sesion-de-hemodialisis — Hemodiálisis

## Filas del Excel sin registro en el catálogo

- cesarea-premium — Cesárea Premium
- cirugia-pediatrica — Cirugía Pediátrica

## Notas de validación

- **hernia-abdominal**: En Strapi también existe "Plastía abdominal (hernia)" (plastia-abdominal-hernia, sin hospitales): probable duplicado.
- **minibypass-gastrico**: En Strapi está bajo Cirugía General; el Excel lo agrupa en Cirugía Bariátrica.
- **discectomia-endoscopica**: El Excel la ubica en Traumatología y Ortopedia.
- **histerectomia-laparoscopica**: En Strapi también existe "Histerectomia Total" (histerectomia-total, sin landing ni hospitales): el Excel la tarifa como laparoscópica. Probable duplicado.
- **quiste-de-ovario-laparoscopico**: En Strapi también existe "Quistectomía ovárica (laparoscópica)" (quistectomia-ovarica-laparoscopica, sin landing): probable duplicado.
- **circuncision-laser**: En Strapi está bajo Cirugía Pediátrica; aquí se agrupa con la circuncisión de adultos (Urología).
- **cateter-jj-colocacion**: En Strapi hay dos registros: colocacion-de-cateter-jj (sin especialidad) y colocacion-cateter-jj (Urología, sin landing). Probable duplicado.
- **tenodesis**: En Strapi no tiene especialidad asignada.
- **aumento-mamario**: En Strapi también existe "Mamoplastia en aumento" (mamoplastia-en-aumento, sin hospitales): probable duplicado.
- **endoscopia-alta**: Strapi no tiene especialidad de Gastroenterología/Endoscopia.
- **colonoscopia**: Strapi no tiene especialidad de Gastroenterología/Endoscopia.

## Tarifas del Excel que conviene revisar (no se importan)

La importación no toca precios. Aun así, al cruzar la hoja "Tarifas por Hospital" saltan:
- **Reparación de Hernia abdominal en UME: 1,500 MXN**, contra 30,500 en Star Médica. Parece un error de captura.
- **Parto por Cesárea en UME: 15,500 MXN**, menor que el parto normal en UME (30,250).
- "Cesárea Premium" y "Cirugía Pediátrica" del Excel son un paquete y una especialidad, no procedimientos: no se crearon como registro.

## Sedes confirmadas por el selector del paquete sin respaldo en Strapi

Star Médica: hernia en niños, orquidopexia, descompresión lumbar, quistectomía ovárica laparoscópica,
ligadura de trompas, legrado uterino, conización cervical, ureteroscopía rígida y vasectomía.
UME: hernia abdominal, hernia de disco lumbar (microdiscectomía) y descompresión lumbar.
Se tomaron como confirmadas porque son el selector que el equipo armó para cada sede; si alguna no
aplica, basta con quitar la sede en el admin.
