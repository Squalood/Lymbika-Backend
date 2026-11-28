# Arquitectura de arranque

## Decisión
Un agente general por producto, sesiones independientes por usuario; solicitudes concurrentes aisladas. Claude Agent SDK en TypeScript; MCP privado inicialmente in-process, con módulos por dominio y allowlist ajustada al usuario. No implica un proceso por colaborador. Reutilizar Strapi, dashboard y Railway conforme al diagnóstico. No publicar MCP hacia Internet en el MVP.

Flujo: dashboard autenticado → controlador de chat → resolución de usuario/roles → agente → adaptador MCP → servicios de negocio → repositorios/Strapi → respuesta estructurada y bitácora. Las funciones manuales del dashboard llaman los mismos servicios directamente. El worker durable ejecuta rutinas sin LLM. Contexto conversacional no equivale a estado de negocio.

## Organización sugerida (adaptar al repositorio, no imponer carpetas)
- agent: cliente SDK, prompt, selección de herramientas, sesiones y límites de pasos/costo/tiempo.
- mcp: registro de herramientas, esquemas, adaptadores y respuestas tipadas.
- domains: health, tasks, sales, medical-network, pharmacy, administration, knowledge.
- infrastructure: adaptadores a Strapi/APIs, jobs durables, auditoría, observabilidad, secretos.
- dashboard: chat, bandeja, propuesta/aprobación, enlaces a entidades y operación manual.
- tests: unitarias, integración, contratos, seguridad y recuperación.

## Datos y permisos
Reutilizar IDs reales. Mapear caso, paciente, médico, empresa, contacto, oportunidad, actividad, tarea, aprobación, job y evento. No crear colecciones duplicadas. Roles configurables por usuario, establecimiento y registro. Valeshka: farmacia integral y coordinación operativa; Marco: asistencia de salud de casos de especialistas y auxiliar administrativo, prospección cuando asignada; Omar: estudios/costos/proveedores; Rosa: administración según permisos; Dra. Calleros: coordinación clínica; ventas B2B y red médica: carteras y tareas; Dirección: indicadores y decisiones. Desarrollo no obtiene acceso clínico por defecto.

## Consistencia y recuperación
La base autorizada conserva tareas, solicitudes y auditoría. Confirmar persistencia antes de responder éxito; diseñar operación atómica o reconciliación documentada cuando Strapi no permita una transacción que cubra todos los efectos. Un job durable tiene ID, tipo, payload mínimo, estado, fecha de ejecución, intentos, lease/expiración y clave idempotente. Recuperar leases vencidos; aplicar backoff y límite de intentos; enviar a excepciones al agotarse. No repetir efectos externos de estado desconocido sin reconciliación. Concurrencia por versión o transacción. Logs correlacionados y redactados. Backup y restauración probada antes de producción. La elección de almacenamiento/cola depende del diagnóstico.

## Interfaz
Chat en dashboard primero: texto, fuentes/fecha, tarjetas de propuesta y enlaces al registro. Confirmación inequívoca para escrituras sensibles. Bandeja de tareas propia y autorizada, incluyendo pendientes, dependencias y evidencia. Voz y WhatsApp interno después; mensajes con datos mínimos, enlaces autenticados, no expediente por WhatsApp. Informar claramente: propuesto, pendiente, ejecutado, entregado, verificado o fallido.

## Dominios
Salud: solicitud → consulta → estudios → cotización → cierre/pago → cirugía → seguimiento, adaptado a etapas existentes y casos no quirúrgicos. Ventas B2B: identificar → contacto → reunión/necesidades → propuesta → negociación → contrato → activación → renovación. Red médica: prospecto → contacto → brochure entregado → reunión → propuesta → contratación → activación/retención. Registrar visita, brochure y contratación como eventos diferentes. Farmacia: lectura de fuente autorizada y tareas de pedidos, consultas, enfermería, membresías; inventario/ventas avanzados solo tras integración. Administración y Dirección: reportes calculados, tareas y documentos vigentes. Precios y totales siempre por funciones determinísticas.

## Evolución
No subagentes en MVP. Separar ventas solo si mediciones de precisión, aislamiento, latencia y coste justifican el cambio. Compartir contratos MCP y servicios de negocio; evitar bases duplicadas. No desarrollar automatizaciones de pagos ni campañas en fase inicial.
