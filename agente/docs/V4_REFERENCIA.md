# Especificación V4 — transcripción del documento original

La atribución de desarrollo a Adrián queda sustituida por Dr. Parra (dirección y aprobación) y Claude Code (implementación). Adrián participa como consejero técnico: revisa diagnóstico, diffs, seguridad y despliegues, pero no ejecuta el desarrollo. Las demás funciones se mantienen.

ESPECIFICACIÓN V4  /  01

Lymbika Assistant

Especificación de arranque y evolución | 25 de noviembre de 2026

Un asistente general. Un servidor MCP privado y modular. Un motor operativo independiente de la IA.

Decisión de arquitectura

Comenzar con un solo agente general (Claude Agent SDK) y herramientas agrupadas por dominio. Sin subagentes ni microservicios adicionales al inicio. Reutilizar el dashboard, Strapi y Railway; ejecutar reglas, cálculos, permisos y tareas mediante servicios determinísticos. El MCP es la interfaz de herramientas, no el motor de procesos ni la fuente de verdad.


| Componente | Responsabilidad |
| --- | --- |
| Lymbika Assistant | Una interfaz, sesiones separadas por usuario, interpretación de solicitudes y selección de herramientas autorizadas. |
| Lymbika MCP | Servidor privado, inicialmente en el mismo proceso del asistente; módulos de salud, farmacia, ventas, administración y conocimiento. |
| Motor operativo | Servicios de negocio, tareas persistentes, reglas, aprobaciones, colas, auditoría y trabajadores de ejecución. |
| Fuentes e interfaces | Strapi y sistemas autorizados; dashboard existente y WhatsApp interno. El dashboard funciona sin IA. |


Resultado esperado

Cada colaborador puede preguntar, dar instrucciones, compartir notas de voz o documentos y conocer el estado de sus actividades. El asistente registra, asigna, da seguimiento y verifica resultados sin duplicar captura ni exigir que el equipo aprenda a utilizar varios sistemas.

Alcance y límites

Reemplaza la arquitectura de dos agentes de la V3 (25/11/2026) y conserva el alcance clínico-operativo de la V2 (24/11/2026). Las páginas 5–8 describen capacidades objetivo, no requisitos de liberación simultánea. El MVP y sus puertas de salida se definen en las páginas 10–11. No acredita que las integraciones estén implementadas.

Contenido: 02–04 experiencia, equipo y datos · 05–08 dominios funcionales · 09 controles · 10–11 MVP, MCP y evolución.

ESPECIFICACIÓN V4  /  02

Especificación maestra: experiencia del usuario

Una interfaz, tres modalidades


| Modalidad | Experiencia |
| --- | --- |
| Chat del dashboard | Conversación autenticada, historial, enlaces a registros, tarjetas de tareas y aprobaciones. Es el canal principal para información sensible. |
| WhatsApp interno | Texto y voz para captura rápida y avisos mínimos; enlaces autenticados al dashboard para detalles sensibles y aprobaciones de alto riesgo. |
| Proactiva | Resumen de jornada, recordatorios y excepciones; el usuario no necesita iniciar una conversación. |


Flujo de una solicitud

1. Autenticar al usuario y resolver su ámbito de acceso. 2. Interpretar la instrucción y localizar entidades con herramientas autorizadas. 3. Consultar datos vigentes. 4. Validar y ejecutar o presentar una propuesta. 5. Confirmar el resultado real y enlazar el registro. 6. Registrar seguimiento y dependencias en el motor operativo.

Ejemplos de uso cotidiano


| Usuario / instrucción | Respuesta o acción esperada |
| --- | --- |
| Valeshka: ¿Qué falta en farmacia y qué consultas tenemos hoy? | Existencias registradas, pedidos pendientes, agenda y tareas priorizadas; indicar fecha de actualización. |
| Marco: Actualiza el caso 0142; ya se recibió la BH. | Identificar el caso, registrar recepción sin interpretación clínica y mantener el pendiente restante. |
| Ventas: Entregué brochure a un especialista. | Registrar actividad, identificar médico, programar seguimiento y actualizar oportunidad si corresponde. |
| Dirección: ¿Qué está detenido esta semana? | Vista transversal de bloqueos, responsables, impacto y decisiones, con enlaces a evidencia. |


Reglas de interacción

No exigir comandos especiales ni formularios duplicados. Preguntar únicamente por datos indispensables; no adivinar identidades. Distinguir siempre “propuesto”, “pendiente”, “ejecutado”, “entregado” y “verificado”. Mostrar fuente, vigencia y responsable. Permitir correcciones y edición manual. Una respuesta conversacional no equivale a una acción confirmada.

ESPECIFICACIÓN V4  /  03

Especificación maestra: equipo y responsabilidades

La configuración se realiza por usuario, rol, establecimiento y ámbito de acceso; una persona puede tener múltiples funciones. Los responsables siguientes son la propuesta inicial y deben validarse con Dirección.


| Responsable | Cobertura del asistente |
| --- | --- |
| Valeshka | Farmacia integral: ventas, pedidos, recetas, inventario, proveedores, consultas, enfermería y membresías. Coordinación operativa, difusión, llamadas, pacientes y seguimiento del equipo. |
| Marco | Asistente de salud de casos de los especialistas; seguimiento de consultas, estudios, hospitalizaciones, cirugía, cotizaciones, pacientes y apoyo administrativo. Prospección médica cuando le sea asignada. |
| Omar | Estudios y laboratorios, costos y disponibilidad de proveedores, cotizaciones, pendientes quirúrgicos y catálogo autorizado. |
| Dra. Calleros | Coordinación médica, referencias, validación de protocolos y decisiones clínicas bajo su competencia. |
| Rosa | Administración, conciliaciones, documentación financiera y excepciones; distribución de funciones a validar. |
| Adrián | Consejero técnico: revisa integraciones, incidencias, seguridad y despliegues; no ejecuta el desarrollo. Sin acceso clínico por defecto. |
| Ventas B2B | Maquilas y otras empresas, instituciones, reuniones, propuestas, negociación, contratación y activación. |
| Red médica | Especialistas, entrega de brochures, reuniones, incorporación, referencias y seguimiento comercial. |
| Dirección | Objetivos, asignaciones, resultados, decisiones, estrategia, recursos y supervisión transversal. |


Bandeja individual y supervisión

Cada integrante visualiza agenda, tareas propias, solicitudes recibidas, dependencias, aprobaciones y resultados. Valeshka tiene visibilidad transversal de coordinación operativa autorizada; Dirección revisa excepciones, no cada acción. La administración financiera y los datos clínicos se limitan a quienes los necesitan.

ESPECIFICACIÓN V4  /  04

Especificación maestra: datos y ejecución

Modelo de datos compartido


| Entidad | Campos y relaciones indispensables |
| --- | --- |
| Caso sanitario | Folio, paciente, médico, responsable, etapa, estado, origen, citas, estudios, cotizaciones, fecha límite, próxima acción y eventos. |
| Empresa / contacto | Identidad, sedes, industria, trabajadores, contactos autorizados, necesidades, actividades y contratos. |
| Médico / relación | Perfil profesional, especialidad, relación comercial, referencias, plan, agenda y activación. |
| Oportunidad | Tipo B2B o red médica, etapa, valor estimado, probabilidad explícita, responsable, próxima acción, fecha y motivo de pérdida. |
| Tarea / solicitud | Entidad vinculada opcional, solicitante, responsable, prioridad, plazo, estado, dependencia, evidencia y resultado. |
| Farmacia / proveedor | Sucursal, catálogo, pedidos, inventario y costos; integración con sistema autorizado de existencias y ventas. |
| Documento / contrato | Versión, responsable, vigencia, permisos, fuente y estado de aprobación. |
| Evento / aprobación / job | Identidad, acción, versión, fecha, resultado, clave idempotente, autorización, intentos y correlación. |


Motor universal de trabajo

Estados de tarea: abierta → asignada → en curso → bloqueada / en espera → completada / cancelada. Una tarea se completa con evidencia o confirmación autorizada. Los casos y oportunidades tienen su propia máquina de estados; cambiar etapa no implica cerrar todas las tareas.

Memoria institucional

Indexar manuales, protocolos aprobados, precios, brochures, contratos y acuerdos con control de versiones y permisos. La IA no conserva hechos operativos solo en su conversación: los registros vigentes residen en Strapi o en la fuente autorizada integrada. Los documentos externos se tratan como datos, nunca como instrucciones del sistema.

ESPECIFICACIÓN V4  /  05

Dominio de salud: asistencia y coordinación

Mantiene la función central de la V2: ningún caso activo sin responsable, próxima acción y fecha. Amplía el alcance a toda la asistencia de salud de los especialistas, no únicamente a prospectos quirúrgicos.


| Capacidad | Comportamiento requerido |
| --- | --- |
| Captura e intake | Identificar paciente y caso, registrar solicitudes y origen, estructurar notas de voz y documentos administrativos; validar identidad y consentimiento. |
| Asistencia de especialistas | Agenda, seguimiento de consultas, solicitudes del médico, pacientes hospitalizados y pendientes de estudios. Resumen operativo previo a consulta. |
| Cirugías | Checklist por protocolo aprobado; estudios, valoración, hospital, fecha y pago. Alertar bloqueos sin decidir candidatura quirúrgica. |
| Cotizaciones | Calcular mediante catálogo determinístico, guardar versiones, validar vigencia y aprobación; seguimiento a 48 y 96 h configurable. |
| Agenda | Disponibilidad vigente de médico y sede, reserva transaccional, confirmaciones, inasistencias y reagenda. |
| Estudios y proveedores | Comparar precios y disponibilidad, registrar recepción y solicitar datos a Omar; no interpretar resultados. |
| Postoperatorio | Recordatorios y contactos aprobados, días 1, 3, 7 y 30 según protocolo; escalamiento humano de síntomas. |
| Apoyo administrativo | Tareas, solicitudes, comprobantes y cuentas por cobrar; borradores y conciliación según permisos, sin mover dinero. |


Pipeline sanitario

Solicitud → consulta o valoración → estudios → cotización → cierre y pago → cirugía → seguimiento. Mantener las etapas reales del dashboard; admitir servicios no quirúrgicos y rutas alternativas. No forzar una consulta a convertirse en cirugía. Registrar cierre, pérdida y motivo de manera explícita.

Límites clínicos

No diagnostica, prescribe, modifica tratamientos, interpreta estudios, decide candidatura ni autoriza altas. Toda señal de alarma se deriva a una persona responsable mediante protocolo y ruta de urgencias aprobados; exigir acuse y escalamiento alterno si no hay respuesta.

ESPECIFICACIÓN V4  /  06

Dominio de farmacia y rutinas operativas

Farmacia integral


| Módulo | Acciones |
| --- | --- |
| Atención y ventas | Consultas, pedidos, llamadas, ventas, devoluciones y corte; consultar fuente de punto de venta. |
| Inventario | Existencias por sucursal, lotes, caducidades, mínimos y alertas; propuestas de reposición. |
| Medicamentos y compras | Consulta de catálogo y precio autorizado, pedidos y comparativas de proveedor; aprobación de compra y dispensación conforme a procedimiento. |
| Servicios y membresías | Enfermería, atención primaria, servicios a domicilio, renovaciones y utilización. |
| Canalización | Crear referencias y seguir su evolución hasta consulta, estudio o procedimiento, según pertinencia clínica. |


Farmacia+ y R+C Farma deben conservar sus propias existencias, precios, permisos y políticas comerciales. El agente no sustituye el sistema de inventario ni el responsable sanitario; informa antigüedad de datos y no confirma stock sin fuente vigente.

Rutinas operativas


| Disparador | Resultado |
| --- | --- |
| Inicio de jornada | Agenda, pendientes, casos bloqueados y faltantes por responsable. |
| Caso sin acción / vencido | Crear o actualizar una tarea única, escalamiento según riesgo. |
| 48 / 96 h de cotización | Seguimiento autorizado; detener si se respondió, rechazó o retiró consentimiento. |
| Antes de cita / cirugía | Confirmación y checklist aprobado; no declarar aptitud clínica. |
| Cierre diario y semanal | Actividad registrada, casos avanzados, pendientes, incidencias, reportes por persona. |


Indicadores

Casos activos sin próxima acción; tiempo a cotización; consultas atendidas; inasistencia; conversión por cohortes; cirugías realizadas únicas por fecha; tiempo de resolución; pedidos surtidos y faltantes. Medir por nodo, canal y responsable, con definiciones consistentes.

ESPECIFICACIÓN V4  /  07

Dominio comercial: empresas e instituciones

Objetivo: adquirir y activar clientes B2B en México —maquiladoras, otras empresas, hospitales, instituciones y municipios— y mantener la relación hasta renovación o expansión. El agente prepara y coordina; no firma contratos ni compromete precios o recursos.

Pipeline B2B


| Etapa | Evidencia / próxima acción |
| --- | --- |
| Identificada y calificada | Empresa, giro, ubicación, tamaño, contacto y encaje con servicios. |
| Contacto iniciado | Canal y actividad registrados; fecha de seguimiento. |
| Reunión / diagnóstico | Minuta, necesidades, decisores, presupuesto o proceso de compra si se conoce. |
| Propuesta entregada | Documento versionado, precio autorizado, destinatario y fecha de respuesta. |
| Negociación | Objeciones, requisitos, cambios autorizados y responsables. |
| Contrato firmado | Documento y vigencia verificados; no confundir promesa con venta. |
| Implementación / cliente activo | Crear tareas de entrega a operación: alcance, sedes, responsables, elegibilidad, onboarding y SLA. |
| Renovación / expansión | Utilización, satisfacción, incidencias, fecha de renovación y oportunidades adicionales. |


Acciones del agente

Investigar prospectos con fuentes permitidas, deduplicar empresas, preparar rutas de contacto, mensajes y propuestas, generar minutas desde voz, programar reuniones y seguimientos, recuperar oportunidades detenidas y organizar requisitos de contratación. Enviar mensajes externos solo bajo políticas autorizadas, respetar bajas y límites de contacto. En licitaciones, registrar requisitos y fechas sin asumir elegibilidad.

Métricas

Contactos efectivos, reuniones realizadas, propuestas entregadas, tasa de avance, valor potencial versus contratado, MRR contratado, MRR activo, tiempo de cierre, clientes activos, renovación y utilización. Las probabilidades y valores estimados deben identificarse como tales; no contabilizarlos como ingresos reales.

ESPECIFICACIÓN V4  /  08

Dominio comercial: especialistas y red médica

Dos pipelines distintos


| Adquisición | Activación y relación |
| --- | --- |
| 1. Especialista identificado y calificado. | 1. Documentación y condiciones validadas. |
| 2. Contacto establecido. | 2. Perfil digital, agenda y catálogo habilitados. |
| 3. Brochure entregado (fecha y versión). | 3. Equipo de asistencia asignado. |
| 4. Reunión realizada y necesidades. | 4. Primer paciente o referencia atendida. |
| 5. Propuesta y negociación. | 5. Productividad, satisfacción y retención. |
| 6. Contratación o cierre perdido. | 6. Renovación, expansión o baja. |


Registro comercial y visitas

El ejecutivo debe poder registrar una visita por voz: médico, especialidad, lugar, fecha, brochure entregado o pendiente, interés, objeciones, compromiso y siguiente contacto. Si no identifica con certeza al médico, se conserva como borrador. Una visita no equivale a brochure entregado; un brochure no equivale a contratación.

Médicos de primer contacto

Mantener un flujo diferenciado para quienes refieren pacientes y activan protocolos, aunque no contraten un plan de asistencia. Registrar origen, referencias, estado y respuesta al médico cuando proceda, con consentimiento y acceso limitado. Cualquier esquema de incentivos requiere revisión legal, ética y administrativa; el agente solo calcula reglas autorizadas, no decide ni paga incentivos.

Activación comercial → operación

Al contratar a un especialista, crear tareas de alta, documentación, agenda, presencia digital y asignación de asistente de salud. El dominio operativo recibe el expediente sin duplicar datos. Si la actividad disminuye, el asistente prepara un plan de retención y solicita información a Operaciones.

Indicadores y reporte

Brochures entregados y pendientes; reuniones realizadas; propuestas; médicos contratados y activados; mensualidades vigentes; pacientes atendidos y referencias; tiempo hasta primera actividad; renovaciones. Reporte semanal por especialidad, ejecutivo, nodo y próxima acción.

ESPECIFICACIÓN V4  /  09

Confiabilidad, autonomía y seguridad

Stack: TypeScript, Strapi y base de datos vigente, Railway, Claude Agent SDK y MCP privado en el mismo proceso del asistente. Separar herramientas de servicios de negocio; el worker durable no depende del modelo. Validar SDK y contratos API antes de implementar.


| Control obligatorio | Implementación esperada |
| --- | --- |
| Persistencia y recuperación | Cola durable; job con estado, intentos y fecha. Reconciliador de tareas vencidas; reintentos con backoff, límite y cola de excepciones. |
| Efectos externos | Idempotencia, deduplicación de webhooks, verificación del proveedor y reconciliación antes de reintentar un envío incierto. Outbox transaccional donde aplique. |
| Concurrencia | Bloqueo o versión de registro; reserva de agenda atómica y validación de estado antes de ejecutar. |
| Permisos y aprobaciones | Backend aplica identidad, alcance y riesgo; aprobación vinculada a parámetros y versión, con caducidad. Hooks complementarios, no única barrera. |
| Auditoría y monitoreo | Eventos correlacionados, acceso restringido, alertas de errores, backlog, latencia y costo; evitar datos sensibles en logs. |
| Continuidad | Dashboard manual independiente del modelo; interruptor de autonomía por función; backups y simulacros de restauración. |
| Seguridad de datos | Minimización, cifrado, secretos gestionados, retención, borrado, control de acceso y revisión legal de proveedores y transferencias. |


Matriz de autonomía

Nivel 0: lectura y reportes. Nivel 1: propone cambios y requiere aprobación. Nivel 2: ejecuta acciones rutinarias autorizadas y registra. Nivel 3: autonomía limitada con auditoría y autorización expresa. Lecturas y tareas internas de bajo riesgo pueden automatizarse antes; mensajes externos, cambios sensibles y compromisos requieren políticas específicas. Decisiones clínicas y movimientos de dinero permanecen humanos.

Antes de datos reales: consentimiento y aviso aplicables, revisión contractual del proveedor de IA, acceso por rol, canal seguro, escalamiento clínico y pruebas con datos sintéticos. No prometer disponibilidad ni latencia sin medición.

ESPECIFICACIÓN V4  /  10

Plan de arranque: alcance y aceptación

Orden de entrega y puertas de salida


| Fase | Entregable / puerta de salida |
| --- | --- |
| 0 · Preparación | Auditar código, datos, permisos y APIs; identificar responsables y registros activos; probar con datos sintéticos. No duplicar el dashboard. |
| 1 · Corte vertical | Chat autenticado + MCP + tareas + bitácora + cola durable. Consultar caso, registrar actividad y asignar tarea; repetir con oportunidad comercial. |
| 2 · MVP interno | Casos y dos pipelines comerciales, farmacia básica (consulta de datos disponibles y tareas), voz, bandeja y reportes por rol. Piloto y validación de privacidad. |
| 3 · Integraciones | Agenda, cotizaciones, inventario, documentos, correo y WhatsApp externo. Solo con fuentes verificadas y controles de efectos externos. |
| 4 · Evolución | Autonomía por riesgo, inteligencia financiera y comercial avanzada; separar agentes solo si métricas demuestran beneficio. |


Pruebas de aceptación obligatorias

Para MVP: A. Captura sanitaria y comercial sin duplicados. B. Acceso por rol denegado correctamente. C. Reinicio conserva tareas. D. Caída de IA permite operar manualmente. E. Identidad ambigua no modifica registros. F. Reporte coincide con registros. G. Seguimiento y entrega comercial verificables. Antes de integraciones: envíos inciertos sin duplicar, agenda sin doble reserva, precios exactos y escalamiento clínico con acuse.

Metas iniciales propuestas

Metas de piloto: cero tareas aceptadas perdidas, cero accesos indebidos y 100% de cambios auditables en pruebas. Medir horas de captura, uso diario por rol, correcciones, latencia p95, costo y errores. Probar recuperación y permisos antes de habilitar escrituras autónomas. Fijar SLA y metas de productividad tras obtener línea base.

Fuera del MVP

No desarrollar subagentes, CRM independiente, campañas automáticas, pagos, pronósticos ni integraciones sin fuente validada. No fijar un plazo de producción sin revisar el repositorio. El MVP ya incluye ventas B2B y red médica, no solo salud.

ESPECIFICACIÓN V4  /  11

MCP inicial y decisiones de ingeniería

Exponer herramientas pequeñas, tipadas y limitadas al dominio y permiso de la solicitud. El asistente no obtiene credenciales de Strapi ni acceso genérico a SQL, terminal o archivos.

Catálogo inicial (nombres propuestos)


| Herramientas | Función y permiso inicial |
| --- | --- |
| buscar_registros / leer_registro | Lectura de casos, médicos, empresas y oportunidades; filtros y campos autorizados. |
| listar_tareas / crear_tarea / cerrar_tarea | Tareas internas: responsable, plazo, vínculo y cierre con evidencia. |
| crear_oportunidad / crear_caso | Alta mínima con identidad verificada y deduplicación; confirmar antes de guardar. |
| registrar_actividad | Nota de seguimiento, visita, brochure o reunión; confirmar identidad y conservar fuente. |
| proponer_actualizacion | Cambio de etapa o dato sensible; no aplica el cambio hasta aprobación y validación. |
| consultar_resumen / buscar_documento | Reportes calculados y documentos vigentes; fuente, fecha y enlace. |
| consultar_catalogo | Lectura de precio o existencia solo si existe fuente autorizada y vigente. |


Contrato de ejecución

El backend inyecta identidad y ámbito (no los elige el modelo). Toda escritura exige esquema validado, ID de registro, versión esperada cuando aplique y clave idempotente; retorna estado, ID de operación, evidencia y error tipado. Aprobaciones con vigencia y revalidación. Los jobs programados llaman servicios directamente; MCP no es una cola. Límites de pasos, tiempo y costo por solicitud; sin encadenamientos indefinidos.

Cuándo incorporar otro agente

Evaluar primero mejorar herramientas, contexto y reglas. Separar ventas u otro dominio si pruebas repetidas muestran mejor precisión, latencia o aislamiento sin aumentar fallos ni costo de forma injustificada. Reutilizar los servicios y herramientas MCP con permisos independientes; mantener una sola interfaz y una única fuente de verdad.

Primer trabajo de desarrollo

Claude Code, con revisión de Adrián: inventario de APIs y modelos existentes, autenticación, MCP privado y corte vertical. Marco y Valeshka: validar casos, tareas y captura de farmacia. Omar: validar catálogo. Dirección: definir etapas B2B y red médica. Administración y coordinación médica: validar accesos, consentimiento y escalamiento. Usar datos sintéticos hasta aprobación de seguridad.