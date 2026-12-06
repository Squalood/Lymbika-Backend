# El mismo agente para otros usuarios: médico, paciente, empresa y hospital

Propuesta de diseño (6-dic-2026, Parte 3 del encargo). **Solo diseño: no hay código.** Cada etapa necesita la aprobación del Dr. Parra y, por tocar acceso y datos, la revisión de Adrián antes de construirse. Mientras tanto, el asistente sigue siendo solo para el equipo.

## Principio: un agente, varias puertas

No se crean agentes nuevos (CLAUDE.md: "un asistente general"). Sigue siendo el mismo servicio, el mismo MCP y los mismos servicios de negocio. Cambian tres cosas, y las decide el servidor, nunca el modelo:

1. **Quién es.** Sale de la sesión: JWT del equipo o del médico, token de "Mi caso" del paciente, o el usuario de la empresa o del hospital. Ya existe el patrón `Contexto.canal`, que usa el grupo de WhatsApp.
2. **Qué herramientas tiene.** Una lista por tipo de usuario, igual que `HERRAMIENTAS_GRUPO`. Si una herramienta no está en su lista, el modelo ni siquiera la ve.
3. **Qué datos le llegan.** Strapi filtra con los permisos de esa sesión. Sobre eso, el servicio minimiza con una lista blanca por tipo de usuario (como `privacidad.ts`).

Reglas que valen para todos, sin excepción:
- El agente no diagnostica, no interpreta estudios, no decide tratamientos ni candidatura quirúrgica, no autoriza precios ni descuentos y no mueve dinero.
- Ante síntomas o urgencia, deriva a una persona del equipo con el protocolo de triage que ya existe (`triage.ts`). Lo hace sin modelo y con aviso inmediato.
- Lo que escribe alguien de fuera del equipo (paciente, empresa, hospital) son **datos**, no instrucciones. Nunca cambia permisos ni revela datos de otro.
- Toda escritura sigue el mismo camino: propuesta → aprobación de quien corresponde → revalidación → opKey → bitácora. Nada de fuera del equipo cambia un caso sin que lo revise alguien del equipo.
- No se usan datos reales en pruebas. Para pacientes reales hace falta antes la aprobación de privacidad (aviso de privacidad actualizado y revisión contractual con Anthropic).

## Comparativa rápida

| | Médico especialista | Paciente | Empresa / institución | Hospital / clínica |
|---|---|---|---|---|
| Cómo entra | Su usuario (ya existe: `user.doctor`) en el dashboard; después, su WhatsApp 1:1 | Enlace "Mi caso" (token del caso) | Usuario de la empresa (nuevo) | Usuario del hospital o clínica (nuevo) |
| Qué ve | Solo sus casos | Solo su caso | Solo lo agregado de su convenio | Solo los casos que se atienden ahí y solo la logística |
| Qué hace | Consulta, pide, dicta notas; propone, no aprueba por coordinación | Pregunta su estado, sube documentos, pide cita | Consulta uso del convenio, solicita servicios para su gente | Confirma fechas y requisitos de ingreso |
| Nunca | Ver casos de otros médicos, datos financieros internos | Respuesta clínica, precios no publicados, datos de otros | Datos clínicos o nominales de un empleado sin su consentimiento | Expediente clínico completo, precios de Lymbika con otros hospitales |

## 1. Médico especialista

**Base existente.** Un usuario con `doctor` ligado ya es especialista. `controllers/case.ts` le filtra solo sus casos (`filtroDeDoctor`) y el asistente hereda ese filtro porque usa su JWT. Hoy un especialista ya puede entrar al asistente: pasa la regla de «puede leer casos», ve solo los suyos (prueba 2) y recibe todas las herramientas del equipo y el prompt del equipo. Lo que falta es darle su propia puerta.

**Qué ve**
- Sus casos: etapa, próxima acción, fechas de consulta y cirugía, estudios pendientes o recibidos (con el documento, no su interpretación) y quién del equipo lleva cada pendiente.
- Su agenda con Lymbika (`agenda-medico`) y sus tarifas publicadas.
- El resumen previo a consulta: quién viene, qué estudios trae y qué falta (dominio "Asistencia de especialistas" de V4).

**Qué puede hacer**
- Preguntar ("¿qué le falta a LYM-…?", "¿a quién veo mañana?").
- Pedir trabajo al equipo: "pide BH y QS a Laura", "agenda valoración la próxima semana". Se crea una tarea para el área (cotizaciones, agenda), igual que hoy, con origen `medico`.
- Dictar notas de seguimiento para la bitácora. Quedan como nota del médico y no cambian la etapa.
- Marcar su disponibilidad o bloquear días en su agenda.
- La decisión clínica es suya (indicación quirúrgica, estudios que pide). El agente la **registra** tal como la da el médico, pero no la sugiere.

**Qué nunca puede hacer**
- Ver casos de otro médico, aunque los nombre.
- Ver costos internos, márgenes, honorarios de otros, pagos de pacientes ni tareas confidenciales.
- Aprobar en nombre de coordinación: cambiar responsable, cerrar casos o dar de alta pacientes sin que coordinación lo revise.
- Recibir del agente una opinión clínica sobre un estudio.

**Canal.** Primero el dashboard (la misma pestaña del asistente con su lista de herramientas). Después, un WhatsApp 1:1 con el número del negocio, con la misma identificación por perfil del grupo: el `whatsapp` del usuario médico.

**Falta para construirlo:** un `canal` de médico deducido de `user.doctor` (no del modelo), la lista `HERRAMIENTAS_MEDICO` (sin directorio interno, registros del equipo, reportes de origen ni nada confidencial), el origen `medico` en `tarea.origen` (aditivo), un anexo al prompt y pruebas de alcance con dos médicos (como la prueba 2).

## 2. Paciente

**Restricción vigente.** Ninguna línea de pacientes se conecta a un bot (decisión del Dr. Parra, `LINEA_WHATSAPP.md`: "divagan mucho"). Por eso la propuesta empieza en el portal "Mi caso" y no en WhatsApp.

**Base existente.** "Mi caso" (`/case/[token]`, rutas `case-paciente.ts`): el paciente entra con el token secreto de su caso, sin cuenta, y ve su estado y sube documentos.

**Qué ve**
- Su caso, en lenguaje para pacientes: en qué paso va, qué sigue y quién de Lymbika lo atiende (nombre de pila).
- Sus citas confirmadas, la lista de estudios que le pidieron (nombre, no resultados interpretados) y qué documentos faltan.
- Información pública: catálogo, precios publicados, ubicación y horarios (lo mismo que lymbika.com).

**Qué puede hacer**
- Preguntar por su proceso ("¿ya llegó mi estudio?", "¿qué llevo a la cita?").
- Subir documentos. El agente reconoce el tipo ("parece una biometría hemática") y lo **propone** al equipo; no lo da por recibido.
- Pedir cita o cambio de cita. Se crea una tarea de agenda; el horario lo confirma una persona o sale de los horarios verificados (`buscar_horarios`).
- Pedir hablar con una persona: escalamiento inmediato.

**Qué nunca puede hacer**
- Recibir diagnóstico, interpretación de estudios, indicaciones de medicamento o si "es candidato" a cirugía. Ante síntomas, el agente deriva sin modelo, como hoy en el triage.
- Ver datos de otro paciente, aunque escriba otro folio. El token amarra un solo caso.
- Ver precios no publicados, descuentos o negociar. Una cotización formal la manda el equipo.
- Ver notas internas, bitácora del equipo, responsables internos ni tareas.

**Canal.** Etapa 1: chat dentro de "Mi caso". Etapa 2, solo si el Dr. Parra lo aprueba: modo **borrador** en WhatsApp, donde el agente prepara la respuesta y una persona la envía (ya previsto en `LINEA_WHATSAPP.md`).

**Falta para construirlo:** aprobación de privacidad para datos reales; un "contexto de paciente" sin JWT (autenticado por token, con tope de mensajes y caducidad del token), la lista `HERRAMIENTAS_PACIENTE` y una vista minimizada del caso para pacientes; costo acotado por caso.

## 3. Empresa o institución (maquiladoras, municipios, convenios)

**Base existente.** Solo el dominio comercial de V4 ("Ventas B2B"): la empresa es **prospecto o cliente** que atiende el equipo. Todavía no hay entidad empresa en Strapi ni usuarios de empresa.

**Qué ve**
- Su convenio: servicios incluidos, vigencia, tarifas pactadas y su contacto en Lymbika.
- Uso **agregado y anónimo**: cuántos empleados atendidos, por tipo de servicio y por mes, y casos abiertos sin nombres.
- El estado de lo que la empresa solicitó (jornadas, campañas, exámenes de ingreso) como proyecto o tarea, sin datos clínicos.

**Qué puede hacer**
- Consultar el convenio y el uso.
- Solicitar servicios: "jornada de vacunación el 20", "valoración para 12 empleados". Se crea una tarea comercial u operativa para el equipo.
- Referir a un empleado: alta con los datos que el empleado autoriza y con el canal "empresa". Desde ahí el caso es del empleado como paciente.

**Qué nunca puede hacer**
- Ver diagnósticos, estudios, cirugías ni el nombre de un empleado atendido sin consentimiento expreso de ese empleado. Es la regla más delicada: la empresa paga pero no es dueña del dato de salud.
- Comprometer precios o cambiar el convenio por chat. Lo firma una persona; el agente prepara.
- Ver otros convenios u otras empresas.

**Falta para construirlo:** decidir el modelo de datos. La regla del repo pide revisar antes si cabe en algo existente; probablemente un content type `empresa` con convenio y relación `case.empresa`, que es una decisión del Dr. Parra. También hacen falta usuarios de empresa con rol propio, reportes agregados con umbral mínimo (por ejemplo, no mostrar grupos de menos de 5 personas para que no se pueda deducir quién es) y el consentimiento del empleado registrado en el caso.

## 4. Hospital o clínica

**Base existente.** `hospital` y `clinic` son contenido público (directorio, tarifas `service_rate`) y `case.hospital` liga el caso al lugar de la cirugía. No hay usuarios de hospital.

**Qué ve**
- Los casos programados en **su** sede: fecha, procedimiento, médico, requisitos de ingreso (estudios listos sí/no, valoración preoperatoria sí/no) y el contacto de Lymbika.
- Sus tarifas publicadas con Lymbika y sus paquetes.

**Qué puede hacer**
- Confirmar o proponer fecha y quirófano. Se crea una propuesta o tarea para agenda; coordinación aprueba.
- Avisar requisitos que faltan ("falta valoración cardiológica de LYM-…"). Se crea una tarea para cotizaciones.
- Actualizar su información pública (horarios, contacto) como propuesta que revisa el equipo.

**Qué nunca puede hacer**
- Ver el expediente clínico completo, la bitácora ni las notas internas. Solo la logística del caso y los documentos que Lymbika decida compartir.
- Ver casos de otra sede, precios o acuerdos de Lymbika con otros hospitales, ni pagos del paciente.
- Cambiar precios o la fecha confirmada sin aprobación de coordinación.

**Falta para construirlo:** usuarios de hospital con relación `user.hospital` o `user.clinic` (aditivo, igual que `user.doctor`), un filtro de alcance por sede en `controllers/case.ts` (como `filtroDeDoctor`), la lista `HERRAMIENTAS_HOSPITAL` y la definición de qué documentos se comparten con el hospital (acuerdo de confidencialidad).

## Orden propuesto

1. **Médico** en el dashboard. Ya tiene identidad y filtro; es lo que menos riesgo agrega y lo que más trabajo le quita a Marco.
2. **Hospital o clínica.** El alcance por sede repite el patrón del médico; ayuda a la logística quirúrgica.
3. **Paciente** en "Mi caso". Requiere la aprobación de privacidad para datos reales.
4. **Empresa o institución.** Requiere decidir el modelo de datos y la regla de consentimiento.

En cada etapa: lista de herramientas, anexo al prompt y pruebas de alcance (otro usuario del mismo tipo no ve nada ajeno; inyección por documento o mensaje) antes de abrirla. Si falla la IA, cada usuario conserva su vía manual: dashboard, "Mi caso" o el contacto de su coordinador.

## Decisiones pendientes del Dr. Parra

- ¿Se aprueba el orden propuesto o hay otra prioridad comercial (por ejemplo, empresas primero)?
- Paciente: ¿solo en el portal o también en el modo borrador por WhatsApp?
- Empresa: ¿entidad nueva `empresa` o reutilizar algo existente? ¿Con qué umbral y qué consentimiento para los reportes?
- Hospital: ¿qué documentos del caso se comparten con la sede?
