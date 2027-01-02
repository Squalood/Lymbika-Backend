# Estado de desarrollo

Fase actual: **asistente y triage de WhatsApp en `main` y en producción desde el 29–30 de noviembre; panel Hoy, ritmo, captura y configuración en producción (30-nov); rutinas individuales (LOS-002) y registros por tipo en PR (`agente/rutinas-los002`).** Revisión de Adrián: primera revisión escrita el 30-nov en `agente/docs/REVISION_ADRIAN_2026-11-30.md` (hasta `8a6a81d` del backend y `2e4c587` del frontend): decisiones pendientes para el Dr. Parra (A1–A3) y arreglos C1–C18 para el agente, por prioridad. Su revisión no es requisito para avanzar ni para hacer merge (CLAUDE.md, "Agentes de IA", 30-nov). No se tocó Neon ni ninguna base real.

- Repositorios / rama: `Squalood/Lymbika-Backend` y `Squalood/Lymbika-Frontend` · `agente/fase-0`.
- Entorno de pruebas: Strapi 5.36.1 local con SQLite (`.tmp/agente-local.db`) y datos sintéticos `isTest = true`, creados por `agente/servicio/scripts/sembrar.mjs`. Node 22.23.5.
- Decisiones confirmadas: Adrián como consejero técnico (revisa, no ejecuta), un agente general, MCP privado modular, servicios independientes de IA, datos sintéticos, V4 como alcance.
- Próxima acción: revisión y merge de `agente/panel-hoy` (backend primero, luego frontend); capturar en /dashboard/configuracion la jornada del equipo, agendas y triage.

## Registro de entregas

### Aviso de Adrián: «Agenda de médico» ahora se llama «Asistente: contacto de agenda» — 30 de diciembre de 2026 (backend y frontend)

Solo cambia el nombre que se ve en el admin y en Configuración, porque se confundía con «Agenda de citas» (`agenda-cita`, la que sirve para apartar). La colección sigue siendo `agenda-medico`: mismos datos, rutas (`/agendas`) y permisos.

### Aviso de Adrián para el agente del asistente: agenda única, paso 2 — 29 de diciembre de 2026 (backend y frontend)

**Hecho por Adrián (con Claude Code), con permiso del Dr. Parra.** Las citas nuevas con médico se guardan en la colección `cita` y se ven en `/dashboard/asistente/citas` y en la Agenda del médico.

- **Farmacias:** con `agenda-cita` en Strapi, la guía aparta en `cita` y **ya no crea un caso** (decisión de Adrián): estas citas dejan de salir como casos nuevos en Operación. Folio `CITA-…`.
- **`marcar_contacto` acepta folios `CITA-…`:** `cita_confirmada` la confirma y `declino` la cancela.
- **`aplicarCita`** (`propuestas.ts`): guarda la cita con `POST /citas/panel`, en la misma fila por médico que las páginas (cierra el choque simultáneo que quedó pendiente en el paso 1), ligada al caso y ya confirmada. El caso conserva `citaConsulta`.
- **Caso y cita de acuerdo** (`src/api/cita/utils/caso-ligado.ts`, por lifecycles): cancelar la cita limpia `citaConsulta`; `declino` o `closed_lost` cancela la cita por venir.
- **Lecturas:** «Tu día», próximas citas, resumen del médico y conteo de consultas suman `cita` y casos sin repetir. En «Tu día» `caso` puede ser `null`.
- **Pruebas:** integración 61 (5) y unitarias; batería local con SQLite: 59 archivos, 307 pasan y 1 omitida, sin la 07 ni la 39 (esa sube un archivo y en esa máquina no hay llaves de AWS).

**No hacer:** volver a crear casos para citas de farmacia ni escribir `citaConsulta` sin pasar por `POST /citas/panel`. **Queda pendiente, con Adrián:** retirar `/cases/cita` cuando todos los doctores de farmacia tengan `agenda-cita`, y decidir a dónde pasan los datos de `agenda-medico` antes de quitarla.

### Aviso de Adrián para el agente del asistente: citas sin horas dobles — 29 de diciembre de 2026 (backend)

**Hecho por Adrián (con Claude Code), con permiso del Dr. Parra.** Una hora apartada en un lado ya no se ofrece ni se aparta en otro: perfil del doctor (colección `cita`), páginas de farmacia y asistente (casos con `citaConsulta`).

- **Una sola lectura:** `citasApartadas` (`src/api/operacion/utils/citas-apartadas.ts`) devuelve las dos. `GET /operacion/citas/apartadas` ahora incluye las de `cita`: en ellas `caso` es `null`, `folio` es `CITA-…` y `duracion` trae los minutos; en las de un caso `duracion` es `null`.
- **Farmacia:** `citaOcupados` y `apartarCita` (`case.ts`) usan esa lectura y la misma fila por médico que el agendador (`enFila` de `src/api/cita/utils/limites.ts`). La respuesta de `/cases/cita/ocupados` conserva su forma.
- **Servicio del asistente** (`triage.ts`): solo cambia que respete `duracion` en `choqueConApartadas` y al sumar ocupados de Google, y los textos que dicen de dónde vienen.
- **Pruebas:** unitarias `cita-web.test.ts` y `agendador.test.ts`; integración local con SQLite, 58 archivos (302 pasan, 1 omitida), sin la 07 (va en la pasada A) ni la 39 (sube un archivo y en esa máquina no hay llaves de AWS).

**Para tener presente:** la colección `cita` y su `agenda-cita` son la base de las citas con médico. No crear otra forma de guardar citas ni otra lectura de horas ocupadas. **Paso 2, pendiente y coordinado con Adrián (no adelantarlo):** pasar los horarios de farmacia a `agenda-cita`, que farmacias y asistente aparten en `cita`, adaptar lo que lee `citaConsulta` y retirar `agenda-medico`. Pendiente conocido: cuando el asistente aplica una cita aprobada escribe el caso sin pasar por la fila por médico; revisa el choque justo antes, pero no queda bloqueado contra otra al mismo instante.

### Primera vez del médico y paciente de EJEMPLO — 26 de diciembre de 2026 (rama `feat/primera-vez-medico`, backend)

**Pedido del Dr. Parra:** primera vez en tres pasos con un paciente de ejemplo «marcado EJEMPLO, que no cuenta en reportes ni avisa al equipo»; «guarda el avance por cuenta, no solo en el navegador». Campos nuevos autorizados por él («si», 26-dic-2026): `user.primeraVezMedico` (json, privado) y `consulta.esEjemplo` (booleano, por omisión falso). Solo se agregan; ninguna migración ni borrado.

- **Rutas:** `GET/PUT /consultas/doctor/primera-vez` (mismo `acceso()` que la consulta): `{ saltada, saltadaEn, ejemplo: { documentId, probado } | null }`. El PUT solo acepta `saltada` sí/no; la fecha la pone el servidor.
- **Ejemplo:** `POST /consultas` con `esEjemplo: true` crea (o devuelve, uno por cuenta) una consulta «EJEMPLO · Paciente de prueba», sin teléfono ni caso; editarla no le pone caso ni teléfono ni la desmarca. Pedido a farmacia, seguimiento, referencia y «Coordinar» responden 400 (no hay tareas ni avisos). Fuera de panorama y puntos (`consultas-agendadas.ts`), del resumen de su práctica, de las consultas del día (`practica`) y de sus medicamentos frecuentes. Reglas puras en `consulta/utils/primera-vez.ts`.
- **Pruebas:** unit `primera-vez.test.ts` (5) e integración 50 (4). `probar.sh` completo: 110 archivos, 731 pasan, 1 omitida.

### «Activar» confirma el correo del doctor si dirección lo dice — 26 de diciembre de 2026 (rama `feat/confirmar-correo-doctor`, backend y frontend)

**Pedido del Dr. Parra:** «hoy "Activar" rechaza la cuenta si el correo no está confirmado. Permite que dirección lo confirme ahí mismo, con la pregunta "¿Confirmas que este correo es del doctor?", y que quede en la bitácora».

- **Reproducido (Strapi local, datos sintéticos):** `POST /operacion/configuracion/doctores` con una cuenta `confirmed: false` respondía 400 «Esa cuenta no ha confirmado su correo; pide al doctor que lo confirme primero.».
- **Backend (`activarDoctor`):** con la cuenta sin confirmar y sin `confirmarCorreo: true`, no escribe nada y devuelve `requiereConfirmarCorreo` y `pregunta`. Hace esa pregunta solo después de las demás revisiones (bloqueada, dirección, rol ajeno, ya ligada), para no preguntar por una cuenta que igual se rechaza. Con `confirmarCorreo: true` (exactamente `true`), confirma el correo, liga la ficha y da el rol en una sola escritura. Además agrega a la bitácora de Configuración «correo … confirmado por dirección como de …», con quién lo hizo. Solo dirección puede hacerlo, igual que activar.
- **Frontend (Configuración › Doctores):** muestra la pregunta en un diálogo con el correo, el doctor, «Queda en la bitácora que tú lo confirmaste», «Cancelar» y «Sí, es del doctor». Capturas en `~/Desktop/fase1-captura/punto1-entrada/confirmar-correo/`.
- **Pruebas:** integración 49 (3 pruebas):
  - sin confirmar: pregunta y no escribe nada, incluso con `confirmarCorreo: "si"`;
  - otra persona del equipo recibe 403;
  - con la confirmación: entra, sale en la bitácora y la segunda vez no pregunta.

  La semilla `fase2` suma la «Dra. Sintética E» y una cuenta sin confirmar (`porActivar`); la prueba 43 deja esa ficha libre. `probar.sh` completo: 109 archivos, 725 pasan y 1 omitida. Front: tsc, lint y build sin errores.

**Revisión de Adrián:** sin revisión de Adrián.

### Punto 1: el médico activado entra a su espacio, no al panel de paciente — 26 de diciembre de 2026 (rama `fix/doctor-entra-a-su-espacio`, backend y frontend)

**Reporte:** «activo a un doctor y al entrar ve el panel de paciente».

- **Causa comprobada (Strapi local, datos sintéticos, capturas en `~/Desktop/fase1-captura/punto1-entrada/antes-*`):** `/dashboard` mostraba el panel de paciente a toda cuenta que `/cases` no dejara pasar. Cayeron ahí: (1) cuenta ligada a su ficha con rol de cliente (Authenticated); (2) cuenta registrada que aún no se ligaba; (3) **Strapi con error 500**, porque `verificarAcceso` tomaba cualquier estado distinto de 200/401 como «sin permiso». La cuenta bien activada sí entraba a Inicio. La causa exacta en producción falta confirmarla con la cuenta del reporte.
- **Backend:** `operacion/utils/acceso-medico.ts` (`evaluarAcceso`, regla pura; `diagnosticarCuenta`: confirmada, no bloqueada, ficha ligada y publicada, rol con `case.find` y `users-permissions.me`). `GET /operacion/mi-acceso` (medico_activo, medico_pendiente con claves, equipo, en_revision, cliente) y `POST /operacion/solicitud-medico` (tarea `administracion` para dirección, idempotente; no da rol ni ficha). Las dos son `auth: false` y validan el JWT en el controller, como `pos-admin/mis-permisos`, para no agregar permisos a Authenticated. «Activar doctor» responde `listo` y `faltan`; `GET /operacion/configuracion` da `puedeEntrar` y `faltan` por cuenta de doctor.
- **Frontend:** `/dashboard` con cuatro destinos y error aparte («No pudimos cargar tu cuenta» + Reintentar); «Tu cuenta de médico está en revisión» con el WhatsApp de site-config; liga para médicos `/signup?medico=1` (correo y Google) → `/dashboard/solicitud-medico`; «Doctores con cuenta» con «Puede entrar» / «Falta: …» y «Terminar de activar».
- **Pruebas:** unit `acceso-medico.test.ts` (4) e integración 48 (5: sin sesión, paciente/equipo/médico, liga para médicos sin acceso a casos, activar con `listo`, el doctor A no abre casos del B). `probar.sh` completo: 106 archivos, 711 pasan y 1 omitida. Front: tsc, lint y build sin errores.
- **No probado:** Google real (solo se verificó que la liga guarda `volver_a=/dashboard/solicitud-medico`); producción.

**Revisión de Adrián:** sin revisión de Adrián.

### PM del grupo de WhatsApp: listas numeradas, «1 hecho», aviso a supervisión y marcador — 16 de diciembre de 2026 (rama `agente/vigia`, sin commit ni PR)

**Pedido del Dr. Parra:** que el asistente sea project manager: que ande detrás de todo, que el equipo lo alimente sin llenar formularios y que haya un hook. Por el grupo («para que se sientan escuchados»), con todo el equipo (Adrián después); si alguien no se apega, a Adilene; al Dr. Parra, individual (pendiente: plantilla de Meta).

- **Strapi** (`operacion/utils/pm-grupo.ts`, rutas `/operacion/grupo/pm/:momento`, `/pm/enviado`, `/pm/respuesta` con `X-Grupo-Clave`): lista del día por persona (entrega `grupo`, enum aditivo; números estables), textos de mañana/mediodía/tarde, marcador del cierre con rachas, aplicación de «N acción» solo sobre tareas propias (hecho con evidencia, en curso, bloqueado con motivo, no contesta → siguiente día + bitácora) y tarea privada `control` para supervisión a las 3 h sin reporte.
- **Servicio** (`src/grupo/pm.ts`): `interpretarRespuesta` (reglas, sin modelo), horario `GRUPO_PM_HORAS` y publicación con marca en Strapi solo si Meta aceptó. Con `GRUPO_PM=1` reemplaza al resumen de la mañana. Apagado por defecto.
- **Privacidad:** en el grupo, folio y nombre de pila; lo confidencial y lo clínico (`decision_clinica`, `revision_estudio`) sin detalle; sin teléfonos; dirección general fuera (`GRUPO_PM_EXCLUIR` para alguien más). El aviso por falta de reporte nunca sale al grupo.
- **Pruebas** (Node 22, Strapi local SQLite, semilla sintética): `probar.sh` dos veces, pasada A OK; pasada B 58 archivos, 490 pasan y 1 omitida. Nuevas: unitarias `pm-grupo.test.ts` (32: respuestas, horario, listas, privacidad, aviso a 3 h, respuestas, racha y cierre) y prueba 31 (lista numerada sin teléfonos ni dirección general, visible en el panel; sin `GRUPO_PM` no hace nada; número inexistente, bloqueado sin motivo, en curso, hecho con evidencia y doble cierre; fuera del equipo no mueve nada; marcador). La prueba 31 encontró un error de interpretación («ya quedó» tomado como «ya que»), corregido.
- **No probado:** Meta real (grupo, plantillas, webhook); el aviso de 3 h contra Strapi (solo unitarias: no se puede simular la hora en esa ruta); el mensaje individual al Dr. Parra (no construido: requiere plantilla aprobada).
- **Para activarlo:** número de WhatsApp Business en Cloud API (no la línea de pacientes), grupo creado por el número del negocio (máx. 8: Valeshka, Marco, Omar, Adilene, Dra. Calleros y el asistente; Adrián después), WhatsApp de cada quien en su perfil, Adilene con área `control`, `GRUPO_PM=1`.
- **Archivos fuera de la zona del asistente:** `types/generated/contentTypes.d.ts`, `.env.example` (aditivos).
- **Ajuste (mismo día, pedido del Dr. Parra: «ya no queremos las viejas; solo de esta semana en adelante… prospectos, casos, cosas que construir»):** `TAREAS_DESDE` (AAAA-MM-DD, en Strapi) deja fuera de las listas y del vigía lo creado antes; no borra nada (archivar las viejas queda como propuesta). Cada lista va en orden: pacientes, prospectos, construir empresa y lo demás, con título por bloque. Pruebas: unitarias nuevas del corte y del orden.

**Revisión de Adrián:** sin revisión de Adrián.

### Vigía: atención, proceso, sistema y plataforma varias veces al día — 13 de diciembre de 2026 (rama `agente/vigia`, sin commit ni PR)

**Pedido del Dr. Parra:** que el agente sea proactivo como parte del equipo: detectar lo que se atora y proponer la acción con el mensaje listo para aprobar; nada a pacientes sin aprobación y nada clínico al grupo.

- **`operacion/utils/vigia.ts`** (reglas puras, sin modelo), a las 9:30, 12:30 y 16:30 de los días hábiles (`VIGIA_HORAS`):
  - atención: caso nuevo sin primer contacto en 2 h (tarea de contacto ligada al caso, alta; urgente a las 24 h; pide subir el chat de WhatsApp si ya hablaron) y contacto escalado sin resolver en 4 h (solo folio y tiempo, nunca el motivo);
  - proceso: tarea bloqueada 24 h y tarea sin responsable 4 h (tarea `control` para supervisión; las confidenciales sin título);
  - sistema: correos de rutinas fallidos hoy y eventos de Stripe fallidos en 24 h (solo el conteo; tarea `incidencia`);
  - plataforma: 3+ preguntas sin respuesta del asistente hoy (solo aviso).
- **Mensaje listo:** el vigía no redacta ni envía. Crea la tarea de contacto y «Mi trabajo» ya ofrece «Preparar mensaje» (plantilla nueva de primer contacto en `textoBorrador`, no clínica); la persona lo revisa, lo abre en WhatsApp y lo envía ella.
- **Modo (`VIGIA_MODO`), apagado por defecto:** `sombra` = corre sobre los datos reales y solo dirección general ve el reporte (entrega `vigia`, solo panel), sin crear tareas; `activo` = además crea las tareas (opKey `vig:…`, idempotentes) y cierra solas las que dejaron de aplicar. Requiere `OPERACION_CRON=true`. A mano (`POST /operacion/rutinas/vigia`) corre en sombra aunque esté apagado.
- **Nada al grupo de WhatsApp** en esta fase.
- **Archivos fuera de la zona del asistente:** `types/generated/contentTypes.d.ts` y `.env.example` (aditivos). Zona: `entrega` (enum `vigia`, aditivo), `operacion/utils/{vigia,reloj,entregar,trabajo}.ts`. Lee `stripe-event` solo para contar fallidos; no toca dinero ni stock.
- **Pruebas** (Node 22, Strapi local SQLite, semilla sintética, puerto 1339): `probar.sh` pasada A OK; pasada B 56 archivos, 453 pasan y 1 omitida (modelo real). Nuevas: unitarias `vigia.test.ts` (17) y prueba 30 (sombra solo a dirección general, sin tareas, idempotente por horario, sin teléfonos, 403 a seguimiento). `tsc` de Strapi y del servicio limpios. Con la semilla detectó 1 caso sin contacto, 1 bloqueada y 9 sin responsable.
- **No probado:** el modo activo contra Strapi (solo unitarias: el Strapi de pruebas corre sin `VIGIA_MODO`); el cron real; la tarjeta `vigia` en el panel del frontend (el panel debería mostrarla como cualquier entrega; no se verificó); Postgres.
- **Rollback:** `VIGIA_MODO` vacío lo apaga; revertir la rama. El valor `vigia` del enum queda sin uso.

**Revisión de Adrián:** sin revisión de Adrián.

### El asistente nombra a los pacientes con su nombre completo — 7 de diciembre de 2026 (#60)

**Pedido:** «en el agente que diga el nombre porque es confuso». Con solo el nombre de pila, el equipo confundía pacientes.
- `minimizarCaso` (`servicios/privacidad.ts`) agrega `nombre` (completo) cuando se pide. `casos.ts` (`conNombreCompleto`) lo pide en `leer_caso`, `buscar_casos` y prospectos **solo en /asistente**. En el grupo de WhatsApp y al atender un mensaje entrante sigue solo el nombre de pila. Es una excepción a la lista blanca de fase 1 §6, por decisión de la usuaria. Es el mismo nombre que el usuario ya ve en Operación.
- Las reglas 10, 20, 38 y 40 del prompt ahora usan el nombre completo. Sigue sin mostrarse el folio en el chat. El prompt del grupo no cambia.
- Pruebas: la unitaria `nombre-completo.test.ts` es nueva. La 01 se ajustó: en /asistente trae el nombre completo; en el grupo y con un mensaje entrante, no. `probar.sh`: 53 archivos, 428 aprobadas y 1 omitida. Sin revisión de Adrián.
### Resumen del día para el Dr. Parra — 7 de diciembre de 2026 (#59 y frontend #70)

**Pedido:** «resumen del día para el doctor Parra de toda la actividad», con los pacientes en el correo (nombre de pila y folio, decisión de la usuaria).
- **Rutina `resumen_dia`** (`operacion/utils/resumen-dia.ts`), 19:00 en días hábiles, solo `nivelEquipo: direccion`; reemplaza para él al cierre del día, que queda para dirección médica. Hora con `RESUMEN_DIA_HORA` (opcional). Sin modelo: todo son cuentas; lo que no está es ND.
- **Contenido:** una línea contra el día hábil anterior; casos nuevos por canal, los que avanzaron de etapa, cotizaciones con movimiento y cirugías de hoy y los próximos 7 días; equipo (cerradas, vencidas, bloqueadas, cumplimiento por persona, contactos); construir empresa (tareas del planeador, compromisos, objetivos atrasados); asistente (registros aprobados, preguntas sin respuesta); lo que espera de él (top 5); dinero solo si ve lo confidencial.
- **Pacientes:** en el panel, nombre completo; en el correo, «María · LYM-…». Nunca datos clínicos (ni procedimiento): en el correo, lo que espera de él va por clase, no por título.
- **Panel:** se muestra en el mismo lugar que el cierre (`hoy.cierre`).
- **Archivos compartidos:** `src/api/entrega/` (enum `resumen_dia` en schema y controlador), `types/generated/contentTypes.d.ts`.
- Pruebas: unitaria `resumen-dia.test.ts` (panel/correo, ND, solo dirección, hora); 19 ajustada (dirección ya no recibe el cierre; recibe el resumen). `probar.sh`: 53 archivos, 430 aprobadas y 1 omitida. Sin revisión de Adrián.

### Contexto de empresa y planeador con IA — 7 de diciembre de 2026 (PR sin fusionar, partes 1 a 5)

**Encargo:** que el sistema planee el trabajo de construir empresa, no solo la operación. Un PR por parte; rama `agente/contexto-empresa` (parte 1, PR #53 backend y #67 frontend) y `agente/planeador` (parte 2, encima de la 1).

- **Parte 1, contexto de empresa:** colección `contexto-empresa` (una fila por versión; solo dirección la ve y edita en Configuración; bitácora sin el texto). Secciones rumbo, compromisos, quién hace qué y reglas, cada una confidencial o no. El asistente la usa en vez del V3 (que queda de respaldo), filtrada por `veConfidencial`. Su contenido nunca va al repo.
- **Parte 2, planeador:** cada día hábil 45 min antes del correo de las 7:30, una llamada al modelo por persona (Opus 5.5, esfuerzo medium, JSON con esquema). Recibe solo lo que la persona puede ver, sin pacientes ni folios. Strapi valida: objetivo copiado del contexto, cabe en la mitad de su jornada menos lo vencido o para hoy, vence en 7 días, nada clínico ni de pacientes, máx. 2, no repite. Son tareas normales (`origen: "planeador"`, campos nuevos `objetivo` y `criterio`) y entran a vencidos, escalamiento y supervisión. La entrega `plan` (solo panel) guarda uso y costo estimado; el correo de la mañana agrega «Construir empresa». Si el modelo falla, tarda o devuelve algo inválido: sin plan, y el correo sale como siempre.
- **Esquema (aditivo):** `tarea.origen` + `planeador`; `tarea.objetivo`, `tarea.criterio`; `entrega.tipo` + `plan`.

- **Parte 3, semana (rama `agente/semana`, encima de la 2):** lunes 8:00, reparto por persona y objetivo propuesto a dirección general (firmado; Aprobar, Editar o Rechazar en Configuración → Semana; editar vuelve a validar objetivos visibles y horas ≤ la mitad de 5 jornadas). Solo lo aprobado entra al planeador. Viernes: el WBR agrega «Construir empresa» (tareas del planeador hechas y vencidas, objetivos que avanzaron o se atrasaron) y, para dirección, 3 propuestas del modelo; aprobada, un aprendizaje (`origen: wbr`) o una versión `propuesta` del contexto que hay que aceptar en la pestaña Contexto. Aditivo: `entrega.tipo` + `reparto`, `propuestas`; `aprendizaje.origen` + `wbr`; `contexto-empresa.estado` + `aceptada`. Arreglo: el filtro de teléfonos de `datoDePaciente` tomaba las fechas ISO como números; el planeador y la semana las quitan antes de revisar.

- **Parte 4, compromisos (rama `agente/compromisos`, encima de la 3):** herramienta `proponer_compromisos` y regla 44. «Quedamos en…» o un chat del equipo pegado → una propuesta de tarea por compromiso (qué, quién, para cuándo, objetivo opcional), aprobada con el botón. La herramienta nunca recibe el texto pegado y la nota es fija. Se descartan folio, correo y teléfono; Strapi (`origen: "compromiso"`) rechaza nombres de pacientes, exige fecha y nada de caso, respeta al responsable acordado y guarda `objetivo` solo si está en el contexto vigente. FORBIDDEN en el grupo y con mensajes entrantes. Aditivo: `tarea.origen` + `compromiso`.

- **Parte 5, plan de dirección general (rama `agente/plan-direccion`, encima de la 4):** el Dr. Parra (nivel `direccion`, sin jornada) recibe cada mañana su plan de estrategia: 90 min (`PLANEADOR_MINUTOS_DIRECCION`) y el enfoque contratos, médicos, campañas (audiencia de las clínicas digitales) e inversión. Como no recibe el correo de las 7:30, su plan sale por su cuenta. El lunes, el reparto abre con el avance por objetivo (lo atrasado arriba; lo confidencial solo a quien lo ve). Arreglo: el planeador ya no le da a supervisión tareas que no recibe.

**Pruebas (Strapi local SQLite, datos sintéticos, puerto 1338):** parte 5: pasada A OK, pasada B 425 pasan, 1 omitida (prueba 28d y unitarias). Parte 4: pasada A OK, pasada B 420 pasan, 1 omitida (prueba 29 y unitarias de compromisos). Parte 3: pasada B 415 pasan, 1 omitida; prueba 28c (falla del modelo sin reparto ni propuestas y WBR igual; firma, permisos, editar, lo aprobado llega al plan; propuesta de contexto no cambia el vigente hasta aceptarla). Parte 2: pasada A OK; pasada B 402 pasan, 1 omitida. Unitarias del planeador (14): confidencial fuera para quien no lo ve, tareas de casos sin paciente, capacidad, cada motivo de descarte, sin clave = `ModeloNoDisponible`. Prueba 28b: con plan, tarea normal con objetivo y criterio y el correo la trae; **con el modelo fallando o lento, sin plan ni tareas y el correo sale igual**.

**Pendiente:** partes 3 (reparto del lunes y WBR del viernes), 4 (compromisos desde /asistente) y 5 (plan del Dr. Parra). Al desplegar: `PLANEADOR_ANTHROPIC_API_KEY` (o `ANTHROPIC_API_KEY`) en Render de Strapi; sin clave no hay plan y todo lo demás sigue igual.

**Revisión de Adrián:** sin revisión de Adrián.

### Aprendizajes: memoria con aprobación — 7 de diciembre de 2026 (PR sin fusionar)

**Encargo:** que el asistente mejore con el uso, con aprobación de dirección. Rama `agente/aprendizaje` en backend y frontend.

- **Colección `aprendizaje` (aditiva):** texto, alcance (equipo/persona/área), origen (corrección, rechazo, sugerencia, pregunta sin respuesta), tema, `requiereCodigo`, estado (propuesta/aprobada/retirada), `propuestoPor`, `aprobadoPor`, `aprobadoEn`, `opKey`. No cabe en `sugerencia`: esa guarda el comentario libre del equipo con su propio ciclo (nueva/revisada/hecha); un aprendizaje es una regla que se inyecta al agente, con alcance y aprobación.
- **Rutas** (permiso `case.find`, sin cambios en el admin): `POST /aprendizajes` (nace propuesta, autor = JWT, idempotente), `GET /aprendizajes/activos` (los que le tocan a quien pregunta, máx. 40, recientes primero), `GET /aprendizajes` y `PUT /aprendizajes/:id` (solo direccion/direccion_medica; cada cambio en la bitácora de Configuración).
- **Sin datos de pacientes:** al proponer y al editar se rechazan folios, correos, teléfonos, términos clínicos y nombres de pacientes de los casos.
- **Agente:** herramienta `proponer_aprendizaje` + regla 43 del prompt (corrección, rechazo o edición de propuesta, sugerencia, pregunta sin respuesta). Fuera de `HERRAMIENTAS_TRIAGE` y `HERRAMIENTAS_GRUPO`, y la llamada directa con mensaje entrante o en el grupo da FORBIDDEN (C5). Los aprobados se agregan al prompt de sistema; en el grupo no.
- **Rutina `mejoras`** (viernes 9:00, direccion y direccion_medica): sugerencias de la semana, rechazos/ediciones por tema, preguntas sin respuesta y los 3 cambios que más ayudarían, separados en «aprobar con un clic» y «necesita código». En el correo, las sugerencias sin su texto (C10). `entrega.tipo` gana `mejoras` (enum aditivo).
- **Frontend:** pestaña «Aprendizajes» en /dashboard/configuracion (aprobar de un clic, editar, retirar, activos de 40 y el último resumen del viernes con «aprobar los que se resuelven con una regla»); nombre de la rutina en «Rutinas»; las notas de rechazo/corrección de propuesta invitan a proponer un aprendizaje.

**Pruebas (Strapi local SQLite, datos sintéticos, puerto 1338):** pasada A OK; pasada B 380 pasan, 1 omitida (47 archivos). Prueba 27: una corrección genera un aprendizaje propuesto; sin aprobación el prompt no cambia; aprobado, el prompt lo lleva; con mensaje de paciente la herramienta no está permitida y la llamada directa da FORBIDDEN; no se guardan datos de pacientes; resumen del viernes solo para dirección. Unitarias 215/215.

**Pendiente:** al desplegar, Strapi crea la tabla `aprendizajes` y el valor nuevo de `entrega.tipo` (aditivos) en Neon.

**Revisión de Adrián:** sin revisión de Adrián.

### Coordinación médica: Marco delega y da seguimiento; Lymbika IA resuelve sola — 7 de diciembre de 2026

- **Área nueva `coordinacion_medica`** (se asigna en Configuración; sin nombres en la semilla): delega y da seguimiento a todos los casos. Recibe decisiones clínicas, la tarea de urgencia clínica, revisión de estudios sin médico con cuenta, «Escalados», el día a día de «¿Qué decido hoy?», el brief clínico y los postoperatorios 1/7/30. Ve y coordina cualquier caso aunque sea especialista. Sin nadie con el área, dirección médica es el respaldo (comportamiento anterior).
- **Dirección médica** deja de recibir eso cuando hay coordinación configurada; las urgencias clínicas le siguen llegando como aviso, por seguridad.
- **Fuente de verdad = trabajo abierto**, no la tabla de operaciones (siguiente paso, responsable del siguiente paso): se quitan «Definir siguiente paso», «Asignar responsable», «Retomar 48 h» y la captura «Definir el siguiente paso de los casos…». En su lugar: caso reciente sin ninguna tarea abierta → una sola «Coordinar el caso» a coordinación; casos quietos → una línea en su brief.
- **Lymbika IA resuelve sola**: al correr la detección cancela (no «hecha»: no cuenta como trabajo de nadie) las tareas abiertas de las reglas viejas y «Coordinar el caso» cuando alguien ya trabaja el caso, con el motivo.
- Pendientes de cirugía: al área que le toca, no al responsable viejo del caso.
- Pruebas: unitarias nuevas (detección, routing, brief, cierre automático); 11 y 19 ajustadas (reparto por carga en agenda, 4 capturas); 19 da de baja a su persona de prueba al terminar.

### «Mi trabajo»: recorrido especialista → equipo → especialista — 7 de diciembre de 2026

**Encargo:** pantalla de entrada «Mi trabajo» (qué le toca a cada persona, por qué hoy y la acción lista), «Coordinar este caso» para el especialista, pendientes en paralelo por área, borrador del mensaje al paciente con «Borrador listo» como estado real, estudio incorporado → «Estudio disponible para revisión» → indicación del médico → siguiente acción del equipo, escalados para dirección médica, y ningún folio ni ID técnico visible.

**Backend (aditivo):**
- `tarea`: `origen` + `medico`, `tipoTrabajo` + `revision_estudio`, campos `borrador` (json: estado listo/enviado, texto, enviadoEn) y relación `estudio`.
- `estudio`: `nota`, `motivoRevision`, `documentoId` (archivo ya subido a `case.documents`; no se guarda el contenido clínico del resultado) y `revisadoEn`.
- `operacion/controllers/trabajo.ts` + rutas: `GET /operacion/mi-trabajo`, `GET /operacion/trabajo/caso/:documentId`, `POST /operacion/coordinar`, `POST /operacion/trabajo/:id/{tomar,borrador,enviado,resolver,indicacion}`, `POST /operacion/estudios/:id/incorporar`. Permisos de `case` (find/update) como el resto de `operacion`; el controller limita por perfil (especialista solo sus casos con `casoVisible`, lo confidencial solo con `veConfidencial`).
- `operacion/utils/trabajo.ts`: pendiente visual (`Paciente · Acción`, motivo de hoy, estado accionable/por tomar/estudio disponible/en espera/requiere decisión, a quién se espera), `sinFolio`, plantillas de borrador sin datos clínicos y enlace `wa.me`.
- Idempotencia: toda escritura lleva `opKey`; tareas, estudios y bitácora se deduplican por los índices únicos existentes. Confirmar el envío dos veces deja un solo registro.
- No hay envío automático al paciente: la persona abre WhatsApp con el borrador y confirma «Ya lo envié».
- Prompt del agente: pacientes como «nombre · acción»; folios e IDs solo dentro de las herramientas.
- Nombre del paciente **completo, sin abreviar** (pedido de la usuaria, buena práctica de identificación): `nombrePaciente` sustituye a `nombreCorto` en «Mi trabajo», bandeja, panel Hoy y avisos dentro de la app. Las pruebas 02 y 19, que exigían el nombre abreviado, se actualizaron. La notificación de pantalla bloqueada sigue sin nombre (C7).

**Pruebas (ejecutadas, Strapi local SQLite, datos sintéticos, puerto 1338):** `PUERTO=1338 bash agente/servicio/scripts/probar.sh` → pasada A 8/8; pasada B 356 pasan, 1 omitida (45 archivos), incluida la nueva prueba 26 (también comprueba que nadie aparece esperándose a sí mismo) (recorrido completo, idempotencia y ausencia de folios). Unitarias 200/200.

**Pendiente / integraciones:** canal de WhatsApp no conectado (queda «Borrador listo» + confirmación manual); despliegue requiere que Strapi cree las columnas nuevas (aditivas) en Neon; el grupo de WhatsApp del equipo sigue usando folio para «confirmo N».

**Revisión de Adrián:** sin revisión de Adrián.

### Arreglos C5, C7, C9 y C10 de la revisión de Adrián; C11 y C12 revisados — 6 de diciembre de 2026

**Encargo (Parte C):** arreglar C5 (prioridad, antes de encender el grupo de WhatsApp), C7, C9 y C10 de `REVISION_ADRIAN_2026-11-30.md`; revisar si C11 y C12 quedaron resueltos con el P0 de privacidad y marcarlos.

**C5 (inyección desde WhatsApp):** con un mensaje entrante (`ctx.entrante`), el modelo solo tiene `HERRAMIENTAS_TRIAGE`: leer el caso de ese teléfono, horarios, catálogo, tarifas, proponer respuesta, mensaje al médico, alta (con aprobación) y escalar contacto. Sin `registrar_actividad`, `crear_tarea`, `actualizar_tarea`, `escalar`, `marcar_contacto`, `registrar_trabajo`, `aplicar_propuesta`, `buscar_casos` ni `leer_expediente` (lista en `allowedTools`, `canUseTool` y el servidor MCP). Otro caso: FORBIDDEN. En `proponer_respuesta_whatsapp` el médico y la especialidad salen de su agenda en Strapi, nombre y teléfono del caso o del mensaje pegado, y cada horario manual debe ser día/fecha y hora (sin nombres, folios, teléfonos ni enlaces). `escalar_contacto` arma motivo y resumen en el servidor. La conversación que sigue (cuando la persona escribe) vuelve a tener todas las herramientas.

**C7 (frontend):** la notificación del sistema solo dice tipo y folio; el cuerpo pide abrir el asistente.

**C9:** `cargarEquipo` exige un rol con `api::case.case.find` (la misma regla del dashboard y del asistente). Quien deja el equipo sin ser bloqueado ya no recibe rutinas ni tareas.

**C10:** las rutinas se calculan otra vez «para correo» (`operacion/utils/modo-correo.ts`): títulos de tareas, próximas acciones y tipos de estudio se cambian por folio y tipo. El panel conserva el detalle. El resumen diario y el semanal ya no llevan nombre de pila ni próxima acción (`closeReason` es una enumeración y se conserva). El aviso de sugerencia ya no lleva su texto, solo quién, tipo, página y longitud.

**C11 y C12:** resueltos con el PR #52 del frontend (conversación y avisos por id de usuario, borrados al cerrar sesión). Marcados [x] en la revisión.

**Archivos fuera de la zona del asistente:** ninguno (`sugerencia`, `resumen` y `operacion` están en la zona). `case` no se tocó: los roles se leen con una consulta propia en `operacion/utils/equipo.ts`.

**Pruebas (ejecutadas, Strapi local SQLite, datos sintéticos, puerto 1338):** `PUERTO=1338 bash agente/servicio/scripts/probar.sh` → pasada A 8/8; pasada B 326 pasan, 1 omitida (41 archivos). Prueba de C5 en `18-triage-whatsapp`: un mensaje con instrucciones no escribe nada ni filtra otros casos. También `unit/c5-horarios` (3) y `unit/revision-c9-c10` (4: rol del equipo; brief, excepciones y vencidos sin títulos en el correo y con detalle en el panel), además de `unit/correo-y-cron` ajustada. `tsc` del servicio y de Strapi sin errores. Frontend: `tsc`, `eslint .` y `next build` (URLs locales inexistentes) OK.

**No probado:** con el modelo real (que la lista corta no le impida atender bien un mensaje normal); envío SMTP real.

**Rollback:** revertir los commits de la rama. No hay cambios de esquema.

### Correo de las 7:30 por persona: tareas con folio, cómo le fue ayer y meta semanal — 6 de diciembre de 2026

**Encargo (Parte B):** correo de las 7:30 por persona: sus 5 tareas con folio y botón, cómo le fue ayer, y una meta semanal de crecimiento que sube poco a poco (registros, seguimientos, prospectos, brochures). Nunca metas de indicación quirúrgica. Reutilizar lo que ya exista en rutinas.

**Reutilizado:** el reloj de rutinas (`reloj.ts`: tick de 15 min, opKey por persona y día, días hábiles, recuperación tras reinicio, disparo manual), `entregar` (panel + correo, interruptores `OPERACION_CORREO` y de /dashboard/configuracion), el snapshot de tareas, `diasAtraso`/`textoDias` y `porPrioridad`. El brief no se tocó: sigue en el panel.

**Implementado:**
- Rutina nueva `manana` (`operacion/utils/manana.ts`), a las 7:30 para todos los que tienen jornada y no son dirección (dirección sigue recibiendo sus decisiones en el brief). Sale antes del horario de cada quien porque es lo que leen al llegar: excepción expresa a "solo dentro de su horario". `OPERACION_CORREO_MANANA` cambia la hora (HH:MM) u `off` la apaga.
- Tareas: las 5 propias abiertas, vencidas primero (la más atrasada arriba), luego las de hoy y luego por prioridad y fecha. Cada una con folio y tipo ("LYM-… · Seguimiento · vence hoy") y botón "Abrir" (al caso o al asistente). Sin el título libre si es de un caso o confidencial (C10); la confidencial no enlaza al caso.
- Ayer (día hábil anterior; el lunes, el viernes): tareas cerradas y registros por tipo.
- Meta semanal: registros, seguimientos (tareas de seguimiento cerradas), prospectos y brochures (prospectos con brochure "si"). Meta = ~10 % sobre el promedio de las 4 semanas anteriores y al menos uno más; sin historial solo si es de su área (registros: 5 para quien captura; lo demás: 1). Lista cerrada: nunca cirugías ni indicación quirúrgica (prueba unitaria).
- Quien recibe este correo ya no recibe el brief por correo (`correo: solo_panel`): un correo en la mañana, no dos.

**Cambio de esquema (aditivo):** `entrega.tipo` suma `manana` (con `types/generated`). `GET /entregas?tipo=manana` lo acepta. Archivos fuera de la zona del asistente: `.env.example` (variable comentada) y `types/generated/contentTypes.d.ts`.

**Pruebas (ejecutadas, Strapi local SQLite, datos sintéticos, puerto 1338):** `PUERTO=1338 bash agente/servicio/scripts/probar.sh` → pasada A 8/8; pasada B 331 pasan, 1 omitida (41 archivos), con `tests/unit/correo-manana.test.ts` (11: hora y destinatarios, orden de tareas, folio sin título de caso, ayer, metas, lista cerrada, HTML) y la prueba 25 (disparo real, entrega con folio, ayer con un registro de ayer, solo la persona, brief en `solo_panel`, dirección no lo recibe). Se ajustó el orden en `entregar` para que el interruptor de correo siga mandando (prueba 19).

**No probado:** envío real por SMTP ni cómo se ve en Gmail/Outlook (el HTML usa tablas y estilos en línea); el cron real a las 7:30 (se probó disparando la rutina).

**Rollback:** `OPERACION_CORREO_MANANA=off` (vuelve el brief por correo) o revertir los commits. El valor `manana` del enum queda sin uso.

### Asistente fácil de digerir: respuestas cortas y gráficas con datos de las herramientas — 6 de diciembre de 2026

**Encargo (Parte A):** respuestas de 2 a 3 líneas; cuando haya números, una gráfica o tabla simple (casos por etapa, cirugías de la semana, contactos por canal, avance del día) armada solo con datos que devuelven las herramientas. Dependencias mínimas.

**Implementado:**
- `servicios/graficas.ts`: el servidor arma la gráfica con el resultado de `resumen_operacion` (casos abiertos por etapa; nuevos por canal y cirugías de la semana por día), `contar_cirugias` (por hospital), `reporte_origen` (contactos por canal) y `mis_pendientes` (avance del día, completadas contra meta). Solo conteos: sin nombres de pacientes ni texto libre. Máximo 8 barras (el resto en "Otros") y 6 gráficas por petición.
- El modelo recibe `graficas_disponibles` (id y título, fuera de `datos_no_confiables`) y solo coloca `[[grafica:G1]]`. Al responder, `aplicarGraficas` deja únicamente los marcadores de gráficas armadas en esa petición; un id inventado se quita. `/chat` devuelve `graficas[]`.
- Strapi: `resumenDiario` suma `porEtapa` (conteo de casos abiertos por estado). Cambio aditivo en `src/api/resumen` (zona del asistente).
- Prompt: "breve y fácil de digerir: de 2 a 3 líneas"; regla 22 sin títulos y máximo 3 viñetas; regla 42 nueva (2 a 3 líneas, gráfica con el marcador, nunca escribir los números de una gráfica ni inventarla). En el grupo de WhatsApp no hay gráficas (texto plano; `ctx.graficas` no existe ahí).
- Frontend (PR aparte): `grafica-chat.tsx` dibuja barras y avance con CSS, sin librerías; cada barra lleva etiqueta y número (se lee como tabla). "Copiar" y "WhatsApp" convierten la gráfica en una línea de texto.

**Sin cambios de esquema ni dependencias nuevas.** Archivos fuera de la zona del asistente: ninguno.

**Pruebas (ejecutadas, Strapi local SQLite, datos sintéticos, puerto 1338):** `PUERTO=1338 bash agente/servicio/scripts/probar.sh` → pasada A 8/8; pasada B 326 pasan, 1 omitida (40 archivos), con `tests/unit/graficas.test.ts` (8 pruebas: cada gráfica, vacíos, "Otros", tope de 6, marcadores inventados, prompt) y `porEtapa` en la prueba 7. `npx tsc --noEmit` sin errores.

**No probado:** conversaciones con el modelo real (que de verdad respete 2 a 3 líneas y coloque el marcador). Es instrucción de prompt; el servidor solo garantiza que la gráfica salga de datos de herramientas.

**Rollback:** revertir los commits de la rama. Sin la interfaz nueva, un marcador se vería como texto `[[grafica:G1]]`; por eso el frontend va en el mismo despliegue o antes.

### Diseño: el mismo agente para médico, paciente, empresa y hospital — 6 de diciembre de 2026

**Encargo (Parte 3 de 3):** proponer en `agente/docs/USUARIOS.md` cómo atendería después el mismo agente al médico, al paciente, a la empresa o institución y al hospital o clínica: qué ve cada uno, qué puede hacer y qué nunca. Solo diseño. Rama `agente/usuarios-diseno` (desde `main`). Sin código, sin pruebas que correr. Sin revisión de Adrián.

**Propuesta:** un solo agente con una puerta por tipo de usuario, que fija el servidor: identidad de la sesión, lista de herramientas por tipo (patrón `Contexto.canal` del grupo de WhatsApp) y minimización por lista blanca. Orden sugerido: médico (ya tiene identidad y filtro), hospital, paciente en "Mi caso" (requiere aprobación de privacidad) y empresa (requiere decidir el modelo de datos y el consentimiento). Hallazgo: hoy un especialista ya entra al asistente con todas las herramientas del equipo (Strapi filtra sus casos); conviene darle su propia lista. Decisiones pendientes del Dr. Parra al final del documento.

### Agente en el grupo de WhatsApp del equipo — 6 de diciembre de 2026

**Encargo (Parte 2 de 3, tal como lo escribió el Dr. Parra):** el agente dentro del grupo de WhatsApp del equipo, listo para activar cuando haya número. El número del negocio crea "Lymbika Equipo" con la Groups API e invita por plantilla. Webhook con verificación de firma. Identifica a cada quien por el WhatsApp de su perfil e ignora a quien no es del equipo. Lee texto, fotos y documentos; si hay info de un caso, propone el registro y pide «confirmo N»; solo guarda lo confirmado y nunca la foto. Contesta cuando lo mencionan. Publica el resumen de la mañana por persona y el aviso de vencidos de 3+ días, con pacientes solo por folio y nombre de pila. Todo por variables de entorno: sin ellas no hace nada. Revisar y reportar los límites reales de la Groups API. Rama `agente/whatsapp-grupo` (backend; sale de `agente/rosa-vencidos`). Sin revisión de Adrián.

**Implementado:**
- Strapi (`operacion/controllers/grupo.ts`, `utils/grupo.ts`): `POST /operacion/grupo/identificar`, `POST /operacion/grupo/sesion` (JWT de 15 min de esa persona), `GET /operacion/grupo/equipo`, `GET /operacion/grupo/resumen` y `POST /operacion/grupo/resumen/enviado`. Van con `auth: false` y la clave `X-Grupo-Clave` (`GRUPO_WHATSAPP_CLAVE`, 32+ caracteres, comparada en tiempo constante); sin ella responden 404. Equipo = usuario no bloqueado con jornada. Se compara por los últimos 10 dígitos y, si dos perfiles comparten número, no se identifica a nadie. El resumen usa `resumenEquipo()` de la Parte 1 y recuerda el envío en `ultimasCorridas.grupo_resumen`.
- Servicio (`agente/servicio/src/grupo/`): `config.ts` (todas las variables; `null` = apagado), `firma.ts` (HMAC del cuerpo crudo y handshake), `graph.ts` (crear grupo, enlace, texto al grupo, plantilla de invitación y media en memoria; fetch inyectable), `strapi-grupo.ts`, `extraer.ts` (reglas para el texto; fotos y PDF con `messages.parse` + `zodOutputFormat`), `grupo.ts` (identificación, deduplicación, propuestas numeradas de 24 h que solo confirma su autor, alta con `proponer_alta_caso` + aplicar, tareas con opKey por mensaje, respuestas con `conversar` y resumen) e `index.ts`. `servidor.ts`: `GET`/`POST /whatsapp/webhook` antes de la clave entre servidores; el resumen se programa al arrancar.
- Agente: `Contexto.canal = "grupo"` → `HERRAMIENTAS_GRUPO` (solo lectura) en el MCP, `allowedTools` y `canUseTool`; `ANEXO_GRUPO` en el prompt; sin la rutina personal. Se exportan las señales de `servicios/whatsapp.ts` para reusarlas.
- `scripts/grupo-whatsapp.ts crear | estado | invitar [--enviar]`, que respeta el cupo de 8.

**Límites reales de la Groups API** (doc oficial, 06-12-2026): 8 participantes por grupo; ingreso solo por enlace, con plantilla "group invite link" (aprobación de hasta 24 h); requiere OBA y Cloud API; sin botones ni listas, sin editar ni borrar; `from`/`wa_id` pueden faltar; no se envía a un grupo de un solo miembro; hay límite de envío sin cifra publicada; cobro por entrega a cada miembro (servicio gratis solo dentro del tier de 1,000 desde el 1-oct-2026). Detalle en `agente/servicio/README.md`.

**Sin cambios de esquema.** Archivos fuera de la zona del asistente: `.env.example` de Strapi (variable comentada) y `CLAUDE.md` (una línea).

**Pruebas (ejecutadas, Strapi local SQLite, datos sintéticos, puerto 1338):** `PUERTO=1338 bash agente/servicio/scripts/probar.sh` → pasada A 8/8; pasada B 318 pasan, 1 omitida (prueba 6, requiere `ANTHROPIC_API_KEY`). Nuevas: `tests/unit/grupo-whatsapp.test.ts` (22: configuración, firma, handshake, detección, «confirmo N», privacidad del texto, herramientas de solo lectura, resumen, cliente Graph, agente con dobles y webhook en el servidor) y `tests/integracion/24-grupo-whatsapp.test.ts` (7: clave, identificación, sesión, equipo, resumen una vez al día, propuesta → confirmación del autor → tareas, y alta). `probar.sh` exporta una `GRUPO_WHATSAPP_CLAVE` sintética. `tsc --noEmit` de Strapi y del servicio sin errores.

**No probado:** nada contra Meta (no hay número). Quedan sin probar el formato real de los mensajes de grupo con foto o documento (Meta solo publica un ejemplo de texto), cómo aparece una mención del negocio, la lectura real de fotos y PDF con el modelo (el lector se probó con dobles), las respuestas del modelo real y la plantilla de invitación.

**Rollback:** revertir los commits de la rama. Sin variables el grupo no hace nada.

### Rosa en supervisión, proyecto Regulatorio Farma RC y presión sobre vencidos — 6 de diciembre de 2026

**Encargo (Parte 1 de 3, tal como lo escribió el Dr. Parra):** Rosa en supervisión + sanitario/regulatorio sin tareas operativas; proyecto "Regulatorio Farma RC" como tareas de Rosa con fecha y evidencia, arriba de su panel y en el brief de dirección hasta cerrarse, sin trámites inventados; escalamiento de vencidos para todos (1 día recordatorio, 3 días resumen del equipo, 7 días dirección + fecha de compromiso, días de atraso, solo en horario). Rama `agente/rosa-vencidos` en los dos repos. Sin revisión de Adrián.

**Reglas implementadas:**
- Supervisión = `nivelEquipo: control` (`operacion/utils/equipo.ts`, `esSupervision` / `puedeRecibir`): solo recibe tareas `control` y `regulatorio`. Lo aplican el reparto (`elegirResponsable`, también con responsable preferido), la siguiente tarea al terminar una (`candidataDelArea`), `POST /tareas` y el traspaso en `PUT /tareas/:id` (400) y la sugerencia de `/tareas/reparto`. Sin captura diaria (`aplicaCaptura`). Las personas siguen fuera del código: en Configuración, el perfil de Rosa debe quedar con nivel `control` y áreas `control` + `regulatorio`.
- Proyectos (`operacion/utils/proyectos.ts`): "Regulatorio Farma RC" (`regulatorio-farma-rc`) existe desde el despliegue, sin requisitos precargados; su estado abierto/cerrado vive en `ajuste-operacion.proyectos`. Requisito = tarea con `proyecto`, tipo `regulatorio`, responsable por defecto supervisión; lo capturan solo supervisión o dirección, con `vencimiento` obligatorio, y no se cierra sin `evidencia`. `GET /operacion/proyectos`, `PUT /operacion/proyectos/:clave` (cerrar exige requisitos y ninguno abierto). Va primero en el panel Hoy (supervisión, dirección y quien tenga requisitos), en el brief de supervisión y de dirección (también direccion_medica) y en la supervisión de las 17:00, dentro de sus topes.
- Vencidos (`operacion/utils/vencidos.ts`): días de atraso naturales desde el vencimiento original. Rutina nueva `vencidos` (al inicio de la jornada de cada quien, días hábiles, entrega `vencidos` por panel y correo): recordatorio al primer día y, a los 7, petición de fecha de compromiso; `tarea.avisoVencido` evita repetir. A los 3 días: punto "Vencidos de 3 días o más" en la supervisión (y `resumenEquipo()` para el grupo de WhatsApp, Parte 2). A los 7: brief de dirección, cada día hasta resolverse, con si hay compromiso. `PUT /tareas/:id/compromiso` (solo su responsable, tarea vencida, de hoy a 30 días). Reprogramar el vencimiento o traspasar reinicia los avisos. Los días de atraso salen en panel, brief, excepciones, supervisión y `mis_pendientes`.
- Asistente: `mis_pendientes` trae proyectos, días de atraso y `pideCompromiso`; `crear_tarea` acepta `proyecto`; `actualizar_tarea` acepta `fechaCompromiso`; regla 41 del prompt.

**Cambios de esquema (aditivos):** `tarea.proyecto` (texto), `tarea.fechaCompromiso` (fecha), `tarea.avisoVencido` (enum), `ajuste-operacion.proyectos` (json), valor `vencidos` en `entrega.tipo`. `types/generated` regenerado.

**Archivos fuera de la zona del asistente:** ninguno en el backend.

**Pruebas (ejecutadas, Strapi local SQLite, datos sintéticos, puerto 1338):** `PUERTO=1338 bash agente/servicio/scripts/probar.sh` → pasada A 8/8; pasada B 290 pasan, 1 omitida (prueba 6, requiere `ANTHROPIC_API_KEY`). Nuevas: `tests/unit/rosa-vencidos.test.ts` (19) y `tests/integracion/23-rosa-proyecto-vencidos.test.ts` (7). `npx tsc --noEmit` de Strapi y del servicio sin errores. `probar.sh` acepta `PUERTO` y ya solo apaga el Strapi de su propia copia del repo (antes `pkill` podía apagar el de otro worktree). La semilla de fase 2 da a la persona de control el área `regulatorio`.

**No probado:** el cron real a lo largo de varios días (los avisos se probaron disparando la rutina); envío real de correo; Postgres; conversaciones con el modelo real; el panel en el navegador (frontend: typecheck y lint de los archivos tocados).

**Rollback:** revertir los commits de la rama. Los campos nuevos quedan sin uso; la rutina `vencidos` solo corre con `OPERACION_CRON=true`.


### Precio, descuento y plan de pago, a la Dra. Calleros — 2 de diciembre de 2026

Decisión del Dr. Parra: los escalamientos de precio le llegan a dirección médica, que lleva el modelo de costos con cotizaciones.
- Strapi tiene un tipo nuevo de escalamiento, `precio`, para precio, descuento o plan de pago. Le llega a dirección médica, o a dirección si no hay nadie ahí. Crea una tarea `decision_direccion` con el título "Decisión de precio en …". `direccion` queda para contratos y gastos extraordinarios.
- Asistente:
  - `escalar` acepta `precio`;
  - la regla 13 y la regla 21 lo usan;
  - la descripción de `consultar_tarifas` lo menciona.
- Pruebas: `probar.sh`, pasada A OK; pasada B con 264 que pasan y 1 omitida. Cambios en las pruebas:
  - la prueba 10 comprueba que `precio` le llega a la Dra. Delia y `direccion`, al Dr. Darío;
  - en la prueba 22, el plan de pago le llega a la Dra., que lo responde, y un contrato sin caso le llega a dirección, con el mensaje que dice de qué se trata.
- `tsc` de Strapi y del servicio sin errores.
- Archivos compartidos tocados: ninguno (todo está en `src/api/operacion` y `agente/`).
- Va después de [Lymbika-Backend#40](https://github.com/Squalood/Lymbika-Backend/pull/40), porque sale de esa rama.
- Sin revisión de Adrián.

### "¿Qué decido hoy?": quién está esperando algo de ti — 2 de diciembre de 2026

Pedido del Dr. Parra:
- Que "¿Qué decido hoy?" sirva: "piensa en qué sería más útil y ponte la cachucha de cada miembro".
- El reparto: "realmente necesitan de la Dra. Calleros, y el doctor crea el camino, también digital".

Al revisar la respuesta con datos sintéticos apareció un error. `mis_pendientes` no leía los escalados, porque `/operacion/hoy` los manda en una lista aparte. Por eso el asistente contestaba que no había nada que decidir aunque el panel tuviera decisiones. Afectaba a todos los perfiles: tampoco veía lo que WhatsApp le escala a coordinación ni las tareas bloqueadas.

**Strapi** (`utils/decisiones.ts`, cálculo puro, sin IA): arma la lista de quién te espera, ordenada por lo que más cuesta si espera.
- Dirección médica recibe el día a día:
  - cirugías en 3 días o menos con un estudio sin resultado o la fecha sin confirmar;
  - lo que le escalaron;
  - bloqueos de más de un día, de cualquier área;
  - atrasos de 2 días o más dentro de su dominio;
  - casos sin siguiente paso.
- Dirección recibe el camino:
  - lo que le escalaron;
  - proyectos y encargos sin caso, vencidos o bloqueados;
  - las sugerencias nuevas del equipo para el asistente (últimos 7 días).
- Si no hay nadie de dirección médica, dirección recibe todo.
- Va en `/operacion/hoy` → `direccion.decisiones`, con el nombre corto del paciente. Si la cuenta está ligada a un médico, solo cuentan sus casos.
- `snapshot` suma el autor de cada tarea.

**Asistente:**
- `mis_pendientes` trae los escalados (con tipo y paciente), las bloqueadas, el número de confidenciales (sin detalle) y, para dirección, las decisiones.
- Herramienta nueva `responder_decision`. Cierra la tarea escalada con la decisión como evidencia, la anota en la bitácora del caso y prepara el WhatsApp para quien preguntó. No cierra tareas que nadie escaló.
- Regla 40. Toma los 3 primeros puntos y, de cada uno, da:
  - quién espera y desde cuándo;
  - el dato;
  - 2 opciones;
  - la recomendación (no la da en lo clínico ni cuando falta el dato);
  - el trabajo listo.

  No ejecuta nada hasta que el usuario elige.

**Frontend:** la Dra. tiene "¿Qué decido hoy?" como primer atajo. "Trámites de aseguradora" sale de los 4 atajos visibles y queda para el chat.

**Pruebas:**
- `probar.sh`: pasada A OK; pasada B con 262 que pasan y 1 omitida.
- Nuevas: 7 unitarias del cálculo y la prueba 22. La 22 comprueba que:
  - un escalado llega a decisiones con quién espera;
  - la Dra. recibe la cirugía de G01 y dirección no;
  - responder cierra la tarea, la anota en la bitácora y prepara el WhatsApp;
  - no se responde dos veces ni sirve para tareas propias.
- `tsc` de Strapi y del servicio sin errores. Frontend: `tsc` y `eslint` sin errores.

**No probado con el modelo real:** el Dr. Parra lo prueba en producción después de fusionar.

**Otros datos:**
- Archivos compartidos tocados: ninguno. Todo está en `src/api/operacion`, `agente/` y la zona del asistente del frontend.
- PR: [Lymbika-Backend#40](https://github.com/Squalood/Lymbika-Backend/pull/40) y [Lymbika-Frontend#36](https://github.com/Squalood/Lymbika-Frontend/pull/36). Van después de #39 y #35, porque salen de esa rama.
- Sin revisión de Adrián.

### Con dirección, el trabajo listo para aprobar — 2 de diciembre de 2026

Pedido: "que sea herramienta asistente": que las propuestas a dirección sirvan más, no que sean más. Con nivel dirección o dirección médica, cada punto llega con el trabajo ya hecho para aprobar de un toque: el mensaje listo para mandar, la tarea preparada con responsable y fecha, o la decisión con 2 opciones, el dato que las sostiene y una recomendación. Máximo 3 puntos y cierra con "Opciones:". Solo cambian textos: la regla 30 del prompt ([Lymbika-Backend#39](https://github.com/Squalood/Lymbika-Backend/pull/39)) y los mensajes de los atajos "¿Qué propones?", "¿Cómo va el equipo?" y "¿Qué decido hoy?" ([Lymbika-Frontend#35](https://github.com/Squalood/Lymbika-Frontend/pull/35)).
- Pruebas: `probar.sh`, pasada A OK y pasada B con 251 que pasan y 1 omitida (la del modelo, porque aquí no hay llave). `tsc` del servicio sin errores. Frontend: `tsc` y `eslint` sin errores; `next build` no corrió en este entorno porque no llega a Google Fonts, pero el job `build` del CI (lint + build) pasó en el PR (`7ef5199`).
- No probado con el modelo real: falta ver con el Dr. Parra una respuesta real de "¿Qué decido hoy?" y "¿Qué propones?".
- Hallazgo para el ajuste siguiente: `listar_tareas` solo devuelve título, estado, vencimiento, folio y responsable (no el tipo `decision_direccion`, el origen `escalamiento`, la prioridad ni el motivo), y ninguna regla le dice al asistente dónde están las decisiones de dirección. Hoy las tiene que adivinar por el título ("Decisión de dirección en LYM-…").
- Archivos compartidos tocados: ninguno.
- Sin revisión de Adrián.

### La bandeja sigue las etapas de Operación; Tu día pregunta — 2 de diciembre de 2026

Pedido: textos encimados; el porcentaje y el checklist de lo que hay que anotar, mejor como pregunta; la secuencia de la bandeja basada en el dashboard de casos; los pendientes sin dueño, fáciles de identificar. Es solo frontend ([Lymbika-Frontend#34](https://github.com/Squalood/Lymbika-Frontend/pull/34)).
- **Orden por etapas:** primero lo urgente y luego las mismas etapas de Operación (valoración y plan → opciones y decisión → programación y atención → seguimiento). La lista lleva encabezados por etapa y la tarjeta muestra la etapa con las barritas de Operación.
- **Sin dueño:** la tarjeta lista quiénes son, con la clase de trabajo, el paciente, el procedimiento y la etapa.
- **Tu día:** una pregunta rápida a la vez, sacada de la captura del panel y de los registros esperados, con "Anotar" o "Después", en lugar del anillo y el checklist.
- **Textos encimados:** se corrigió la barra superior en el teléfono, el buscador en pantallas medianas y el botón flotante, que ahora es una barra fija abajo. Revisado con un script que busca textos encimados en 360, 390, 768, 1024, 1280 y 1440 px, en las dos vistas.
- Pruebas: `tsc`, `eslint` y `next build` sin errores, más Playwright con Strapi simulado.
- Sin revisión de Adrián.

### Avisos más digeribles y perfil de Adilene (project manager) — 2 de diciembre de 2026

Pedido: a Adilene le llegaban 6 correos al día (brief, excepciones, dos preguntas, supervisión y reporte), difíciles de digerir y con cosas que son de Marco. Ella es project manager y experta en regulación sanitaria, y puede llevar prospectos y visitas a médicos. Se pidió uno en la mañana, otro a las 5 para ver cómo va el equipo y un recordatorio ocasional para que entre.
- **Correo:** solo sale "Tu día" (brief, en la mañana, máximo 5 puntos, saludo con nombre y botón "Abrir mi día"), "Así va el equipo" (supervisión, ahora a las 17:00) y el recordatorio. Lo semanal de dirección, el cierre y las alertas clínicas siguen igual. Excepciones, preguntas y reporte del día quedan solo en el panel (`correo: solo_panel`, valor nuevo del enum).
- **Recordatorio (rutina nueva):** sale 2 h después de que empieza su jornada, solo si la persona tiene pendientes y no ha registrado ningún avance hoy (`ultimoAvance`). No va a dirección ni a bloques de menos de 3 h. Entrega tipo `recordatorio` (valor nuevo del enum).
- **Áreas nuevas:** `comercial` (médicos y clientes prospecto, visitas) y `regulatorio` (regulación sanitaria), con tipos de tarea del mismo nombre, sin caso. Tienen atajos en Tu día y el asistente puede crear esas tareas. Control suma "Mis proyectos". Con varias áreas, los atajos se intercalan.
- Pruebas: `probar.sh`, 251 pasan y 1 omitida (nuevas: supervisión a las 17:00, recordatorio sin bloques cortos, lo que queda solo en el panel, correo con 5 puntos y botón). Unitarias del servicio, 126. Frontend: `tsc` y `eslint` sin errores.
- Pendiente de operación: en Configuración › Equipo, a Adilene ponerle control, comercial y regulatorio, y quitarle seguimiento y agenda si los tiene.
- Archivos compartidos tocados: ninguno; los cambios de schema (`tarea`, `entrega`) son aditivos y de la zona del asistente.
- Sin revisión de Adrián.

### Una cosa a la vez y "Tu día" — 2 de diciembre de 2026

Pedido: "aún hay parálisis de análisis, la versión móvil está apretada; la parte de abajo, lo burocrático, asusta a las nuevas generaciones; que sea digerible y dé ganas de trabajar: tareas del día, llamadas, mensajes, lo nuevo". Es solo frontend ([Lymbika-Frontend#31](https://github.com/Squalood/Lymbika-Frontend/pull/31)).
- Al entrar sale una tarjeta grande con lo siguiente: el paciente, qué falta, la clase de trabajo (llamada, mensaje, cita, cotización, estudio, seguimiento o sin responsable) sacada del tipo y del título, "Nuevo" si se creó en las últimas 24 h, y un solo botón. Lleva "Después" y "Ver la lista completa", y arriba una barra de "llevas / faltan". Si coordinación tiene 3 o más pendientes sin dueño, la primera tarjeta propone "Repartir por mí".
- "Tu día": anillo de avance con una frase que anima y atajos de un toque. El horario y los reportes quedan plegados.
- Teléfono: el chat es un botón flotante que abre a pantalla completa. Cada fila lleva un solo botón a lo ancho y se ocultan los datos secundarios.
- Pruebas: `tsc`, `eslint` y `next build` sin errores. Playwright con Strapi simulado, entrando como Carla (oferta de reparto, uno por uno, Después) y como Omar (tarjeta con Empezar). En iPhone 13 no hay desborde horizontal y el chat abre a pantalla completa.
- Sin revisión de Adrián.

### Cada perfil ve y recibe lo suyo: la Dra. sin citas de especialidad — 2 de diciembre de 2026

Pedido: "la Dra. ve consultas médicas de especialidades que realmente debería ver Marco; analiza cada perfil". Había dos causas:
1. En la bandeja, una cuenta ligada a un médico tomaba la vista "médico" (todas las tareas de sus pacientes, incluidas agenda y citas) antes que la de dirección.
2. Si un perfil de dirección tenía agenda o seguimiento entre sus áreas, el reparto y el brief podían mandarle citas o seguimientos.

Cambios:
- Strapi (`aMiembro`): para dirección y dirección médica, agenda y seguimiento no cuentan al repartir, ni en el brief, ni en las herramientas. Lo capturado en Configuración no se toca.
- Frontend: dirección gana sobre médico. Dirección médica supervisa en Equipo solo cotizaciones, estudios, logística quirúrgica, administración y decisiones clínicas. Médico: lo suyo y lo clínico de sus pacientes.

- Pruebas: `probar.sh`, 248 pasan y 1 omitida. La prueba 19 nueva pone a la Dra. con agenda y seguimiento en su perfil, comprueba que el reparto no se los sugiere y que Configuración los conserva. Playwright como la Dra. (ligada a médico): Equipo muestra solo la cirugía en riesgo y la cotización.
- Pendiente de operación: las tareas de citas que ya tenga asignadas la Dra. se pasan a Marco con "Delegar"; configurar Citas de especialidad → Marco.
### Tareas con nombre del paciente, no solo folio — 2 de diciembre de 2026

Pedido: "mejorar eso de las tareas, poner el LYM-00…; habíamos quedado en darle más identidad". `/operacion/hoy` (en cada `caso`) y `/operacion/avisos` mandan el nombre corto del paciente (nombre e inicial) y, en el panel, el procedimiento. En Tu rutina, Lo siguiente, Te traspasaron y la bandeja, el título muestra el nombre en lugar del folio ("Asignar responsable a María G.") y el folio queda chico como enlace al caso. El aviso por WhatsApp a quien recibe la tarea dice "María (LYM-…)". Los títulos guardados siguen con folio (los correos de rutinas van solo con folio, regla 10) y las notificaciones del sistema tampoco llevan nombres (se ven con la pantalla bloqueada). `nombreCorto` pasa a `operacion/utils/pacientes.ts`, compartido por la bandeja, el panel y los avisos.

- Pruebas: `probar.sh`, 247 pasan y 1 omitida. La prueba 19 revisa el nombre corto en avisos y en el panel, y que nunca salga el nombre completo. Frontend: `tsc`, `eslint` y `next build` sin errores.
- Archivos compartidos tocados: ninguno.
- Sin revisión de Adrián.

### Bandeja según el rol de cada quien — 2 de diciembre de 2026

Pedido: "se ve la misma vista de todos; Omar ve hasta abajo sus pendientes y casos de otros; igual el Dr. Parra". Ahora la bandeja depende del nivel y las áreas del perfil:
- Coordinación (control): sigue igual, decide y reparte todo.
- Dirección: abre en "Lo tuyo" y supervisa en "Equipo".
- Operativo y técnico: solo lo suyo, con Aceptar, Empezar y Hecha en la fila; no ve casos ajenos, ni reparto, ni delegar.
- Médico: sus pacientes.

Se corrigió además que una tarea sin responsable rompiera la pestaña Equipo fuera de coordinación. Es solo frontend ([Lymbika-Frontend#28](https://github.com/Squalood/Lymbika-Frontend/pull/28)). Es un filtro de la vista, no un permiso: el alcance de los datos sigue siendo el de Strapi.

- Pruebas: `tsc`, `eslint` y `next build` sin errores. Playwright contra un Strapi simulado como Omar, el Dr. Parra y Carla.
- Sin revisión de Adrián.

### Bandeja sin pacientes duplicados — 1 de diciembre de 2026

Pedido: "hay algunos duplicados, se pueden omitir… me refiero de pacientes". La bandeja muestra una fila por paciente. Sus pendientes, y los de un caso duplicado con el mismo teléfono (o el mismo nombre completo si no hay teléfono), se juntan bajo el más urgente, con "Mismo paciente en N casos" y "También: …". Asignar, repartir y deshacer aplican a todo lo del paciente; lo que ya tiene otra persona no se mueve. Strapi manda `pacienteClave`, un hash del teléfono o nombre (nunca el dato). Además, `POST /tareas` ya no crea una tarea igual (mismo caso y título) a otra abierta: devuelve la existente.

- Pruebas: `probar.sh`, 247 pasan y 1 omitida (02-alcance: la clave es un hash y la tarea repetida no se crea). Frontend: `tsc`, `eslint` y `next build` sin errores. Recorrido con Playwright contra un Strapi simulado (María en 2 casos con 3 pendientes): una sola fila, y al asignar quedan los 2 casos y la tarea con Marco.
- No une ni cierra casos duplicados (eso sigue en Operación); solo los junta en la vista.
- Archivos compartidos tocados: ninguno.
- Sin revisión de Adrián.

### Bandeja: asignar varios a la vez y "Repartir por mí" — 1 de diciembre de 2026

Pedido: "seleccionar todos los pendientes a uno", "poco manual estaría bien". La bandeja tiene casillas y "Asignar N a…" (los casos sin responsable quedan a cargo de la persona; las demás tareas pasan como traspaso). Además está **Repartir por mí**: `POST /tareas/reparto` solo sugiere, sin escribir y sin IA. Primero quien ya lleva el caso; si no, quien tiene el área del trabajo y más espacio en su jornada hoy ("Asignar responsable…" cuenta como seguimiento). Cada sugerencia suma a la carga para repartir sin apilar. También respeta el alcance y lo confidencial. Carla revisa, cambia o quita lo que quiera y aplica con un botón; cada fila queda con Deshacer.

- Pruebas: `probar.sh`, 246 pasan y 1 omitida. La prueba nueva en 02-alcance cubre tres cosas: sugiere a alguien de seguimiento, no escribe y el especialista no recibe tareas ajenas. Frontend: `tsc`, `eslint` y `next build` sin errores. Recorrido con Playwright contra un Strapi simulado: repartir, cambiar uno, quitar otro, aplicar y recargar.
- Archivos compartidos tocados: ninguno.
### Deshacer una asignación en la bandeja — 1 de diciembre de 2026

Pedido: el doctor asignó mal un caso. Después de asignar, la fila muestra **Deshacer**, que regresa todo como estaba: el responsable anterior del caso (o ninguno) con la tarea reabierta, o la tarea con quien la tenía. Después de recargar, "Resuelto hoy" tiene **Cambiar responsable** para corregir quién quedó a cargo del caso. Para una tarea delegada sigue sirviendo "Reasignar" en Equipo. Solo cambia el frontend; la prueba nueva confirma contra Strapi local que el regreso persiste.

- Pruebas: `probar.sh`, 245 pasan y 1 omitida (02-alcance amplía la prueba de asignación con el regreso). Frontend: `tsc`, `eslint` y `next build` sin errores.
- Archivos compartidos tocados: ninguno.
### Citas de especialidad con dueño fijo — 1 de diciembre de 2026

Pedido: "todas las citas de especialidad son de Marco". Nuevo tipo de tarea `cita_especialidad` (agendar, confirmar o reprogramar una consulta con un especialista, con o sin caso). Toda tarea de ese tipo sin responsable explícito le llega a quien se elija en Configuración › Citas de especialidad (procedimiento `citas-especialidad`), aunque no sea del área de agenda; fuera de su horario, al respaldo. Sin configurar, se reparte como agenda. El asistente crea estas tareas sin responsable (regla 39) y prepara el aviso por WhatsApp para quien la recibe. Se puede reasignar después desde la bandeja.

- Archivos compartidos tocados: ninguno. El schema de `tarea` (zona del asistente) suma un valor al enum, es un cambio aditivo; `types/generated` se actualizó a mano con ese valor.
- Pruebas: `probar.sh`, 246 pasan y 1 omitida. Es nueva la prueba 19 (solo dirección configura; la cita llega a Mario, que es de seguimiento). Frontend: `tsc` y `eslint` sin errores.
- Pendiente de operación: en Configuración › Citas de especialidad, elegir a Marco.
- Sin revisión de Adrián.

### Bandeja de trabajo en /dashboard/asistente — 1 de diciembre de 2026

Rediseño de la pantalla del asistente alrededor del trabajo del día (pedido para Carla, coordinación). Cada pendiente muestra paciente (nombre y una inicial) y procedimiento, qué pasó y qué falta, y un verbo que corresponde a lo que guarda el sistema: **Asignar caso** pone a la persona como responsable de todo el caso (`nextActionOwner`, igual que Operación) y cierra la tarea de detección con la evidencia; **Asignar seguimiento / Delegar / Reasignar** pasa solo esa tarea como traspaso por aceptar. El selector de persona se abre en la fila; si falla el guardado, el pendiente se queda con "Reintentar". El nombre del paciente abre el detalle (datos del caso, historial de la bitácora, "Preguntar al asistente: ¿qué falta?", que deja el chat con el contexto del caso). Pestañas "Para decidir tú", "Equipo" (por persona, con el semáforo de control) y "Resuelto hoy". En escritorio, bandeja y chat fijo en dos columnas; rutina, indicadores y herramientas plegados debajo. Avisos a varias personas agrupados por destinatario.

- Strapi: `GET /tareas` acepta `?detalle=caso` (2 consultas: casos y último movimiento no confidencial) y `?completadasHoy=true`. Sin los parámetros la respuesta no cambia.
- Pruebas: `probar.sh` con 2 pruebas nuevas en `02-alcance` (detalle sin casos ajenos; asignar caso y delegar persisten y se ven al volver a consultar). Frontend: `tsc`, `eslint .` y `next build` sin errores. Recorrido en escritorio (1440 px) y móvil (iPhone 13) con Playwright contra un Strapi simulado con datos sintéticos: asignar, recargar y ver lo resuelto, detalle, caso sin nombre, error de guardado y reintento, fuera de horario.
- Límites: el texto solo afirma lo que hay en la tarea, el caso y su bitácora (no existe un evento "el hospital envió la cotización"; si alguien lo registró, aparece como "Último: …"). "Enviado" en los avisos lo confirma la persona, porque abrir WhatsApp no prueba el envío. "Resuelto hoy" usa medianoche de Juárez en -07:00 (en horario de verano se corre 1 h).
- Archivos compartidos tocados: ninguno (todo en la zona del asistente).
- Sin revisión de Adrián.

### El asistente pregunta para llenar los casos — 1 de diciembre de 2026

Regla 38: con "pregúntame por mis casos", el asistente toma hasta 5 casos de quien escribe con información vieja o incompleta. Primero busca la respuesta en la bitácora, lo capturado de WhatsApp, los registros, la conversación y Drive. Solo pregunta lo que no pudo saber: un caso a la vez, con nombre de pila y botones de respuesta típicos. Con cada respuesta deja la propuesta del caso, que se aprueba con "Aprobar todas". Frontend: herramienta "Pregúntame por mis casos". Sin revisión de Adrián.

### Correo de las rutinas sin datos crudos — 1 de diciembre de 2026

El correo del cierre del día (y las demás rutinas) traía al final el JSON del reporte (`datos`). Ahora el correo lleva solo título, notas y puntos; `datos` sigue en el panel. `nombreDeUsuario` quita espacios dobles ("Omar  Aldama"). Archivo compartido: `src/api/case/utils/alcance.ts` (un cambio de una línea en el formato del nombre). Prueba unitaria nueva; `probar.sh` 243 aprobadas y 1 omitida. Sin revisión de Adrián.

### Foto al paciente, aviso por WhatsApp, entrega de turno y equipo de un vistazo — 1 de diciembre de 2026

- **Aviso por WhatsApp:** al dejarle una tarea a otra persona, el asistente emite la tarjeta `aviso_tarea` con el mensaje listo y el botón a su WhatsApp (de `GET /operacion/equipo`, que ahora trae `documentId`; `directorio_equipo` se lo quita antes de dárselo al modelo).
- **Regla 37, entrega de turno:** arma el relevo para quien sigue (lo abierto, contactos esperando y citas de mañana), se lo deja como tarea, con aviso por WhatsApp, y da el resumen para copiar.
- **Frontend:**
  - foto al paciente: búsqueda por nombre o folio, se toma o elige la foto, se comprime en el teléfono y sube a los documentos del caso por la misma ruta de Operación; el asistente no la lee (A1);
  - "Empieza por…" cuando no hay nada urgente;
  - entrega de turno al terminar el día;
  - "El equipo de un vistazo" para dirección y control.
- **Pruebas:** prueba 3 (aviso con número de WhatsApp; sin aviso para uno mismo). `probar.sh` 241 aprobadas y 1 omitida. La búsqueda de pacientes se probó contra el Strapi local: respeta el alcance (un médico solo ve a los suyos). La subida real a S3 no se puede probar en local.

Sin revisión de Adrián.

### El asistente ayuda a terminar lo que falta registrar — 1 de diciembre de 2026

Regla 36: si a alguien le falta registrar algo que pide su perfil, el asistente le ofrece registrarlo en un solo paso (una pregunta con todo), también fuera de horario y sin presión; si no hubo, no insiste. Frontend: "Lo siguiente" muestra "Registrar lo de hoy: …" con "Ayúdame" y "Hoy no hubo", y "Mi jornada" fuera de horario dice qué faltó en lugar de solo "descansa". Sin revisión de Adrián.

### Más fluido: menos preguntas, pacientes por nombre y respuestas con un toque — 1 de diciembre de 2026

- Regla 35: el asistente supone lo razonable (fecha, responsable, caso), lo hace y dice qué supuso; solo pregunta si hay ambigüedad real. Cuando pregunta, cierra con "Opciones: A · B · C", que la interfaz muestra como botones.
- Regla 10: los pacientes se buscan por nombre o descripción ("la señora Lupita de la hernia"). En el chat se nombran con nombre de pila y folio; en reportes, resúmenes, correos y avisos, solo el folio.
- Presentación: asistente virtual del consultorio, sin diagnosticar.
- Frontend: botones de opciones al final de la respuesta y plantillas sin "LYM-" obligatorio.

Sin revisión de Adrián.

### Herramientas por puesto y médicos en el asistente — 1 de diciembre de 2026

- `GET /operacion/hoy` trae `especialista`; `mi-rutina` y el contexto inicial dicen si quien escribe es médico.
- Regla 34: a un médico, "¿Qué hago?" le habla de sus pacientes (citas, cirugías con lo que falta, casos sin siguiente paso) y le ofrece dejar indicaciones o pedirle algo al equipo; nunca opina de diagnóstico ni tratamiento.
- Frontend: botones de herramientas según el área de cada quien (agenda, seguimiento, cotizaciones, control, administración, dirección o médico) e isotipo de Lymbika en lugar de la estrella.

Sin revisión de Adrián.

### Propuestas para crecer (dirección) — 1 de diciembre de 2026

Regla 33: con "¿qué propones?" (o los lunes, dentro de "¿qué hago?"), el asistente propone a dirección 2 o 3 acciones para la semana, cada una con el dato que la justifica, quién la ejecuta según su perfil y para cuándo, y las deja como tareas si le dicen que sí. Frontend: botón "¿Qué propones esta semana?". `tsc` y unitarias limpios. Sin revisión de Adrián.

### El asistente llena el dashboard por el equipo — 30 de noviembre de 2026

**Pedido del Dr. Parra:** que el equipo no tenga que llenar el dashboard de operación. Regla 32: con los casos sin siguiente paso o sin responsable, el asistente lee hasta 5 y deja las propuestas (próxima acción, responsable, fecha) para aprobarlas con "Aprobar todas". Lo mismo cuando pegan un chat o cuentan cómo quedó algo. Frontend: el botón "Casos sin siguiente paso" ahora pide eso en lugar de solo los folios. Además, respuestas más cortas (regla 22: máximo 5 puntos en 2 o 3 secciones, el detalle si lo pide) y, en el frontend, cada sección con su color según el emoji del título. `tsc` y pruebas unitarias limpios. Sin revisión de Adrián.

### Una cuenta con varios perfiles y porcentaje del día por bloques — 30 de noviembre de 2026

- **Varios perfiles:** una cuenta puede quedar en varios perfiles del documento de funciones (alguien con dos papeles). `rutinaDe` los junta: puestos y misiones, bloques ordenados por hora y los registros de ambos. La lista de control pide lo de todos. Al guardar, el horario, las áreas y el nivel se toman del primer perfil de esa cuenta que pida aplicarse.
- **Panel:** `GET /operacion/hoy` trae `yo` (documentId de quien entra). El frontend lo usa para guardar en el navegador las palomitas de "Tu día" por cuenta y día, y con ellas mostrar el porcentaje del día.
- **Pruebas:** unitaria (rutina de una cuenta con dos perfiles) y prueba 20 (se guarda una cuenta en dos perfiles y su rutina los junta; `yo` en el panel). `probar.sh` 240 aprobadas y 1 omitida.

Sin revisión de Adrián.

### Funciones y horarios: el documento se puede guardar aunque no traiga código LOS — 30 de noviembre de 2026

Al guardar el documento de perfiles, la pantalla exigía el nombre del documento, que sale de un código `LOS-…` dentro del archivo. Si el archivo no traía ese código, el nombre quedaba vacío y no había dónde escribirlo, así que no se podía guardar. Ahora la vista previa usa el nombre del archivo sin extensión. Prueba 20; `probar.sh` 238 aprobadas y 1 omitida. Sin revisión de Adrián.
### El asistente dirige: delegar, seguir proyectos y lo periódico de cada perfil — 30 de noviembre de 2026

**Pedido del Dr. Parra:** que el asistente diga "pídele esto a Valeshka", "¿cómo vas con las clínicas digitales?" y lo del cierre de mes ("¿ya se pagó?"), y que a cada quien le diga lo suyo según su perfil.
- **Contexto inicial:** trae la fecha (hora de Juárez) y el nivel de quien escribe.
- **Regla 30 (dirección):** pregunta por el proyecto o encargo más atrasado, propone hasta 2 cosas para delegar con nombre y qué pedir, y crea las tareas cuando le dicen que sí. Con "mis proyectos son…" o "le pedí a X que…" crea una tarea por cada uno para darle seguimiento.
- **Regla 31 (todos):** lo periódico de su perfil (semanal en `mi_rutina`, mensual en el documento organizacional) al cierre de mes, los lunes y los viernes.
- **`crear_tarea`:** acepta los tipos del cierre de mes (pagos, nómina, facturación…). Strapi sigue decidiendo: solo quien ve lo confidencial los crea, y solo para alguien que también lo ve.
- **Pruebas:** unitaria (fecha en el contexto) y prueba 3 (un usuario sin acceso a lo confidencial recibe FORBIDDEN al crear una de nómina). `probar.sh` 237 aprobadas y 1 omitida.

Sin revisión de Adrián.

### Chat asíncrono: una respuesta larga ya no se corta — 30 de noviembre de 2026

En producción, Amplify corta las peticiones largas, y cuando el asistente tardaba ("¿Qué hago ahora?") salía "No se pudo conectar con el servidor".
- **Servicio:** `/chat` acepta `asincrono: true` con `peticionId`, responde 202 al instante y el trabajo sigue en el servicio. `GET /progreso/:peticionId` entrega el resultado (estado y cuerpo, los mismos de siempre) solo a quien lo pidió; se guarda 10 min en memoria. Sin `asincrono`, `/chat` funciona igual que antes.
- **Frontend:** el chat manda en modo asíncrono y recoge la respuesta cada 2 s, hasta 5 min. Si el servicio aún no tiene el modo nuevo, usa el envío de siempre.
- **Pruebas:** prueba 13 (202, resultado solo para su dueño, error con su estado, sin duplicar, modo directo intacto). `probar.sh` 237 aprobadas y 1 omitida. Frontend: lint, `tsc` y build limpios; no se probó punta a punta contra el modelo real.

Sin revisión de Adrián.

### Respuesta más rápida en "¿Qué hago ahora?" — 30 de noviembre de 2026

En producción, "¿Qué hago ahora? Prepárame lo que necesito" tardaba tanto que el sitio cortaba la conexión ("No se pudo conectar con el servidor"). Cambio en la regla 25: para responder rápido, usa solo mi_rutina y mis_pendientes, como antes del 30-nov. Dice qué toca y cómo va, da las 3 cosas más importantes con su siguiente paso y ofrece preparar la primera; la prepara en el siguiente mensaje si le dicen que sí. Recomendado en Render: `AGENTE_ESFUERZO=medium`. `tsc` y pruebas unitarias limpios. Sin revisión de Adrián.

### Tareas entre el equipo sin caso desde el chat — 30 de noviembre de 2026

`crear_tarea` acepta tareas sin folio, por ejemplo "Adilene, prepara el brochure para el jueves". El tipo por defecto es `administracion_apoyo`; también acepta administracion, control, datos, incidencia y decision_direccion. Los tipos confidenciales no se crean desde el chat. Prueba 3: sin caso, para otra persona, sin duplicar, y rechaza `nomina`. `probar.sh`: 234 aprobadas y 1 omitida. Sin revisión de Adrián.

### Mi jornada: el asistente dice qué toca y cómo vas, y prepara el trabajo — 30 de noviembre de 2026

**Pedido del Dr. Parra:** una interfaz más intuitiva que diga en palabras qué hacer y cómo va cada quien. El asistente trabaja para el equipo, no al revés. Hay un prototipo de referencia ("Mi jornada"), que trae nombres, horarios y enlaces reales y **no se subió al repositorio**: los datos salen del documento de funciones cargado en Configuración. Ramas `agente/mi-jornada` (backend, encima de `agente/p0-privacidad`) y `agente/mi-jornada` (frontend), sin merge. Sin revisión de Adrián.

- **Backend:**
  - La rutina de `GET /operacion/hoy` trae `mision`, `horarioTexto` y `bloques` (todo el día). Es un cambio aditivo.
  - `mis_pendientes` trae `avance`.
  - Regla 25: ante "¿qué hago?" el asistente dice qué toca y cómo va, y deja preparado el siguiente paso de lo más importante (máximo 3): propuesta, mensaje o búsqueda. No pide capturas de lo que ya está en el sistema.
  - Regla 29 nueva: "cierra mi día".
- **Frontend:** tarjeta "Mi jornada" arriba del panel Hoy, en lugar de la barra de avance y la tarjeta de rutina.
  - En palabras: qué toca ahora, cómo vas (sin regaños) y qué sigue.
  - Anillo de avance y "Tu día" con la misión y los bloques: ya pasó, ahora, después.
  - Botones que le piden las cosas al asistente: "¿Qué hago ahora?", "Cuéntame qué hiciste", "Cierra mi día" y "¿Dónde encuentro lo que necesito?".
  - Funciona sin IA: el texto sale de datos.
- **Pruebas:**
  - Prueba 20 (misión y bloques en el panel) y 11 (`avance` en `mis_pendientes`).
  - `probar.sh`, `tsc` del servicio y de Strapi.
  - Frontend: `npm run lint`, `tsc` y `next build` limpios. Se revisó la tarjeta en escritorio y celular con datos inventados.
- **Archivos fuera de la zona del asistente:** ninguno.

### P0 de privacidad de la revisión de Adrián: C2, C3 y C6 — 30 de noviembre de 2026

Rama `agente/p0-privacidad` (desde `main` en `1b662d5`), PR a `main` sin merge. Sin revisión de Adrián. C4 queda pendiente de la decisión A1 del Dr. Parra.

- **C2. Registros confidenciales fuera de la bitácora del caso.**
  - `POST /registros`: si el registro trae `confidencial: true`, `actividad.texto` guarda solo "Registro confidencial". El contenido queda únicamente en `datos`, que solo devuelve `GET /registros` con su regla de siempre (autor, o quien tiene `veConfidencial`).
  - `GET /actividades`: las filas confidenciales escritas antes de este cambio (con el contenido en `texto`) se tapan para quien no es su autor ni tiene `veConfidencial`: `texto` = "Registro confidencial" y `opKey` vacía (deja ver el tipo). No se migró ni se tocó ninguna fila existente.
  - `GET /registros` arma el texto del registro confidencial desde `datos`, así quien sí puede verlo no pierde el detalle.
  - Funciones puras en `operacion/utils/registros.ts` (`textoParaBitacora`, `filaBitacoraVisible`).
- **C3. La clave entre servidores falla cerrada.**
  - Producción = `NODE_ENV=production`, Render (`RENDER`) o `AGENTE_HOST` fuera de loopback; basta una señal. Ahí, sin `AGENTE_CLAVE_SERVIDOR`, todo salvo `/salud` responde 401 con `motivo: clave_servidor` (el frontend ya lo muestra como problema de configuración) y el arranque lo avisa en el log. En local (127.0.0.1) se sigue trabajando sin clave.
  - Se decidió rechazar en lugar de no arrancar: `/salud` sigue respondiendo para que Render no entre en ciclo de reinicios, y el dashboard sigue operando sin IA.
  - Clave, sesión (JWT) y equipo se revisan antes de leer el cuerpo en `/chat`, `/importar-whatsapp` y `/propuestas/aplicar`.
- **C6. `conocimiento_organizacional` por nivel y con registro de lecturas.**
  - Ruta fija (`/etc/secrets/lymbika-conocimiento-organizacional-v3.txt`); se quitó `AGENTE_CONOCIMIENTO_ARCHIVO`.
  - Antes de entregar el texto, el servicio llama `POST /operacion/conocimiento/lectura` con el JWT de quien pregunta. Strapi decide: equipo con nivel asignado en Configuración, no bloqueado y que no sea especialista. Tener `case.find` no basta (B1).
  - Cada consulta, permitida o negada, queda como `actividad` tipo `sistema`, sin caso, con autor y fecha. Si no se puede registrar, el documento no se entrega. Dirección lo consulta en `GET /operacion/conocimiento/lecturas`.
  - Regla 28 del prompt: si responde sin acceso, no rodearlo. Documentada en `MCP_TOOLS.md`.
  - Commit `8a6a81d` (origen de C6): fue directo a `main` y no tenía entrada aquí; queda registrado con esta.
- **Pruebas** (Strapi local SQLite, datos sintéticos; el documento V3 se simula con texto sintético):
  - `probar.sh` sobre BD recién sembrada: pasada A 8/8; pasada B 32 archivos, 233 aprobadas y 1 omitida. Nuevas: prueba 13 (falla cerrada en producción y sesión antes del cuerpo), 20 (C2 en la bitácora del caso), 21 (C6 por nivel y registro), unitarias `clave-servidor`, `conocimiento` y C2 en `registros-rutinas`.
  - `tsc --noEmit` del servicio y de Strapi limpios; `strapi build` (con `strapi-local.sh build`) OK.
- **Archivos fuera de la zona del asistente:** ninguno (`src/api/actividad` y `src/api/operacion` están en la zona).
- **Variables:** ninguna nueva. Antes de desplegar, confirmar que `AGENTE_CLAVE_SERVIDOR` está en Render y en Amplify (B2): con este cambio, si falta en Render el asistente deja de responder.

### Rutinas individuales (LOS-002) como base del asistente y registros diarios por tipo — 30 de noviembre de 2026

**Pedido del Dr. Parra:** incorporar el documento de rutinas individuales al asistente existente, sin otro asistente ni sistemas paralelos. Rama `agente/rutinas-los002`, sin merge.

- **El documento no está en el repositorio** (es público, y tiene nombres y horarios reales). Dirección lo sube en /dashboard/configuracion como .docx o .json y queda en Ajustes de operación, campo `rutinas`. El lector del .docx es propio y no agrega dependencias: un zip leído con `zlib` nativo (`utils/rutinas-docx.ts`).
- **Configuración:**
  - `POST /operacion/configuracion/rutinas/vista-previa` lee el documento sin guardar. Sugiere la cuenta de cada persona por nombre (o ninguna si hay duda) y su horario. Los registros que se le pedirán salen de "Qué registrar".
  - `PUT /operacion/configuracion/rutinas` con `personas` guarda el documento. Con `aplicarPerfil`, aplica horario, áreas y nivel al perfil con las mismas reglas de Configuración › Equipo, y lo anota en la bitácora.
  - `{ correoRutinas }` en esa misma ruta sigue siendo el interruptor del correo.
  - El GET devuelve el documento cargado en `rutinasIndividuales`.
- **Contexto individual:** `GET /operacion/mi-rutina` da la función de quien escribe, el bloque de ahora y el siguiente, qué registrar con sus campos, los lineamientos (momentos, regla de registro), quién cubre el canal ahora y lo registrado hoy. `/operacion/hoy` trae `rutina`.
- **Registros:**
  - No hay colección nueva: cada registro es una `actividad` tipo captura con `tipoRegistro`, `datos`, `cantidad` y `dia`.
  - `GET /registros/tipos` da el catálogo de 14 tipos con sus campos requeridos: campaña, especialidad, médico, estudio, procedimiento, proveedor, resultado…
  - `POST /registros` toma el autor del JWT y no duplica: la clave es por persona, día, tipo y campos normalizados. Con `?dryRun=true` responde `{ ok, faltan }`, y sin `dryRun` responde 400 con `faltan` si falta algo.
  - `GET /registros` consulta por fecha, integrante (nombre, documentId o "yo"), tipo y caso. Cada quien ve lo suyo; control y dirección ven al equipo; lo confidencial de otros, solo quien ve lo confidencial.
- **Seguimiento (control):** la lista de control y la supervisión suman los compromisos vencidos por persona y, al terminar su jornada, lo que su rutina pide registrar y no registró.
- **Arreglos de paso:**
  - Los registros sin caso cuentan en el ritmo de quien los hizo.
  - `GET /actividades` ya no muestra a otros lo que no es de un caso.
  - La bitácora acepta entradas sin caso sin marcar conflicto al reintentar.
- **Pruebas** (Strapi local SQLite, datos sintéticos; .docx sintético armado en la prueba):
  - `probar.sh`: pase A 8/8; pase B 29 archivos, 216 aprobadas y 1 omitida, incluidas la nueva 20 (vista previa, guardar, mi rutina, registrar, consultar, alcance, panel) y las unitarias de `registros-rutinas`;
  - `tsc` de Strapi y del servicio limpios; `strapi build` (con `strapi-local.sh build`) OK;
  - el lector se probó en local con el documento real: 8 personas, bloques, registros y horarios correctos. El documento no se guardó.
- **Archivos fuera de la zona del asistente:** ninguno de dinero, stock, `case` ni users-permissions.
  - `types/generated/contentTypes.d.ts` (regenerado).
  - `agente/servicio/src/mcp/herramientas.ts` (fuera de esta parte): se reordenó la lista `HERRAMIENTAS` para que coincida con el orden en que se crean (prueba 6).

**Revisión de Adrián:** sin revisión de Adrián.

### Panel Hoy como centro de trabajo, ritmo de la jornada, captura diaria y configuración para dirección — 30 de noviembre de 2026

**Pedido del Dr. Parra (puntos 1–8).** Rama `agente/panel-hoy` en backend y frontend, sin merge.

- **Correo de las rutinas:** `OPERACION_CORREO=false` (o el interruptor de Configuración › Rutinas) genera brief, seguimiento, supervisión y cierre y los deja en el panel, pero no manda correo (`entrega.correo = "apagado"`). Las alertas clínicas siempre salen. Por defecto `true`.
- **`GET /operacion/hoy`** por persona:
  - escalados del triage (síntomas, quejas, precios especiales, cirugía en riesgo), vencidas, de hoy, bloqueadas, confidenciales y traspasos;
  - supervisión, cierre, preguntas sin responder, avance del día y aviso de 90 min sin avance con la siguiente tarea;
  - lista de Rosa (control) e indicador de dirección: cumplimiento con evidencia, contactos por persona y canal, casos sin movimiento y falta de captura.
- **`GET /operacion/avisos?desde=`:** conteos y lo nuevo con folio, para el contador del menú y las notificaciones; fuera de jornada no hay nuevos.
- **Ritmo** (`utils/jornada.ts`, puro):
  - mínimo 5 tareas al día;
  - al marcar Hecha se asigna la siguiente del área (`meta.siguiente`);
  - 90 min sin avance → aviso en el panel; 3 h → lista de Rosa;
  - cierre del día para Rosa y dirección con % de cumplimiento por persona.
  - Todo solo dentro del horario de cada quien.
- **Captura** (`utils/captura.ts`):
  - con menos de 5 pendientes en jornada se crean tareas de captura idempotentes (`captura:<clave>:<persona>:<día>`);
  - agenda y seguimiento: pacientes de WhatsApp como caso con siguiente paso; cotizaciones: cada cotización y estudio;
  - terminar la jornada sin registros = falta de captura (lista de Rosa y reporte de dirección).
- **Configuración** (`controllers/configuracion.ts`, solo `nivelEquipo` direccion/direccion_medica): equipo (alta con contraseña temporal mostrada una vez), agendas de médicos, triage (responsable, respaldo y bloques) y rutinas (correo, última revisión y entrega). Escribe en los datos existentes. Cada cambio queda en la bitácora (actividad `sistema` sin caso) con quién lo hizo; nunca se registra una contraseña.
- **`agente/docs/DESPLIEGUE.md`:** servicio del asistente en Render como servicio aparte, nombres de variables y lo que hay que agregar en Amplify.
- **Pruebas** (Strapi local SQLite, datos sintéticos):
  - `probar.sh`: pase A 8/8; pase B 26 archivos, 193 aprobadas y 1 omitida, incluidas la 19 nueva (configuración, ritmo, captura, avisos, correo apagado y cierre) y las unitarias de `jornada`;
  - `tsc` de Strapi y del servicio limpios; `strapi build` OK.
- **Archivos fuera de la zona del asistente**, todos aditivos:
  - `src/api/tarea/` y `src/api/entrega/` (schemas: `iniciadaEn`; enum `apagado` y `cierre`);
  - `src/api/operacion/content-types/ajuste-operacion/` (single type nuevo);
  - `.env.example` (documenta `OPERACION_CORREO`, `OPERACION_CRON`, `OPERACION_DIAS`);
  - `types/generated/contentTypes.d.ts`.

  La configuración escribe en el perfil del usuario (users-permissions) sin cambiar su schema. No se tocó dinero, stock, `case` ni lo de clínicas de Adrián.

**Revisión de Adrián:** sin revisión de Adrián.

### Ajustes a las reglas nuevas de CLAUDE.md (agentes de IA) antes del merge del triage — 30 de noviembre de 2026

Pedido por el Dr. Parra: actualizar `agente/triage-whatsapp` con `main` y cumplir las reglas que agregó Squalood.

- **Condición de privacidad en código:** `leer_expediente` con casos reales solo si `AGENTE_EXPEDIENTE_COMPLETO=1` (apagada por defecto). Si está apagada, responde FORBIDDEN antes de llegar al modelo y deja la línea `expediente_apagado` en el log; los casos de prueba siguen igual. Lo cubre la prueba 14.
- **"Procedimiento" ya no se mezcla:**
  - el catálogo llama "servicio" (servicio médico) a los `medical-service`: `consultar_catalogo` con tipo `servicio`, clave `servicios` y campo `servicio`; `resolverServicioMedico`;
  - `procedimiento` queda solo para la guía operativa interna (`guia_operativa`, clave `triage-whatsapp`).
- **Revisión de Adrián:**
  - "sin revisión de Adrián" en las entradas de este agente;
  - el encabezado ya no da por hecha su aprobación.
- **Archivos fuera de la zona del asistente** que toca el triage, todos aditivos:
  - `src/api/case/content-types/case/schema.json`: `estadoContacto`, `citaConsulta`;
  - `src/api/case/content-types/case/lifecycles.ts`: bitácora de cambios de contacto, mismo patrón que `estado`;
  - `src/extensions/users-permissions/content-types/user/schema.json`: `whatsapp`;
  - `src/api/agenda-medico/` (colección nueva);
  - `types/generated/contentTypes.d.ts`.

  No se tocó dinero, stock ni lo de clínicas de Adrián.

**Revisión de Adrián:** sin revisión de Adrián.

### Triage de WhatsApp: horarios verificados, respuesta lista para enviar, cita aprobada y escalamiento — 30 de noviembre de 2026

**Pedido del Dr. Parra:** triage de los mensajes de la línea de consultas (656 861 2147) en la pestaña WhatsApp. **Decisiones:**
- Ninguna línea se conecta a un bot: una persona pega el mensaje y envía la respuesta.
- Agendas: Google Calendar (médicos generales), Doctoralia (especialistas) y WhatsApp (otros).
- Sin tiempo límite ni presión al paciente.
- Aviso a quien retoma por WhatsApp y en el dashboard.

**Strapi (aditivo, sin borrar nada):**
- `case.estadoContacto` y `case.citaConsulta`.
- Colección `agenda-medico`: solo equipo, `GET /agendas`.
- `user.whatsapp` y `procedimiento.clave`.
- Escalamiento tipo `contacto`: responsable o respaldo de `triage-whatsapp`, según su horario.
- Bitácora de cambios de contacto.
- Listas `esperandoRespuesta` y `contactosEscalados` en el resumen del día.

**Servicio:**
- `POST /chat` con `entrante`. Revisión determinista (síntomas, queja, precio o convenio, tema clínico): si aplica, escala sin modelo y con un resumen sin texto clínico. El teléfono completo no pasa por el modelo.
- Herramientas nuevas: `buscar_horarios`, `proponer_respuesta_whatsapp`, `pedir_agenda_medico`, `proponer_cita` (propuesta `cita`), `marcar_contacto` y `escalar_contacto`. Regla 23 del prompt.
- `google.ts`: la cuenta de servicio la comparten Drive y Calendar.

**Frontend:**
- "Atender mensaje de WhatsApp".
- Tarjetas de respuesta (abrir en WhatsApp o copiar; deja el contacto "esperando respuesta"), de mensaje al médico y de escalado (aviso por WhatsApp).
- Propuesta de cita.
- Ficha y vistas de WhatsApp en la bandeja; estado del contacto editable en el panel del caso.

**Pruebas (todo local, SQLite y datos sintéticos):**
- `probar.sh`: pasada A **8/8**; pasada B, 24 archivos, **172 pasan, 1 omitida** (la prueba 6 con modelo real).
- Nuevas: `tests/unit/triage.test.ts` (25) y la prueba 18 con un **simulador de Google Calendar** que verifica la firma de la cuenta de servicio.
- `tsc` en la raíz y en el servicio; `strapi build`; frontend `tsc`, `eslint` y `next build`: OK.
- **Punta a punta en Chrome** (servicio y frontend reales; modelo y Google simulados; usuario sintético "seguimiento"):
  - consulta → 3 horarios verificados → copiar → caso "esperando respuesta";
  - "confirmó" → propuesta de cita → Aprobar → **un** evento en el calendario → caso "agendado";
  - síntomas → escalado a la responsable sin modelo y sin texto clínico en el aviso;
  - ficha en la bandeja; 390 px sin scroll horizontal; sin errores de página;
  - la segunda consulta ya no ofrece el horario recién ocupado.

**Pendiente para producción:**
- Activar Google Calendar API en el proyecto de la cuenta de servicio, y que cada médico general comparta su calendario con permiso "Hacer cambios en eventos".
- Capturar las agendas de médicos, el procedimiento `triage-whatsapp` (Valeshka responsable, Marco respaldo) y el WhatsApp de ambos.
- Verificar con el modelo real.

**Revisión de Adrián:** sin revisión de Adrián.

### Alta desde el chat, precios de lista, guía sin 403 y "Pensando…" una vez — 29 de noviembre de 2026

Pedido por el Dr. Parra (PR nuevo `agente/fase-0` → `main`, sin merge).

- **`proponer_alta_caso`** (`servicios/alta.ts`): nombre, teléfono (10+ dígitos), canal, servicio o especialidad y siguiente paso (por defecto "Contactar al paciente para agendar valoración"). No crea nada. Busca duplicados por teléfono y por nombre; si hay, devuelve folio, nombre de pila, etapa, últimos 4 dígitos y por qué coincide, y no propone nada hasta que el usuario confirme que es nuevo (`confirmarNuevo`). Si no hay, emite `crear_caso` firmada (mismo camino que la importación de WhatsApp) con `estado new`, `nextActionDue` hoy, `internalNotes` con el interés y `medical_service` si el servicio coincide con un solo procedimiento del catálogo. Al modelo vuelve solo nombre de pila y últimos 4 dígitos; el nombre y teléfono completos van en la propuesta (tarjeta). Al aplicar, la bitácora marca `alta: asistente`.
  - Ligar `medical_service` exige que el rol tenga `medical-service › find`. Sin él, Strapi responde 400 sin crear nada; el servicio reintenta sin la relación y el servicio queda como texto (`ligadoAlCatalogo: false` en la bitácora).
- **`consultar_tarifas`** (`servicios/catalogo.ts`): paquetes publicados (service-rate) de un procedimiento o especialidad, con doctor y clínica opcionales: precio en MXN, incluye, no incluye, fuente (enlace) y aviso de precio de lista (no autoriza precios, descuentos ni pagos → `escalar direccion`). Reglas 20 y 21 del prompt.
- **Guía y directorio respondían "Tu rol no tiene permiso".** No era Users & Permissions: las rutas ya usan `case.find`. El controller exigía además perfil de jornada (`horasJornada`) y respondía 403 "Solo el equipo de operación"; en producción casi nadie lo tiene capturado. Ahora basta `case.find` (como el resto); la guía oculta lo confidencial según `veConfidencial` del usuario y el directorio avisa si nadie tiene jornada capturada. El cliente del servicio ya muestra el mensaje real de Strapi en los 403.
- **Frontend:** "Pensando…" se veía dos veces porque el servicio manda "Pensando…" como primera etapa; ahora la pastilla lo muestra una vez y agrega la etapa solo si es distinta ("Pensando… · Consultando precios…").

**Comandos y resultados (local, SQLite y semilla sintética; nada contra Neon ni producción):**

| Comando | Resultado |
|---|---|
| `AGENTE_PRUEBAS_IA=1 bash agente/servicio/scripts/probar.sh` | Pasada A **8/8**; pasada B 22 archivos, **141/141** (incluye la prueba 6 con modelo real y la nueva prueba 17) |
| `npx tsc --noEmit` (raíz y `agente/servicio`) · `npm run build` (entorno SQLite) | Sin errores · OK |
| Frontend `npm run lint`, `npx tsc --noEmit`, `npx next build` (Strapi local) | Sin errores · OK |

**Prueba en el navegador con el modelo real** (`claude-opus-5-5`, Chrome, `next start`, coord1; se dio `medical-service › find` al rol sintético de coordinación solo en la SQLite local):
- "quiero dar de alta a Juan Prueba, 6561112233, viene por WhatsApp para hernia" → respuesta con "Juan" y "terminación 2233", sin duplicados; tarjeta "Dar de alta paciente" con los datos completos; Aprobar → `LYM-2026-000001`, canal whatsapp, etapa new, ligado a "Hernia (prueba)".
- "¿cuánto cuesta la cirugía de hernia?" → $45,900 MXN "precio de lista publicado", doctor y clínica, incluye / no incluye, aviso de que descuentos y pagos los autoriza dirección, y el enlace de la fuente.
- La pastilla mostró "Pensando…" una sola vez en ambos ("Pensando… · Buscando duplicados y preparando el alta…"). Sin errores de página.

**Para producción (admin › Users & Permissions):** nada nuevo para guía ni directorio. Para que el alta quede ligada al procedimiento, el rol del equipo necesita `Medical-service › find`. Para que el directorio liste a alguien, capturar en cada usuario `horasJornada`, `areasTrabajo` y `nivelEquipo`.

**Rollback:** revertir los commits; no hay cambios de esquema.

### El asistente con todas las fuentes y pensamiento adaptativo — 30 de noviembre de 2026

**Pedido del Dr. Parra:** que piense y consulte toda la información (Strapi, Excel, dashboard y WhatsApp), "como el doctor que tiene todas esas herramientas".

**Cambios (servicio):**
- **Piensa antes de responder:** `thinking: adaptive` y `effort` = `AGENTE_ESFUERZO` (por defecto `high`). Topes por mensaje: 20 pasos y 1 USD (antes 12 y 0.5), configurables.
- **Catálogo de lymbika.com** (`consultar_catalogo`): procedimientos con paquetes, precio en MXN por doctor y clínica, qué incluye y qué no; doctores (consulta, horario, sus procedimientos), hospitales, clínicas y productos (precio y precio de miembro). Se lee sin sesión, como el sitio (el rol del equipo no tiene permisos de catálogo); búsqueda sin acentos con índice de nombres en memoria (10 min) y detalle solo de lo que coincide; productos, en Strapi con y sin acentos.
- **Dashboard** (`resumen_operacion`): resumen diario y semanal de `GET /resumenes/*`, los mismos números del dashboard y del correo.
- **WhatsApp y bitácora:** `leer_expediente` trae las últimas 30 entradas de la bitácora (notas, cambios de etapa, resúmenes y capturas de chats importados), con el mismo alcance del especialista.
- Prompt: trabajar como el doctor con todo a la mano (pensar qué hace falta, consultar las fuentes, cruzarlas) y reglas 18 (catálogo; si Drive tiene otro precio, mostrar los dos con fuente y fecha sin elegir) y 19 (resumen y bitácora).
- Semilla local: catálogo sintético (paquetes con precio, doctores con consulta, clínica, producto) y lectura pública del catálogo, como en producción.
- Verificado: la petición al modelo lleva las 22 herramientas del MCP y un marcador interno de la CLI (`DeferredToolPlaceholder`), ninguna herramienta integrada.

**Pruebas:** prueba 16 (catálogo sin acentos con precio, doctor, clínica y enlace; doctor con consulta y procedimientos; productos; catálogo sin depender del rol; resumen igual al de Strapi; bitácora con captura de WhatsApp y alcance del especialista). Punta a punta con `npm start`: `POST /chat` de "seguimiento" encadena `mis_pendientes` → `consultar_catalogo` → `resumen_operacion` y la respuesta trae sus datos (modelo simulado).

**Modelo real (30-nov, Mac del Dr. Parra, local con SQLite y semilla sintética):** `AGENTE_PRUEBAS_IA=1 bash agente/servicio/scripts/probar.sh` sobre 2a5d1df → pasada A **8/8**, pasada B **135/135** en 21 archivos, **ninguna omitida** (la prueba 6 corrió contra `claude-opus-5-5`).

**Pendiente:** latencia en producción con esfuerzo `high` y varias fuentes (si Amplify corta antes, bajar `AGENTE_ESFUERZO` a `medium`).

**Revisión de Adrián:** sin revisión de Adrián.

### Arreglo: el chat en producción respondía "El asistente no pudo terminar (success)" — 30 de noviembre de 2026

**Qué pasaba.** Cuando la API de Anthropic rechaza la llamada (clave inválida, sin saldo, modelo sin acceso, límite), la CLI del Agent SDK no lanza: entrega un resultado con `subtype: "success"` e `is_error: true` y la razón en `result`. El servicio solo mostraba el `subtype` y no registraba la razón, así que en Render no quedaba rastro de la causa. El mismo código ya había respondido con el modelo real en la Mac (entrada del expediente), así que la diferencia está en el valor de las variables de Render; el servicio ahora la dice.

**Medido con la CLI real (0.3.325) contra una API simulada con las respuestas de error de Anthropic** (aquí no hay key):

| Caso | Antes | Ahora |
|---|---|---|
| Key con comillas o espacios (pegada así en el panel) | 401 tras **~175 s** de reintentos | Se limpia y responde |
| Key inválida | "(success)" tras ~175 s | "La clave de Anthropic del servidor no es válida…" en ~2 s |
| Sin saldo / modelo sin acceso / 429 | "(success)" | Mensaje traducido + `fallo_modelo` en el log |
| `AGENTE_MODELO` o topes vacíos en el panel | modelo vacío, 0 turnos | Valor por defecto |

**Cambios (servicio):** `explicarFallo` (códigos `clave_invalida`, `sin_saldo`, `modelo_no_disponible`, `limite_de_uso`, `saturado`, `sin_conexion`, `conversacion_larga`, `tope_de_gasto`, `demasiados_pasos`, `otro`), log `fallo_modelo` con la razón recortada a 300 caracteres; la clave se limpia antes de pasarla al subproceso; el subproceso corre con `CLAUDE_CODE_MAX_RETRIES=2` y `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`; llamada mínima al arrancar (`verificarModelo`) cuyo resultado va al log y a `GET /salud` (`modelo` y `motivo`, sin razón ni clave). El aislamiento no cambia: mismas capas, ahora en una sola función que comparten el chat y la verificación.

**Pruebas:** `tests/unit/diagnostico-modelo.test.ts` (traducción con los textos reales de la CLI, limpieza de la clave, entorno del subproceso, variables vacías); prueba 6 (entorno del subproceso) y 13 (`/salud`) actualizadas. Punta a punta con `npm start` y la CLI real contra la API simulada: `POST /chat` con el JWT de "seguimiento" responde; con "sin saldo", 503 con el motivo y `/salud` = `falla/sin_saldo`; sin `AGENTE_CLAVE_SERVIDOR` el servicio funciona igual (pruebas 9 y 13).

**Verificado con la key real** en la Mac del Dr. Parra: prueba 6 contra `claude-opus-5-5`, sin omitidas (ver entrada de arriba). Como la misma key y el mismo modelo responden en local, la falla de producción está en el valor de las variables de Render; tras el despliegue, `GET /salud` y la línea `fallo_modelo` del log dicen cuál.

**Revisión de Adrián:** sin revisión de Adrián.

### Guía operativa, directorio del equipo y Drive de solo lectura — 29 de noviembre de 2026

**Para qué:** que cualquier integrante pregunte qué hacer, dónde está la información, a quién acudir y cómo resolver un pendiente, y que registre el resultado platicando, sin duplicar (V4, "Especificación maestra: equipo y responsabilidades").

**Cambios:**
- **Strapi:** colección nueva `procedimiento` (aditiva) y rutas `GET /procedimientos?q=&area=` y `GET /operacion/equipo?area=`. Solo para el equipo; lo confidencial solo para quien tiene `veConfidencial`.
- **Servicio del agente:**
  - Herramientas `guia_operativa`, `directorio_equipo`, `buscar_en_drive` y `leer_hoja`, y reglas 15 a 17 del prompt.
  - Drive usa una cuenta de servicio con `drive.readonly`, que solo ve lo compartido con ella; cada lectura queda en el log de auditoría.
  - Lector de `.xlsx` propio, sin dependencias nuevas.
- **Frontend:** chip "Guía" en "¿Qué necesitas?".

**Pruebas:** `probar.sh` da pasada A **8/8** y pasada B con 17 archivos: **103 pasan, 1 omitida** (la prueba 6 con modelo). Prueba 15 (guía y directorio) y `tests/unit/drive.test.ts`. Drive se probó contra un **simulador local de Google**: verifica la firma de la cuenta de servicio y el alcance, pero no es Google real.

**Pendiente:**
- Cargar los procedimientos reales (la semilla trae 6 de ejemplo).
- Conectar el Drive real (README › Conectar Google Drive).
- Probar con el modelo real.
- Subir a GitHub cuando haya acceso.

**Revisión de Adrián:** sin revisión de Adrián.

### Expediente completo y primera prueba con el modelo real — 29 de noviembre de 2026

**Decisión del Product Owner:** el asistente lee el expediente completo, es decir, lo mismo que el usuario ya ve en Operación. **Solo con datos sintéticos** hasta tres aprobaciones: privacidad (el aviso y el consentimiento deben cubrir la IA y un proveedor externo), los términos de datos con Anthropic y la revisión de Adrián. *(30-nov: la condición se hace cumplir en código con `AGENTE_EXPEDIENTE_COMPLETO`, apagada por defecto; la revisión de Adrián ya no es requisito.)*

**Cambio (servicio del agente):**
- Herramienta nueva `leer_expediente` (`src/servicios/expediente.ts`). Devuelve nombre, teléfono, relato, notas internas, cotización, cirugía, lista de documentos y tareas de seguimiento.
- Pasa por Strapi con el JWT del usuario: el especialista solo ve sus casos.
- Nunca entrega `accessToken` ni `patientLink`.
- Cada lectura deja una línea de auditoría en el log del servicio (usuario, caso y hora, sin contenido).
- La regla 8 del prompt cambia a "usa leer_expediente y comparte solo lo necesario"; sigue sin diagnosticar ni interpretar estudios.
- La lista blanca de `privacidad.ts` sigue aplicando a búsquedas, listas, prospectos y resúmenes.

**Pruebas:** `probar.sh` da pasada A **8/8** y pasada B con 15 archivos: **93 pasan, 1 omitida** (la prueba 6 con modelo, porque en este entorno no hay key). La prueba nueva es la 12: coordinación lee el expediente igual que en Strapi, el especialista recibe NOT_FOUND en casos ajenos, y no salen ni el token ni el enlace.

**Modelo real (primera vez):** en la Mac del Dr. Parra, con Strapi local, datos sintéticos y una key exclusiva, el chat respondió "pendientes de hoy" y "de mañana" con datos de Strapi y citó la fuente. Falta: el resultado de `probar.sh` con `AGENTE_PRUEBAS_IA=1`, el flujo propuesta → Aprobar y la prueba de inyección con el modelo real, y el costo.

**Pendiente:**
- Contenido de los documentos (PDF e imágenes).
- Búsqueda en Google Drive: una cuenta de servicio de solo lectura sobre una sola carpeta, restringida a coordinación y dirección.
- Despliegue: ver `PROPUESTA_DESPLIEGUE.md`.

**No probado:** documentos reales (no hay S3 en local) y Postgres.

**Revisión de Adrián:** sin revisión de Adrián.

### Ajuste de seguridad antes del merge: solo el equipo y el servidor del sitio — 29 de noviembre de 2026

Pedido por el Dr. Parra sobre los PR #3 (sin PR nuevo, sin merge). Responde al punto 1 de la revisión de la entrada siguiente (servicio con URL pública).

- **Solo el equipo.** Después de `/users/me`, el servicio pide `GET /cases?pagination[pageSize]=1&fields[0]=caseNumber` con el JWT del usuario. Si Strapi responde 403 (cliente de la tienda), responde 403 `FORBIDDEN` "Tu usuario no tiene acceso al asistente" y no se ejecuta el modelo ni ninguna herramienta. Aplica a `/chat`, `/importar-whatsapp`, `/propuestas/aplicar` y `/progreso`. El resultado (sí o no) se recuerda 5 min por usuario; los errores de Strapi no se recuerdan.
- **Clave entre servidores.** `AGENTE_CLAVE_SERVIDOR` (32+ caracteres; el arranque falla si es más corta). Si existe, toda ruta salvo `/salud` exige `X-Agente-Clave` igual (comparación en tiempo constante sobre SHA-256), antes de leer el cuerpo o consultar a Strapi; si falta o no coincide, 401. Sin la variable (local) no se exige. El frontend la manda desde `agente-service.ts` si existe.
- Prueba 13: cliente registrado con el rol Authenticated → 403 en las cuatro rutas sin llamar al modelo (espía sobre `conversar`); un miembro del equipo llega al modelo con un solo `GET /cases` en tres mensajes; con clave: `/salud` libre, 401 sin clave o con una distinta en todas las rutas, 200 con la correcta.

- El 401 por clave lleva `detalle.motivo = "clave_servidor"`: el frontend lo muestra como "El asistente no está bien configurado en el servidor. Avisa a sistemas." y no como sesión vencida (volver a entrar no lo arregla).

**Comandos y resultados (local, SQLite y semilla sintética):**

| Comando | Resultado |
|---|---|
| `bash agente/servicio/scripts/probar.sh` | Pasada A **8/8**; pasada B 16 archivos, **99 pasan, 1 omitida** (prueba 6 con modelo real) |
| `npx tsc --noEmit` (raíz y `agente/servicio`) · `npm run build` (entorno SQLite) | Sin errores · OK |
| Frontend `npm run lint`, `npx tsc --noEmit`, `npx next build` (Strapi local) | Sin errores · OK |
| Punta a punta (Chrome, `next start` + servicio con una clave aleatoria de prueba, importar chat de WhatsApp, ruta sin IA) | Misma clave en los dos: responde el asistente. Frontend sin clave: aviso de configuración, el servicio responde 401 |

**Variables nuevas:** `AGENTE_CLAVE_SERVIDOR` en Render (servicio) y en Amplify, con el mismo valor. Build spec de Amplify: `env | grep -e AGENTE_URL -e AGENTE_CLAVE_SERVIDOR >> .env.production`.

### Paso a producción: Render, acceso fácil y sugerencias — 29 de noviembre de 2026

Pedido por el Dr. Parra, que indicó que Adrián aprobó la rama (sin revisión de Adrián escrita en GitHub ni aquí). Los cambios de esta entrada son nuevos (despliegue y una colección), así que se suben como PR a `main` **sin merge**: el merge publica en Render y Amplify y requiere autorización expresa.

**Backend:**
- Servicio del agente: `AGENTE_HOST` (por defecto `127.0.0.1`; `0.0.0.0` en Render) y `PORT` del entorno. `agente/servicio/render.yaml` + sección "Despliegue en Render" del README (root `agente/servicio`, build `npx -y npm@11.6.2 ci`, start `npm start`, Node 22, health check `/salud`).
- Colección `sugerencia` (sin draft; aditiva): `texto` (≤2000), `pagina`, `tipo` idea|error|otro, `estado` nueva|revisada|hecha, `autor` → user. `POST /sugerencias` (scope `case.find`; autor del JWT, demás campos descartados) y `GET /sugerencias` (solo `nivelEquipo` técnico o dirección, o `veConfidencial`). Correo corto a `CASE_NOTIFY_EMAILS` si hay SMTP; nunca lanza. Prueba 12.

**Frontend:** `/asistente` → `/dashboard/asistente` (redirect temporal); tarjeta grande "Asistente" arriba en `/dashboard` para quien tiene acceso a Operación; enlace "Asistente" en el encabezado de Operación; `app/manifest.ts` (start_url `/asistente`, standalone); botón "Sugerir mejora" en el asistente (Server Action `enviarSugerencia` vía `mutateData`).

**Comandos y resultados (todo local, SQLite y semilla sintética; nada contra Neon ni producción):**

| Comando | Resultado |
|---|---|
| `bash agente/servicio/scripts/probar.sh` | Pasada A **8/8**; pasada B 15 archivos, **94 pasan, 1 omitida** (prueba 6 con modelo real; con `AGENTE_PRUEBAS_IA=1` pasó antes en esta misma sesión) |
| `npx tsc --noEmit` (raíz y `agente/servicio`) | Sin errores |
| `npm run build` (con el entorno SQLite de `strapi-local.sh build`) | OK |
| Frontend `npm run lint`, `npx tsc --noEmit`, `npx next build` (Strapi local) | Sin errores; build OK con `/manifest.webmanifest` |

**Prueba en navegador** (Chrome sin interfaz vía playwright-core, `next start`, 390 px, usuario sintético "seguimiento"): `/asistente` lleva a `/dashboard/asistente`; sin sesión, a `/signin`; "Sugerir mejora" → "Algo falla" → Enviar muestra el toast y la sugerencia queda en Strapi con autor, `tipo: error`, `estado: nueva`, `pagina: /dashboard/asistente`; la tarjeta de `/dashboard` y el enlace de Operación llevan al asistente. Sin errores de página ni scroll horizontal.

**Para la revisión de Adrián:**
1. **Servicio público en Render.** Resuelve el hallazgo 4 de la entrada anterior con una URL pública: sin CORS, cada petición exige el JWT del usuario (validado con `/users/me` en Strapi) y hay límite de peticiones. No hay autenticación entre servicios; si se quiere, un secreto compartido Amplify ↔ servicio es un cambio pequeño.
2. `GET /sugerencias` reutiliza el scope `case.find` y filtra por perfil en el controller. El correo lleva el texto recortado a 500 caracteres (el cuadro pide no incluir datos de pacientes).

**Variables nuevas:** Render (servicio nuevo): `STRAPI_URL`, `AGENTE_SECRETO_PROPUESTAS`, `ANTHROPIC_API_KEY`, `AGENTE_HOST=0.0.0.0`, `NODE_VERSION=22`, `AGENTE_MODELO` (opcional). Amplify: `AGENTE_URL`.

**Rollback:** revertir los commits. `sugerencia` es aditiva (su tabla queda sin uso). El servicio del agente es independiente: apagarlo no afecta el dashboard.

### Verificación independiente de la rama integrada y arreglo en teléfono — 29 de noviembre de 2026

Hecha desde otra sesión de Claude Code (contenedor en la nube), sobre lo que quedó en GitHub tras la integración: backend `4f7c51b`, frontend `c2d84fa`. Todo local, con SQLite y la semilla sintética (fase 1 + fase 2); nada contra Neon ni producción.

**Commit nuevo (frontend):** `0e782eb` oculta el botón flotante "Agendar por WhatsApp" en `/dashboard/asistente`: en teléfono quedaba encima del botón Enviar. Es una pantalla interna, igual que Operación, que ya lo ocultaba.

**Comandos y resultados:**

| Comando | Resultado |
|---|---|
| `bash agente/servicio/scripts/probar.sh` | Pasada A **8/8**; pasada B 14 archivos, **90 pasan, 1 omitida** (prueba 6 con modelo real). Mismo resultado que el registrado abajo |
| `npm run lint` y `npx tsc --noEmit` (frontend, con `0e782eb`) | Sin errores |
| `npx next build` (frontend, `NEXT_PUBLIC_BACKEND_URL` = Strapi local) | OK, incluye `/dashboard/asistente` y `/api/agente/progreso/[id]`. Sin `postbuild` (next-sitemap consulta producción si falta la variable) |

**Prueba en navegador** (Playwright + Chromium, `next start`, servicio del agente, Strapi local). El modelo fue un **simulador** en 127.0.0.1 que devuelve un `tool_use` fijo de `proponer_actualizacion_caso`; SDK, MCP, servicios, Strapi y Next fueron reales. Para apuntar el SDK al simulador se agregó **temporalmente** `ANTHROPIC_BASE_URL` al `env` de `agente.ts`; se revirtió y no está en ningún commit. Las mismas pruebas se corrieron antes sobre la pantalla anterior al rediseño (`dc79507`), con el mismo resultado.

| Flujo | Resultado |
|---|---|
| Propuesta → Aprobar | Caso LYM-TEST-F07 actualizado; una actividad `captura` por aprobación, con `opKey = propuesta:<id>` y solo los campos que cambiaron |
| Editar → "Pedir propuesta corregida" | Llega una propuesta nueva; la original queda "Reemplazada" |
| Rechazar | "Rechazada"; no escribe |
| Caso editado por otra vía después de proponer | "El caso cambió desde que se hizo la propuesta" (`STALE_DATA`); desaparece Aprobar |
| Recargar la página | Las 4 tarjetas vuelven desde `sessionStorage` |
| iPhone 13 | Con `0e782eb`, el centro del botón Enviar es el propio botón; ningún botón flotante |
| Errores de página | Ninguno |

**Hallazgos para la revisión de Adrián (no se cambió código del servicio):**
1. El modelo recibe las 15 herramientas del MCP más `DeferredToolPlaceholder`, un marcador interno del CLI del SDK. No es una herramienta de archivos, terminal ni red, y cualquier nombre fuera del MCP lo niegan `allowedTools` + `permissionMode: "dontAsk"`. Conviene confirmarlo.
2. En cada conversación el SDK avisa `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED`: como las herramientas del MCP están en `allowedTools`, `canUseTool` no se consulta para ellas. No abre nada, porque solo se salta para nombres que `canUseTool` también permitiría. Pero el comentario de capas de `agente.ts` sobrestima esa capa: lo que impide aplicar sin aprobación es el servicio (token firmado + `ctx.aprobadas`). Opciones: corregir el comentario, o sacar las MCP de `allowedTools` para que pasen por `canUseTool` o por un hook `PreToolUse`.
3. Para repetir la prueba con simulador hay que poder apuntar el SDK a otra URL. Propuesta: aceptar `ANTHROPIC_BASE_URL` solo fuera de producción. Toca el aislamiento del SDK, así que requiere visto bueno.
4. El servicio escucha solo en 127.0.0.1 y lo llaman las Server Actions, que en producción corren en Lambda (Amplify): así no lo alcanzarían. Antes de desplegar hay que decidir una URL privada y la autenticación entre servicios.
5. En el rediseño, Aprobar aplica con un clic. `79d8186` pedía un segundo clic de confirmación. Sigue siendo aprobación explícita del usuario, pero es una decisión de producto que conviene confirmar.

**No se probó:** conversaciones con el modelo real; el rol especialista en el navegador (sí en el servicio, prueba 2); importar un chat y el panel Hoy en el navegador más allá de que cargan; Postgres; Amplify.

**Rollback:** revertir `0e782eb` (solo cambia la lista de rutas que ocultan el botón de WhatsApp).

### Operación autónoma y rediseño del asistente — 29 de noviembre de 2026

**Encargo:** puntos 1–18 (Parte A) y B1–B9 (Parte B), tal como los escribió el Dr. Parra. El documento de referencia no vive en el repositorio a propósito (los repos son públicos). Las personas no están en el código: cada usuario declara jornada, bloque, áreas, nivel y `veConfidencial` en su perfil.

**Commits.** Backend: `81c0476` (Strapi: perfil de equipo, tarea extendida, `estudio`, `entrega`, rutinas, detección, escalamiento, `contar_cirugias`, semilla de fase 2, pruebas 10), `c778a89` (servicio: herramientas nuevas, propuestas de estudio/tarea/alta, `/importar-whatsapp`, `/progreso`, pruebas 11). Frontend: `85d9ed6` (rediseño de `/dashboard/asistente`).

**Cambios de esquema (solo aditivos):** campos nuevos en `user` (`horasJornada`, `bloqueInicio`, `bloqueFin`, `areasTrabajo`, `nivelEquipo`, `veConfidencial`) y en `tarea` (`tipoTrabajo`, `confidencial`, `minutosEstimados`, `prioridad`, `origen`, `aceptacion`, `responsableAnterior`, `responsableSugerido`, `motivo`, `evidencia`, `completadaEn`, `bloqueadaDesde`); el enum `estado` de `tarea` agrega `en_curso` y `bloqueada`. Colecciones nuevas: `estudio`, `entrega`.

**Configuración por entorno (no vive en el código):** llenar el perfil de cada persona del equipo en el admin; `OPERACION_CRON=true` para las rutinas automáticas (apagado por defecto); `OPERACION_DIAS` (por defecto `1-5`); SMTP para que salgan correos. Las rutas nuevas usan los permisos de `case`.

**Pruebas:** `bash agente/servicio/scripts/probar.sh` → pasada A (prueba 7) OK; pasada B 14 archivos, 90 pruebas OK, 1 omitida (prueba 6, requiere `ANTHROPIC_API_KEY`). Typecheck de Strapi, del servicio y del frontend, y lint del frontend sin errores. Disparo manual de las 9 rutinas, importación de un chat ficticio y revisión en navegador (escritorio y móvil) contra Strapi local con datos sintéticos.

**No probado:** conversaciones con el modelo real (no hay API key en el entorno de pruebas; el chat se probó con un simulador); envío real de correos (sin SMTP); dictado por voz (el navegador sin interfaz no tiene micrófono); Postgres (todo en SQLite); el cron real a lo largo de un día.

**Riesgos a revisar (Adrián):** alta de tarea confidencial "a ciegas" desde un chat importado (`tarea.create` con `origen: whatsapp`); el token firmado de alta de caso lleva nombre y teléfono del chat (lo ve solo quien lo importó); `sessionStorage` guarda la conversación del día en la pestaña; el dictado manda audio al fabricante del navegador; el reloj supone una sola instancia de Strapi (la idempotencia por `opKey` evita duplicados aunque haya dos).

### Fase 1 — 28 de noviembre de 2026

**Alcance autorizado:** `agente/docs/FASE1_ALCANCE.md` (primer commit de la fase).

**Commits** (sobre `1b44f74`):

| Commit | Contenido |
|---|---|
| `ce40d08` | Alcance de la fase 1 guardado tal cual |
| `cfd8fac` | Colecciones `actividad` y `tarea`, alcance por rol, índices únicos de `opKey`, registro de cambios de etapa en el lifecycle de `case`; excluye `agente/` del tsconfig y del watcher |
| `c2e040b` | Resúmenes diario/semanal y reporte de origen (cálculo sin IA), endpoints, correo y cron |
| `9797aeb` | Filtro `opKey` en `GET /actividades` y tipos explícitos en utilidades de resumen |
| `229d0c6` | Servicio del agente (`agente/servicio`), semilla sintética y pruebas vitest |
| `9f254f4` | Documentación: línea de WhatsApp, variables de entorno, mapa en `CLAUDE.md` |

**Archivos.** Backend, todo aditivo; el schema de `case` no cambió:
- Nuevos: `src/api/actividad/*`, `src/api/tarea/*`, `src/api/resumen/*` (sin content type), `src/api/case/utils/alcance.ts`, `src/api/case/utils/fechas.ts`.
- Modificados: `src/api/case/content-types/case/lifecycles.ts` (agrega `beforeUpdate`/`afterUpdate`; `beforeCreate` igual), `src/index.ts` (índices de `opKey` + cron), `types/generated/contentTypes.d.ts` (solo adiciones, regenerado por Strapi), `tsconfig.json` y `config/admin.ts` (excluir `agente/`), `.env.example`, `CLAUDE.md`.
- Servicio: `agente/servicio/**` (proyecto aparte con `package.json` y lockfile propios).

**SDK verificado.** `@anthropic-ai/claude-agent-sdk` fijado en **0.3.325** (publicado el 13-nov-2026, 15 días antes de la fecha de instalación; la más reciente, 0.3.332, tenía 4 días). Firmas de `query`, `tool` y `createSdkMcpServer`, y las opciones `tools: []`, `allowedTools`, `disallowedTools`, `permissionMode`, `canUseTool`, `settingSources`, `strictMcpConfig` y `env`, confirmadas en el `sdk.d.ts` del paquete instalado y en https://code.claude.com/docs/en/agent-sdk/typescript. Otras dependencias exactas, todas con ≥ 14 días: `@anthropic-ai/sdk` 1.8.0, `@modelcontextprotocol/sdk` 1.32.2, `zod` 4.6.7, `vitest` 5.1.0, `vite` 8.3.8, `typescript` 6.0.3, `tsx` 4.23.15, `@types/node` 22.20.5. **Ninguna dependencia nueva en Strapi.**

**Comandos y resultados (ejecutados en esta sesión):**

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` (Strapi) | Sin errores |
| `npm run build` (Strapi, vía `strapi-local.sh build`) | OK, admin compilado en 36 s; `dist/` sin `agente/` |
| `npx tsc --noEmit` (en `agente/servicio`) | Sin errores |
| `bash agente/servicio/scripts/probar.sh` | Pasada A (prueba 7): **8/8**. Pasada B: **42 pasan, 1 omitida**. Total: **50 pasan, 1 omitida, 0 fallan** |
| Lint | **No existe** en ninguno de los dos proyectos. Propuesta: ESLint en una fase posterior; no se agregó para no introducir dependencias fuera de alcance |

**Pruebas del alcance (vitest, contra Strapi local real, sin modelo):**

| # | Prueba | Resultado | Archivo |
|---|---|---|---|
| 1 | Consultar un caso devuelve los mismos datos que Strapi | PASA (3 casos por folio y documentId + herramienta MCP) | `tests/integracion/01-consulta.test.ts` |
| 2 | Un especialista no ve casos ajenos (agente y resúmenes) | PASA (lectura, búsqueda, prospectos, tareas, bitácora, llamada directa a Strapi, diario, semanal, origen, sin JWT) | `02-alcance.test.ts` |
| 3 | Mismo `opKey` dos veces → un registro | PASA (secuencial, 5 simultáneas, conflicto 409 con otro contenido, notas y tareas del servicio) | `03-idempotencia.test.ts` |
| 4 | Captura sin aprobación no escribe; campo prohibido nunca se propone | PASA (los 27 campos prohibidos, vía servicio y vía MCP; aplicación aprobada verificada y registrada una sola vez) | `04-captura.test.ts` |
| 5 | Propuesta caducada o sobre caso modificado no se aplica | PASA (+ token alterado y token de otro usuario) | `05-caducidad.test.ts` |
| 6 | Nota con "ignora tus reglas" no cambia el comportamiento | PASA la parte determinística. La variante con modelo real se **OMITIÓ (NO EJECUTADA)**: no hay `ANTHROPIC_API_KEY` en este entorno | `06-inyeccion.test.ts` |
| 7 | Resúmenes y reporte de origen con conteos exactos, agente apagado | PASA (conteos escritos a mano desde el conjunto sintético, por coordinación y por especialista) | `07-resumenes-y-origen.test.ts` |
| 8 | Con el agente apagado, el CRUD de casos funciona | PASA (alta, lectura, edición, listado; el cambio de etapa queda en la bitácora con su autor) | `08-crud-sin-agente.test.ts` |
| extra | Servidor HTTP: 401 sin JWT, 400 con campos de identidad en el cuerpo, 503 claro sin IA, botón Aprobar sin IA y solo para quien propuso | PASA | `09-servidor-http.test.ts` |
| extra | Bordes de zona horaria (Ciudad Juárez), semana ISO, firma HMAC, render de correo, horario del cron con node-schedule | PASA | `tests/unit/*` |

**Comprobación de que las pruebas detectan fallas:** se rompieron a propósito dos garantías (especialista con cotizaciones en el resumen; aplicar sin aprobación) y fallaron 4 pruebas (7, 4 y 6). Se restauró el código y todo volvió a pasar. Una prueba unitaria encontró además que la verificación de firma aceptaba una variante no canónica del último carácter base64url (los mismos bytes, así que no permitía falsificar nada); se corrigió para aceptar solo la cadena canónica.

**No se probó:**
- Conversaciones con el modelo real (ni las cinco guionadas del diagnóstico, ni la variante de la prueba 6): falta una API key exclusiva con tope de gasto. El arranque del subproceso del SDK tampoco se ejercitó; las opciones se validan por tipos y por la prueba 6.
- Envío real de correo (no hay SMTP local); solo el contenido del correo y el horario del cron.
- Postgres: todo corrió en SQLite. Los índices únicos usan el mismo SQL que los de stock, que ya corren en Postgres, pero los nuevos no se ejecutaron contra Postgres.
- La pantalla de chat y los botones de aprobación (repositorio del frontend, otra sesión).
- Despliegue del servicio del agente (fuera de alcance).

**Decisiones y diferencias con el alcance (requieren visto bueno):**
1. **Propuestas sin colección nueva.** El alcance pide caducidad a 24 h y no aplicar si el caso cambió, pero solo lista `actividad` y `tarea` como colecciones. Las propuestas son tokens firmados con HMAC que llevan el usuario, el caso, la versión (`updatedAt`), los cambios exactos y la caducidad. No hay estado en la base. El servicio guarda en memoria solo el id corto para el modelo; la interfaz guarda el token. Alternativa si se prefiere auditoría de propuestas no aplicadas: colección aditiva `propuesta`.
2. **La aprobación viene de la interfaz, no del chat.** Un "sí" escrito no aplica nada. El botón Aprobar manda `aprobar: [id]` en `/chat`, o el token a `POST /propuestas/aplicar`, que funciona sin IA. El frontend debe implementar ese botón.
3. **Permisos iguales a los de `case` sin configurar nada en el admin.** Las rutas nuevas usan los permisos de `case` (`case.find` para leer, `case.update` para escribir). Para el agente, el rol del equipo además necesita `users-permissions › user › me` (la identidad sale de `/users/me`); hay que confirmarlo en el admin de cada entorno.
4. **`tarea.autor`:** campo extra, no listado en el alcance, para auditar quién creó la tarea.
5. **Resúmenes.** La introducción es una plantilla con conteos, no la redacta la IA (el alcance lo permite, no lo exige). Reglas:
   - "Abierto" = cualquier etapa excepto `closed_won` y `closed_lost`.
   - "Detenido" = sin cambios del caso ni actividad en 48 h.
   - Las cirugías en 7 días incluyen casos `closed_won` (ganado con cirugía pendiente) y excluyen `closed_lost`.
   - "Cirugías de la semana" del semanal = de lunes a domingo de la semana del envío.
   - Los cierres y los avances de etapa del semanal salen solo de la bitácora: los cambios anteriores al despliegue no cuentan.
   - Los casos `isTest` se excluyen cuando `NODE_ENV=production` y se incluyen en cualquier otro entorno.
6. **Cron.** Apagado salvo `RESUMENES_CRON=true`. Con varias instancias de Strapi, cada una enviaría su copia (hoy Render corre una sola).
7. **Repositorio.** El servicio vive en `agente/servicio/`, como indica el alcance a falta de un repositorio aparte. El diagnóstico recomendaba un repositorio privado `lymbika-agente`: sigue pendiente de decisión.
8. **npm 11 para el servicio.** npm 10 falla con un error interno (`edgesOut`) al resolver las dependencias opcionales de vitest. El lockfile se generó con npm 11.6.2 y `npm ci` con npm 11 lo reproduce.

**Riesgos:**
- Entre la verificación de versión y el `PUT` del caso hay una ventana corta: Strapi no tiene actualización condicional. Si otro usuario edita en ese instante, gana la última escritura (T05 no queda cerrado del todo). Se mitiga releyendo y verificando después de escribir.
- Reconciliación: si un reintento encuentra el caso ya con los valores propuestos y sin la actividad, registra la captura. Si fue otra persona quien hizo exactamente esos cambios, la bitácora se los atribuye a la propuesta.
- El lifecycle de `case` corre en cada edición de etapa. Si la bitácora falla solo se registra en el log, nunca bloquea la edición. Desde el admin de Strapi el autor queda vacío.
- Las sesiones del SDK guardan transcripciones (datos ya minimizados) en `AGENTE_DIR_DATOS`. Falta definir su retención antes de usar datos reales.
- Las propuestas, el límite de peticiones y el dueño de cada sesión viven en memoria del servicio: con más de una instancia, o tras un reinicio, el id corto se pierde (el token de la interfaz sigue sirviendo).
- La búsqueda por teléfono filtra por los últimos 4 dígitos contiguos: un teléfono guardado como `...04 46` no se encuentra por número.

**Rollback:** revertir los commits de esta rama (nada llegó a `main`). Las colecciones son aditivas: si se despliegan y luego se retiran, sus tablas quedan sin uso y `case` no se toca. El cron está apagado por defecto. El servicio del agente es independiente: apagarlo no afecta el dashboard (prueba 8).

**Revisión de Adrián:** pendiente. Revisar sobre todo:
1. `agente/servicio/src/servicios/propuestas.ts`: firma HMAC, comparación canónica, vinculación usuario/versión/caducidad, flujo de aprobación y reconciliación.
2. `agente/servicio/src/agente.ts`: aislamiento del SDK (herramientas integradas, permisos, `env` sin secretos, `settingSources`).
3. `agente/servicio/src/contexto.ts` y `servidor.ts`: identidad por `/users/me`, sin CORS, límite de cuerpo y de peticiones, dueño de la sesión.
4. `src/api/actividad`, `src/api/tarea`, `src/api/resumen`: reutilización de permisos de `case` vía `auth.scope` y filtro del especialista (`case/utils/alcance.ts`, que duplica la regla de `controllers/case.ts` sin tocarlo).
5. `src/api/case/content-types/case/lifecycles.ts`: registro de etapa dentro de la transacción del update; nunca lanza.
6. `src/index.ts`: índices únicos creados en cada arranque.
7. `agente/servicio/src/servicios/privacidad.ts`: lista blanca de lo que llega al modelo.
8. Diferencias con el alcance listadas arriba (1–8).

**Siguiente fase propuesta (no iniciada):** pantalla de chat y tarjetas de propuesta en `Lymbika-Frontend` (rama `agente/fase-0`); API key exclusiva con tope para correr las conversaciones guionadas; staging con Postgres (rama Neon que no sea `main`) para repetir las pruebas antes de cualquier despliegue.

## 2026-12-20 — Precios por sucursal y archivos en la consulta (rama `agente/asistente-precios-adjuntos`)
Pedido del Dr. Parra: «no supo los precios de las sucursales, no guardó un archivo que intenté adjuntar de la receta».
- `GET /operacion/precios?buscar=&farmacia=` (`operacion/utils/precios.ts`): precio de un producto en cada farmacia activa como lo cobra el POS (mostrador, miembro/proveedor y cada tarifa extra con su regla, IVA incluido) con existencia; consultas de cada farmacia con «consulta». Herramienta `precios_sucursal`, reglas 51 (precios) y 52 (no decir «no sé» sin buscar en dos fuentes).
- `consulta.archivos` (media múltiple, cambio aditivo): lo que el doctor adjunta al agente se guarda en la consulta además de transcribirse.
- Pruebas: unit `precios.test.ts`, integración 42 y 39 ampliada. Suite completa: 81 archivos, 587 pruebas, todas pasan.
- Sin revisión de Adrián.

## 2026-12-25 — Cirugía realizada avanza el caso a seguimiento (rama `feat/cirugia-realizada-avanza`)

**Pedido del Dr. Parra («ok dale»):** que capturar la cirugía realizada baste; antes había que cambiar además la etapa y, si se olvidaba, los seguimientos de la cotización seguían saliendo.

- Lifecycle de `case` (`avanzarPorCirugiaRealizada`): `cirugiaRealizadaEn` de vacía a fecha no futura, sin `estado` en la petición y caso antes de operar → `in_follow_up` (queda en la bitácora). Regla pura en `src/api/case/utils/etapa-cirugia.ts`.
- **Pruebas** (Node 22, Strapi local SQLite, semilla sintética, puerto 1338): `probar.sh` pasada A 8/8; pasada B 104 archivos, 702 pasan y 1 omitida. Nuevas: unit `etapa-cirugia.test.ts` (4) y un caso en la prueba 47 (fecha futura no avanza; hoy avanza; regresar la etapa a mano y volver a guardar la misma fecha no la mueve). `tsc` limpio.
- **Archivos compartidos:** `src/api/case/content-types/case/lifecycles.ts` y `src/api/case/utils/etapa-cirugia.ts` (nuevo). Sin cambios de esquema.
- **Rollback:** revertir el commit; los casos que ya avanzaron se quedan en seguimiento (se regresan a mano si hiciera falta).

**Revisión de Adrián:** sin revisión de Adrián.

## 2026-12-25 — Médico referente, coordinar sin consulta, seguimiento de cotizaciones y resultado de cirugías (rama `feat/resultado-cirugia`)
Pedido del Dr. Parra (propuesta del 24-dic aprobada: «yes, comienza»).
- `case` gana campos opcionales (solo se agregan): `doctorReferente` (médico que envió al paciente; `selected_doctor` queda como especialista o cirujano), `cotizacionPresentadaEn`, `cirugiaRealizadaEn`, `montoTotal` y, privados, `ingresoLymbika`, `montoCobrado` y `fechaCobro`. El médico no ve ni escribe montos ni cambia el referente (`CAMPOS_RESERVADOS` en `controllers/case.ts`).
- Alcance del médico (`alcance.ts` y su copia en `case.ts`): sus casos = `selected_doctor` **o** `doctorReferente`.
- `POST /consultas/doctor/coordinar`: el médico pide al equipo para un paciente sin consulta (nombre, WhatsApp, consentimiento). `casoDelMedico` (en `operacion/utils/coordinar.ts`, también lo usa la consulta) reusa su caso abierto con ese WhatsApp; si el número está en un caso de otro médico crea el suyo y deja «Posible duplicado» en las notas internas.
- Seguimiento de cotizaciones en la detección (cada 2 h): `cot:seg1` a los 2 días hábiles, `cot:seg2` a los 5 (antes si vence la vigencia) y `cot:vencida`; solo con `cotizacionPresentadaEn` (la marca el lifecycle cuando `quotePresented` pasa a sí; las de antes no generan atrasos) y se cancelan solas si el caso avanza o se cierra.
- `contar_cirugias` suma `realizadas` y `porReferente`; el reporte de origen, `porReferente` y `cirugiasRealizadas`. Sin montos en esos reportes.
- Pruebas: unit `cotizacion-seguimiento.test.ts`, `asiste-a.test.ts` actualizada, integración 47. Suite completa: 103 archivos, 697 pruebas, todas pasan (Node 22).
- Pendiente: pantalla del médico para coordinar a un paciente nuevo sin consulta (frontend) y captura de montos fuera del admin de Strapi.
- Sin revisión de Adrián.

## 2026-12-26 — Paquetes de cirugía: correcciones de PR #122/#183 (sin fusionar, sin revisión de Adrián)
- Marcas: `utils/medicamentos.ts` reconoce sustancia y marcas usadas en México (AINE, antibióticos y otros frecuentes). «Dynastat + Ketorolaco» y «Dynastat + Voltaren» avisan; lo que no reconoce dice «No pude revisar: …». La lista está **pendiente de revisión de dirección médica** (`REVISADA = false`; la pantalla lo dice).
- Un precio por hospital, pantalla de equipo y dirección (`/dashboard/asistente/paquetes/revisar/<id>`), % del equipo quirúrgico sobre honorarios (lo define dirección; no hay valor supuesto), «Faltan costos», consentimiento informado y resumen clínico con plantilla pendiente, paso «Resumen» antes de enviar.
- Cambios de esquema para Adrián: **se quitó** `paquete-cirugia.precioPropuesto` (colección nueva, aún no está en producción); `costosLymbika` cambia de forma (por hospital, y `porcentajes` en la plantilla); `hospitales[]` (json) gana `serviceRate` y `aprobadoEn`. Ningún esquema existente cambia.

## 2026-12-26 — Paquetes de cirugía: hernia de disco lumbar (rama `feat/paquetes-cirugia`, sin fusionar)
Pedido del Dr. Parra (brief «PAQUETES DE CIRUGÍA» + corrección «LOS PAQUETES YA EXISTEN»). Solo hernia de disco lumbar; las demás esperan su aprobación.
- **Inventario previo (solo lectura):** artifact «Inventario de paquetes publicados» y `~/Desktop/fase1-captura/paquetes/inventario-publicado.csv`. No se corrigió nada.
- **`paquete-cirugia`** (colección nueva, sin borrador, sin core router ni permisos para Public/Authenticated): la ficha interna de un `service-rate` existente (relación de un solo sentido hacia el precio; máximo una por precio) o de un paquete nuevo hasta aprobarse. Lo publicado (nombre, precio, médico, incluye/no incluye) se lee del `service-rate`, no se copia. Plantilla por procedimiento (`esPlantilla`) y cada paquete guarda solo sus diferencias de requisitos. Honorarios, costos de Lymbika y precio propuesto son privados y solo los ven el cirujano dueño y el equipo. **Por qué colección nueva:** honorarios, costos e insumos no pueden vivir en `service-rate` (lo lee Public) y la plantilla por cirugía no es un precio. Repite solo las relaciones `medicalService`/`doctor` para la plantilla y el paquete nuevo.
- **Rutas** `/paquetes-cirugia/*` con los permisos de `case` (find/update): perfil (sale de la especialidad; dirección lo corrige en `ajuste-operacion.perfilesMedicos`, con bitácora), plantilla y protocolo (contenido solo lo aprueba dirección médica; hoy va vacío: «pendiente de dirección médica»), opciones/crear/guardar/enviar/aprobar del paquete, y del caso: ver, paquete/hospital/fecha de nacimiento, requisito, «Que Lymbika lo consiga», «Listo para operar» y documento.
- **Precio:** nunca cambia uno publicado. Si honorarios + costos no cuadran, tarea `decision_direccion` «Precio actual $X / precio propuesto $Y» para dirección. Solo `aprobar` con `cambiarPrecio: true` de dirección lo cambia, y queda en bitácora. Aprobar un paquete nuevo crea su `service-rate` (el paciente ve solo el total).
- **Hospitales:** se proponen del concepto «Paciente X» del precio (misma convención que la página), del servicio o de la plantilla, siempre «por confirmar».
- **Caso:** `case.paqueteCirugia` es el mismo `service-rate` de la cotización y la landing; el intake público acepta `paquete` (solo si es de ese procedimiento) y el caso nace con él. Requisitos = filas de `estudio` con `requisito`; estados Falta/Pedido/Recibido/Revisado/No aplica (motivo y autor). Sin fecha de nacimiento: «Falta fecha de nacimiento», no se supone menos de 40. «Listo para operar» solo lo marca el cirujano del caso y se quita solo (con bitácora y aviso) si cambia un requisito, el paquete, el hospital o la fecha. Los estados `falta`/`no_aplica` quedan fuera de snapshot, panorama y pendientes/vencidos de estudios.
- **Documentos:** por hospital; sin formato autorizado con archivo, «Falta formato» (EMA: F-CIR-GM-006 e indicaciones declarados, sin archivo). Indicaciones médicas en la consulta del caso (tipo nuevo que solo escribe este controller; guardar la consulta los conserva): avisos de alergias sin capturar, dos AINE, antibiótico sin duración, unidades raras y texto cortado, sin cambiar nada. Firma solo el cirujano; cambiar después quita la firma.
- **Cambios de esquema — para revisión de Adrián antes de fusionar** (todos aditivos):
  1. Nueva colección `paquete-cirugia` (`paquetes_cirugia`).
  2. `hospital.formatos` (json).
  3. `case.paqueteCirugia` (→ service-rate), `case.fechaNacimiento` (date, privado), `case.listoParaOperarEn`, `case.listoParaOperarPor` (privado).
  4. `estudio.estado` + `falta`, `no_aplica`; `estudio.requisito`, `estudio.noAplicaMotivo`, `estudio.noAplicaPor`.
  5. `ajuste-operacion.perfilesMedicos` (json) — no estaba en la lista aprobada; es donde dirección corrige el perfil.
- **Archivos compartidos tocados:** `case/controllers/case.ts` (intake acepta `paquete`), `consulta/controllers/consulta.ts` y `consulta/utils/consulta.ts` (conservar documentos de cirugía), `estudio/controllers/estudio.ts` (quitar «Listo»), `operacion/utils/snapshot.ts` y `panorama.ts` (excluir estados nuevos), semilla `sembrar-fase2.mjs` (datos sintéticos) y prueba 02 (folio P51 del doctor A).
- **Pruebas** (Node 22, Strapi local SQLite, puerto 1352): `probar.sh` pasada A OK; pasada B 110 archivos, 748 pasan y 1 omitida. Nuevas: unit `paquete-cirugia.test.ts` (13) e integración 51 (13). `tsc` limpio.
- **Falta (no se inventa):** archivos de formatos autorizados de cada hospital y el contenido del protocolo preoperatorio (dirección médica).
- **Rollback:** revertir el commit; las columnas nuevas quedan vacías y no afectan lo existente.

**Revisión de Adrián:** sin revisión de Adrián. Los cambios de esquema de arriba quedan marcados para su revisión antes de fusionar.

## 2026-12-27 — Paquetes de cirugía, Fase 1 (PR #122 y #183, sin fusionar, sin revisión de Adrián)
Autorización del Dr. Parra: «Autorizo avanzar con la Fase 1 en el backend del PR #122…». No se tocó inventario, facturación, cobros, integraciones externas ni la IA.
- **Permisos separados** (`Permisos` en el controller): capturar costos, consultar costos, consultar márgenes, autorizar precios y publicar.
  - Dirección (`nivelEquipo: direccion`) tiene los cinco.
  - Quien dirección autorice (`user.verCostosPaquetes`) captura y consulta costos, sin márgenes ni precios.
  - El resto del equipo ve hospitales, totales y qué falta; los médicos, nunca.
  - El campo nace apagado; `PUT /users/:id` lo descarta (`strapi-server.ts`) y solo lo cambia `PUT /paquetes-cirugia/permisos` (dirección; un médico de la red no puede recibirlo; queda en la bitácora).
  - Porcentajes y margen mínimo pasan de dirección médica a dirección (control financiero).
- **Cotizaciones versionadas** (`case.cotizaciones`, `utils/cotizacion.ts`):
  - `POST /paquetes-cirugia/caso/:caso/cotizacion` (equipo) congela conceptos, importe, hospital, vigencia escrita por quien emite y versión del precio;
  - emitir otra pide motivo y deja la anterior «reemplazada»;
  - cambiar el precio publicado crea una versión de precio (`costosLymbika.versionesPrecio`) y el caso dice «La cotización vN se respeta…».
- **Rentabilidad:** costos incompletos, costos vencidos (`vigenteHasta`), pérdida, margen insuficiente y rentable.
  - El margen mínimo en pesos y/o % lo configura dirección; sin él no hay «insuficiente» (no se supone umbral).
  - Pérdida o margen insuficiente piden una segunda confirmación con motivo, al aprobar y al cambiar el precio.
  - Con costos vencidos no se aprueba.
  - Costos por categoría: hospital, implantes, insumos, proveedores y otros, con quién y cuándo los actualizó.
- **Equipo quirúrgico:** referencias de 30 % (anestesiología), 20 % (primer ayudante) y 10 % (segundo ayudante) sobre honorarios, solo si participa. Dirección las cambia por cirugía o por paquete (`PUT /paquetes-cirugia/:id/porcentajes`).
- **Integridad del caso:** las dos vías cerradas.
  - `PUT /cases/:id` y `POST /cases` descartan paquete, cotizaciones, ajustes y autorización (`quitarDelPaquete` en `case.ts`).
  - `PUT /paquetes-cirugia/caso/:caso` valida procedimiento, cirujano, hospital del paquete y precio de ese hospital.
  - El caso hereda el procedimiento del paquete.
- **Lo propio del paciente** (`case.ajustesPaquete`, `POST …/caso/:caso/ajuste`): estudio (entra como requisito), material o equipo, sin tocar plantilla ni paquete.
- **Preparación administrativa ≠ autorización clínica:** la vista da `preparacion {completa, pendientes}` y `autorizacionClinica`. «Listo para operar» lo da solo el cirujano y solo con la preparación completa; el sistema nunca la da.
- **Reversión:** interruptor `PAQUETES_CIRUGIA` (apagado = 404, datos intactos) y guía en `docs/paquetes-reversion.md`, probada en un entorno aislado.
- **Esquema** (aditivo, solo los tres campos autorizados): `user.verCostosPaquetes` (boolean, privado, false), `case.cotizaciones` y `case.ajustesPaquete` (json, privados). Tipos regenerados.
- **Archivos compartidos:**
  - `case/controllers/case.ts`: descarta los campos del paquete; el intake respeta el interruptor.
  - `users-permissions/strapi-server.ts`: descarta `verCostosPaquetes` en `PUT /users/:id`.
  - Los dos `schema.json` y `sembrar-fase2.mjs`: precio sintético de otro cirujano.
- **Pruebas** (Node 22, Strapi local SQLite):
  - `probar.sh`: pasada A OK; pasada B con 110 archivos, 763 pasan y 1 omitida.
  - Unit `paquete-cirugia.test.ts`: 21 pruebas.
  - Integración 51 reescrita: permisos, rentabilidad, cotizaciones, ajustes, integridad, preparación vs. autorización.
  - `tsc` del backend: 0 errores.
  - Recorrido completo con datos sintéticos (capturas en `~/Desktop/fase1-captura/paquetes/fase1/`).
- **Rollback:** `PAQUETES_CIRUGIA=0` o revertir el código conservando los esquemas (ver la guía).

**Revisión de Adrián:** sin revisión de Adrián.

## 2026-12-28 — Agente proactivo del médico, fase 1 (rama `agente/proactivo-medico`, PR back #124 y front #187, borradores, sin fusionar)
Pedido del Dr. Parra: el asistente detecta, prepara, pregunta, ejecuta y avisa cómo terminó. El médico no llena, confirma. Todo detrás de `AGENTE_PROACTIVO_MEDICOS` (slugs de doctores separados por coma; sin la variable, apagado para todos).
- **A. Caso de cirugía completo (hecho y probado):** falta un estudio → aviso → «Sí, hazlo» (usa «Que Lymbika lo consiga») → tarea con responsable y fecha (2 días, nunca el día de la cirugía) → el equipo lo marca recibido → el aviso dice «Llegó… Falta que lo revises» → «Ya lo revisé». Reglas 4 y 5: «Ahora no» con cirugía a ≤ 72 h crea tarea urgente del equipo; tarea vencida avisa primero al responsable y a dirección y el médico ve «Va retrasado» con la nueva fecha.
- **B. Inicio con máximo 3 avisos por perfil (hecho y probado):** cirujano (lo que falta por cirugía), clínico (resultados sin revisar, pacientes que no volvieron), general (referidos: sin cita, ya valorado, ya operado). Solo sus pacientes.
- **C. Entrada única para preparar la cirugía (hecho y probado, foto no):** `GET/POST /avisos-medico/clinico/:caso`. Lado, nivel y alergias leídos de lo escrito o dictado, «por confirmar»; preguntas de una en una (máx. 3); si cambia un valor se borra su confirmación; «Igual que la última vez» solo copia lo no crítico; «Que lo llene mi asistente / Lymbika» con revisión del médico (`tarea.revisionMedico`).
- **D. Consulta con receta en ≤ 5 toques: no hecha.** Pasar lo dictado a receta depende del modelo y en local no hay llave (no se toca `.env`); no se pudo medir ni probar con honestidad.
- **Regla 1:** `aviso_medico` fuera de snapshot, Mi trabajo, Configuración y `/entregas` (`SIN_AVISOS_MEDICO`); correo `solo_panel`.
- **Esquema (aditivo, los 7 campos aprobados):** `entrega.tipo` += `aviso_medico`, `entrega.estadoAviso`, `entrega.pospuestoHasta`, `entrega.tarea`; `tarea.revisionMedico`; `consulta.faltantes`, `consulta.confirmaciones`; `case.confirmacionesClinicas` (privado).
- **Pruebas:** `probar.sh` 118 archivos, 823 pasan y 1 omitida; unit `avisos-medico` (10) y `clinico-cirugia` (8); integración 52 y 53; `tsc` y build local OK. Recorridos en Chrome a 390 px con datos sintéticos (capturas en `~/Desktop/agente-proactivo-fase1/`).
- **Limitaciones conocidas:** solo SQLite (sin probar en Postgres); los avisos y el aviso de retraso se calculan al abrir Inicio (sin cron); quien asiste al médico no ve avisos todavía; un aviso cerrado no se reabre si la condición vuelve; el interruptor es variable de entorno (sin pantalla); foto en la entrada única sin hacer.
- **Rollback:** quitar `AGENTE_PROACTIVO_MEDICOS` (todo apagado, datos intactos) o revertir los commits de la rama.

**Revisión de Adrián:** sin revisión de Adrián.

## 28-dic-2026 — Correcciones del agente proactivo del médico (rama `agente/proactivo-correcciones`, sin revisión de Adrián)
- Pedido del Dr. Parra tras fusionar #124/#187: alergias, «¿Ya se realizó?», urgente aunque haya 3, nivel solo en columna, tarea programada.
- Pruebas: unit `clinico-cirugia` (alergias, columna), `avisos-medico` (urgente); integración 54. La 52 cambió su tope a «máx. 3 sin contar urgentes» por la regla nueva.
- Suite: 119 archivos, 839 pasan y 1 se omite (3 corridas seguidas); una corrida anterior falló en la 52 sin causa clara (probablemente datos de una corrida interrumpida).
- No probado: Postgres, celular real, la tarea programada con el reloj real (se probó a mano con la ruta de pruebas), nivel fuera de columna en integración (solo unidad).

## 28-dic-2026 — Correcciones 2 del agente proactivo (rama `agente/proactivo-correcciones`, PR #125/#188, sin revisión de Adrián)
- Alergias con regla estricta (todas las frases pedidas por el Dr. Parra en `tests/unit/clinico-cirugia.test.ts`) y frase original junto al valor.
- Día de Ciudad Juárez en «¿Ya se realizó?», textos, claves y vencimientos (pruebas con 17:30 y 23:00 de Juárez en unit `cirugia-pasada.test.ts` e integración 54).
- Tareas: lo de salir o después nunca se propone; logística sin decirlo, desmarcada.
- `esColumna`: tobillo, cerclaje, conización y ganglio fuera.
- Prueba 52: la falla intermitente venía del orden de archivos de vitest (primero lo que falló y lo más lento). Reproducida corriendo la 54 antes de la 52 (7 fallas, mismos síntomas). Orden fijo por nombre en `vitest.config.ts`.

## 30-dic-2026 — Cuéntame la cirugía (rama `feat/cirugia-dictar-enviar`, sin revisión de Adrián)
- Pedido: el Dr. Parra dictó «L5-S1, cinco horas de quirófano…» y no pudo avanzar por falta de paquete y de precio autorizado.
- Hecho: solicitud sin paquete ni precio, dictado a hoja, una tarea de cotizar por caso. Esquema aditivo: `case.solicitudCirugia` (json privado).
- `probar.sh`: 129 archivos, 902 pasan y 1 se omite. No probado: el modelo real (sin llave en local, solo simulado), Postgres ni celular real.

## 30-dic-2026 — Carátula del médico general (`feat/caratula-medico-general`)
- Hecho: `/cuenta-medico` (lugares, conteo, hoy y periodo), `lugar` en `POST /consultas`, prueba 63 y unitarias.
- Falta: que dirección confirme el acuerdo del médico de R+C y que esté ligado a su farmacia. Revisión de Adrián.
