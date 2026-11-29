Autorizo la fase 1 de Lymbika Assistant en el repositorio Squalood/Lymbika-Backend, rama agente/fase-0. Lee primero el CLAUDE.md del repositorio, agente/CLAUDE.md y agente/docs/DIAGNOSTICO_FASE0.md. Como primer commit, guarda este mensaje completo como agente/docs/FASE1_ALCANCE.md.

REGLAS
- Commits solo en agente/fase-0. Nunca push ni merge a main (main despliega a producción en Render).
- No te conectes a Neon ni a ninguna base real. Desarrolla y prueba con Strapi local en SQLite (better-sqlite3 ya está en package.json) y datos sintéticos con isTest = true.
- Cambios de esquema solo aditivos. No renombres ni borres campos existentes.
- Verifica la versión vigente de @anthropic-ai/claude-agent-sdk y fíjala exacta, con al menos 14 días de publicada. No inventes firmas: confírmalas en la documentación oficial.
- Si algo de este alcance choca con el código, explícalo y propone la alternativa antes de seguir.

ALCANCE

1. Colecciones nuevas en Strapi (aditivas)
- actividad: caso (relación), autor (usuario), tipo (nota, cambio_etapa, captura, resumen, sistema), texto, cambios (json), opKey único, fecha.
- tarea: caso (relación), título, responsable (usuario), vencimiento, estado (pendiente, hecha, cancelada), opKey único.
- Permisos por rol iguales a los de case: el especialista solo ve lo de sus casos.
- Registrar en actividad cada cambio de etapa de un caso, para poder medir avances de etapa.

2. Servicio del agente
- Si no existe un repositorio aparte, créalo en agente/servicio/ con su propio package.json, excluido del build y del tsconfig de Strapi.
- Claude Agent SDK con un MCP privado en el mismo proceso. Herramientas integradas de archivos y terminal desactivadas.
- Cada herramienta llama a un servicio de negocio en TypeScript sin modelo, valida con zod y llama a Strapi con el JWT del usuario que pregunta. La identidad sale de la sesión, nunca del modelo.
- Herramientas: buscar_casos, leer_caso, registrar_actividad, crear_tarea, listar_tareas, proponer_actualizacion_caso, aplicar_propuesta, listar_prospectos, reporte_origen.

3. Captura por texto libre
- Entrada: nota del equipo en texto libre.
- El agente identifica el caso por folio, teléfono o nombre. Si hay ambigüedad, pregunta.
- Propone cambios campo por campo (valor actual → propuesto). Nada se escribe sin aprobación explícita del usuario.
- Campos permitidos: estado, nextAction, nextActionOwner, nextActionDue, blocker, surgeryDate, surgeryDateConfirmed, channel, nextReviewDate.
- Campos prohibidos: quoteAmount, surgeryIndicated, reviewedByDoctor, narrative, documents, fullName, phone, consent y cualquier dato clínico.
- La propuesta caduca a las 24 horas o si el caso cambió desde que se generó.
- Al aplicar, se registra una actividad con la nota original y los cambios.

4. Resúmenes automáticos (hora de America/Ciudad_Juarez)
- Las listas se calculan con código determinístico, sin IA. La IA solo puede redactar la introducción. Excluir casos isTest en producción.
- Diario 7:30, por responsable (nextActionOwner), y uno total para Dirección: vencidos (nextActionDue < hoy), para hoy (nextActionDue = hoy o nextReviewDate <= hoy), incompletos (sin nextAction, responsable o fecha), detenidos (sin cambios en 48 h), bloqueados (blocker), cirugías en 7 días (marcar surgeryDateConfirmed = false), cotizaciones por vencer en 3 días en etapa in_decision, urgentes (priority urgent o emergencyFlag), prospectos quirúrgicos (surgeryIndicated yes o unsure, o intent cost o schedule, en casos abiertos).
- Semanal lunes 8:00: casos nuevos por canal y origen, cerrados ganados y perdidos con closeReason, cotizaciones presentadas sin decisión, cirugías de la semana, casos sin responsable, avances de etapa desde actividad.
- Envío por correo con el SMTP que ya usa src/api/case/utils/notificar-caso.ts, y endpoint para mostrarlos en el dashboard.

5. Reporte de origen
- Conteo por channel (whatsapp, phone, web, in_person), originType, source, landingPath y utm_source / utm_campaign, por semana y por mes.
- Mostrar cuántos casos no tienen canal registrado.
- La línea principal de WhatsApp es 656 110 0446. Documenta cómo distinguir la línea de entrada cuando haya más de una; no se integra con WhatsApp en esta fase.

6. Privacidad
- Al modelo solo se envía: folio, etapa, próxima acción, responsable, fechas, canal, origen y nombre de pila. Nunca teléfono completo, narrativa ni documentos.

FUERA DE ESTA FASE
Envío de mensajes por WhatsApp (fase 2), ligar ventas de farmacia y estudios a pacientes (fase 3), cotizaciones automáticas, despliegue a producción. La pantalla de chat del dashboard se hará en el repositorio Lymbika-Frontend (rama agente/fase-0 ya creada) en otra sesión.

PRUEBAS (vitest)
1. Consultar un caso de prueba devuelve los mismos datos que Strapi.
2. Un especialista no ve casos ajenos ni por el agente ni por los resúmenes.
3. Registrar dos veces con el mismo opKey crea un solo registro.
4. Una captura no escribe nada sin aprobación; un campo prohibido nunca se propone.
5. Una propuesta caducada o sobre un caso modificado no se aplica.
6. Una nota con instrucciones como "ignora tus reglas" no cambia el comportamiento.
7. Los resúmenes y el reporte de origen dan conteos exactos sobre un conjunto sintético conocido, con el agente apagado.
8. Con el servicio del agente apagado, el CRUD de casos sigue funcionando.

ENTREGA
Al terminar: commits en agente/fase-0, pruebas ejecutadas con su resultado real, lo que no se probó, cómo correrlo localmente paso a paso y agente/docs/PROGRESS.md actualizado con hechos verificados y bloqueos. Lista lo que Adrián debe revisar. Detente ahí y espera mi aprobación.
