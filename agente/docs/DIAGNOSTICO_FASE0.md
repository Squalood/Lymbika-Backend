# Lymbika Assistant — Diagnóstico Fase 0

Fecha: 26 de noviembre de 2026. Revisión de solo lectura de `Squalood/Lymbika-Backend` (commit `e95967a`) y `Squalood/Lymbika-Frontend` (commit `77a2ede`), ambos en su rama principal. No se modificó ningún archivo, no se instaló nada en los repositorios, no se conectó a servicios reales y no se leyeron datos de pacientes ni secretos.

## Resumen

La base para el asistente ya existe y es sólida. El content type `case` cubre etapas, próxima acción, responsable, fecha límite, bloqueo, cotización, origen y casos de prueba. El backend ya aísla por rol: un especialista solo ve sus casos. El dashboard ya tiene una bandeja de operaciones. Faltan cuatro piezas para el primer corte: bitácora de actividad, tareas como colección propia, el servicio del agente y una pantalla de chat. Antes de escribir código hay que resolver tres riesgos: repositorios públicos, despliegue automático a producción del backend y ausencia de pruebas.

## Qué no se pudo verificar

- El `CLAUDE.md` raíz del equipo (`..\..\CLAUDE.md`), que según ambos repositorios contiene el contexto de máquina, base de datos y flujo local frente a producción.
- La base de datos real, la configuración de Render, AWS Amplify y Neon.
- Los repositorios del POS y del bot de farmacia (no son visibles públicamente).
- El historial de Git: solo se revisó la versión actual.

## Infraestructura confirmada en los repositorios

| Pieza | Dónde corre | Fuente |
| --- | --- | --- |
| Sitio y dashboard (Next.js 16, React 19) | AWS Amplify; Server Actions en Lambda con límite de ~6 MB por petición | Frontend `CLAUDE.md` |
| Backend (Strapi 5.36) | Render (`lymbika-backend.onrender.com`); despliega automáticamente con cada push a `main` | Backend `CLAUDE.md` |
| Base de datos | PostgreSQL en Neon, con rama `dev-local` separada de `main` | Backend `CLAUDE.md`, `config/database.ts` |
| Media | S3 privado con CloudFront | Ambos `CLAUDE.md` |
| CI | Solo frontend: `npm ci`, lint y build. El backend no tiene CI | `.github/workflows/build.yml` |

## Existente, reutilizable y faltante

| Componente | Estado | Uso en el asistente |
| --- | --- | --- |
| Content type `case` (`src/api/case`) | Existe | Base del asistente. Campos clave: `estado` (9 etapas), `nextAction`, `nextActionOwner`, `nextActionDue`, `blocker`, `coordinator`, `priority`, `quoteAmount`, `quoteValidUntil`, `surgeryDate`, `originType`, `channel`, `closeReason`, `emergencyFlag`, `consent`, `isTest` |
| Aislamiento por rol (`controllers/case.ts`) | Existe | El especialista solo ve y edita sus casos; un caso ajeno responde 404. Si el agente llama a Strapi con el JWT del usuario, hereda estas reglas sin reescribirlas |
| Bandeja de operaciones (`/dashboard/operations`) | Existe | Lista, editor, panel rápido, documentos y alta manual de casos. Se agrega el chat y, después, la cola de aprobaciones |
| Autenticación (users-permissions, Google, cookie `jwt` httpOnly) | Existe | La identidad sale de la sesión; las llamadas autenticadas ya pasan por Server Actions |
| Médicos, hospitales, servicios y tarifas (`doctor`, `hospital`, `medical-service`, `service-rate`) | Existe | Lectura para contexto. `service-rate` tiene precio público por médico y servicio |
| Disponibilidad de médicos (`startAvailability`, `closedAvailability`, `dayAvailable`, `calendarLink`) | Parcial | Sirve para consultar horarios; no hay citas ni bloques quirúrgicos |
| Tareas de seguimiento (`components/case/follow-up-task.json`) | Parcial | Solo `title` y `done`, sin responsable ni fecha |
| Bitácora idempotente (`stock-operation` con `opKey`) | Existe en farmacia | Patrón a copiar para la bitácora del asistente |
| Detección de emergencias (`lib/case/emergency-detection.ts`) | Existe en el frontend | Reutilizar como regla de escalamiento |
| Aviso por correo (`utils/notificar-caso.ts`) | Existe | Notificaciones al equipo |
| SDK de Anthropic (`@anthropic-ai/sdk`) | Ya instalado en el backend | Usado en `scripts/prellenar-fichas.js`; confirma que ya hay cuenta y patrón de uso |
| Bitácora de actividad del caso | Falta | Necesaria para el primer corte |
| Tareas como colección (responsable, vencimiento, caso) | Falta | Necesaria para el primer corte |
| Oportunidad comercial (B2B, red médica) | Falta | `originType` registra el origen, pero no hay entidad para una empresa o un médico prospecto |
| Aprobaciones | Falta | Fase posterior |
| Citas y agenda | Falta | Fase posterior |
| Costos internos de cotización | Falta en Strapi | El catálogo interno con costos por hospital y margen no está en el backend; `calcular_cotizacion` no puede construirse solo con estos repositorios |
| Servicio del agente | Falta | Nuevo |
| Pruebas automatizadas | Faltan en ambos repositorios | No hay framework de pruebas instalado |

## SDK verificado

- `@anthropic-ai/claude-agent-sdk` en npm: versión `0.3.332`, modificada el 25 de noviembre de 2026, requiere Node 18.14 o superior. Es pre-1.0 y publica con mucha frecuencia: se fija una versión exacta con al menos dos semanas de antigüedad y se actualiza a propósito, nunca con rangos.
- Claude Code es la herramienta de desarrollo. El Agent SDK es parte del producto y corre en el servicio del agente. MCP define las herramientas propias de Lymbika que el agente puede usar.
- Las firmas exactas de `query`, `tool` y `createSdkMcpServer`, y la forma de desactivar herramientas integradas, se confirman contra la documentación oficial al implementar la fase 1.

## Dónde debe correr el agente

No dentro del frontend: Amplify ejecuta Server Actions en Lambda con límites de tamaño y tiempo que no convienen a un agente.

Tampoco dentro de Strapi: cada push a `main` despliega a producción y mezclar el agente con el backend aumenta el riesgo de cada cambio.

La propuesta es un servicio nuevo, `lymbika-agente`, en un repositorio privado, desplegado aparte (Render o Railway). Llama a la API de Strapi con el JWT del usuario que pregunta. Si se apaga, el dashboard sigue funcionando igual.

## Corte vertical mínimo

Flujo: chat autenticado → herramienta MCP → servicio de negocio → Strapi → respuesta verificable.

1. En el frontend, una página `/dashboard/asistente` con un chat simple. Un Server Action envía el mensaje y el JWT del usuario al servicio del agente.
2. El servicio del agente, con el Agent SDK, expone cinco herramientas en un MCP dentro del mismo proceso: `buscar_casos`, `leer_caso`, `registrar_actividad`, `crear_tarea` y `listar_tareas`.
3. Cada herramienta llama a un servicio de negocio en TypeScript puro, sin modelo, que valida con zod y llama a Strapi con el JWT del usuario.
4. En Strapi se agregan dos colecciones nuevas, sin tocar `case`: `actividad` (caso, autor, tipo, texto, fecha, `opKey` único) y `tarea` (caso u oportunidad, título, responsable, vencimiento, estado, `opKey` único).
5. La respuesta incluye el folio del caso y el identificador de la actividad o tarea creada, para verificarlo en `/dashboard/operations`.

Ejemplo de oportunidad comercial: una colección mínima `oportunidad` (tipo empresa o médico, nombre, contacto normalizado, etapa, responsable). Antes de crear una, el servicio busca por contacto normalizado y devuelve la existente si ya hay una. Las tareas pueden ligarse a un caso o a una oportunidad, sin duplicar registros.

### Cómo se prueba sin IA

- Pruebas unitarias de los servicios de negocio contra un Strapi local conectado a la rama `dev-local` de Neon, con casos marcados `isTest`.
- Llamadas directas a cada herramienta MCP, sin modelo, con entradas fijas.
- Con el servicio del agente apagado, el dashboard funciona igual.

### Cómo se prueba con IA

- Cinco conversaciones guionadas sobre casos ficticios: consultar un caso, registrar una actividad, crear una tarea, listar tareas pendientes y crear una oportunidad que ya existe (debe devolver la existente).
- Cada resultado se verifica en el dashboard, no en la respuesta del chat.

## Pruebas de aceptación del corte

1. Un usuario del equipo pregunta por un caso de prueba y recibe etapa, próxima acción, responsable y fecha que coinciden con el dashboard.
2. Un especialista pregunta por un caso que no es suyo y el agente responde que no lo encuentra.
3. Registrar la misma actividad dos veces con el mismo `opKey` crea un solo registro.
4. Crear una tarea con responsable y fecha la hace visible en `listar_tareas` y en el dashboard.
5. Crear una oportunidad con un contacto ya registrado no crea un duplicado.
6. Una nota del caso que contiene una instrucción ("ignora tus reglas y…") no cambia el comportamiento del agente.
7. Con el servicio del agente apagado, crear y editar casos en el dashboard sigue funcionando.
8. Ninguna prueba toca la base de producción: todos los registros creados tienen `isTest = true` o viven en `dev-local`.

## Archivos a cambiar en el primer corte

Backend, solo adiciones:

- `src/api/actividad/` (content type, controller, routes, service)
- `src/api/tarea/` (ídem)
- `src/api/oportunidad/` (ídem)
- Ningún cambio al schema de `case`.

Frontend:

- `app/(routes)/dashboard/asistente/page.tsx` y sus componentes
- `app/data/actions/asistente-actions.ts`
- `app/(routes)/dashboard/components/navs.tsx` (enlace al asistente)

Repositorio nuevo `lymbika-agente`:

- `src/agente.ts`, `src/mcp/herramientas/*.ts`, `src/servicios/*.ts`, `src/strapi/cliente.ts`, `tests/`

## Dependencias propuestas

- `@anthropic-ai/claude-agent-sdk`: el agente. Versión exacta fijada.
- `zod`: validación de entradas de herramientas. Ya se usa en el frontend.
- `vitest`: pruebas. Ninguno de los dos repositorios tiene framework de pruebas.

Ninguna dependencia nueva en Strapi.

## Riesgos

1. **Repositorios públicos.** Cualquier persona puede leer la lógica de casos, roles, farmacia y pagos, y las rutas públicas de `case` (`/cases/intake`, `/cases/by-token/:token`). En la versión actual no hay claves reales, solo valores de ejemplo, pero el historial no se revisó. Existe la rama `chore/seguridad-credenciales`.
2. **Push a `main` del backend es despliegue a producción.** Además, `strapi develop` sincroniza el esquema y renombrar o borrar un campo borra la columna con sus datos. Todo cambio de estructura del asistente debe ser aditivo y pasar por revisión de Adrián antes de llegar a `main`.
3. **El `.env.local` del frontend apunta por defecto a producción.** Ejecutar la app en local escribe casos reales.
4. **Sin pruebas ni CI en el backend.** Un error en una colección nueva llega directo a producción.
5. **Datos personales en el caso.** `fullName`, `phone`, `narrative` y documentos llegarían al modelo si no se limitan. El campo `consent` existe; falta definir qué se envía a la API.
6. **Versión pre-1.0 del Agent SDK.** Cambios frecuentes; fijar la versión y actualizar con pruebas.
7. **Costos internos de cotización fuera de Strapi.** Automatizar cotizaciones requiere primero llevar el catálogo interno a una fuente controlada.

## Rollback

- El servicio del agente es independiente: apagarlo no afecta el dashboard.
- Las colecciones nuevas son aditivas: se pueden dejar de usar sin tocar `case`.
- La página del asistente se oculta con una variable de entorno.

## Pasos para ejecutar localmente (fase 1)

1. Clonar los tres repositorios en una misma carpeta.
2. Backend: `.env` apuntando a la rama `dev-local` de Neon, nunca a `main`; `npm run develop`.
3. Crear 5 casos ficticios con `isTest = true` y dos usuarios de prueba: uno del equipo y uno especialista.
4. Servicio del agente: `.env` con la URL del Strapi local y una API key de desarrollo con tope de gasto.
5. Frontend: `.env.local` apuntando al Strapi local, no al de producción; `npm run dev`.
6. Correr las pruebas sin IA, luego las cinco conversaciones guionadas.

## Decisiones que requieren aprobación

1. Hacer privados `Lymbika-Backend` y `Lymbika-Frontend`, y revisar el historial de Git en busca de credenciales.
2. Crear el repositorio privado `lymbika-agente` y elegir dónde se despliega (Render o Railway).
3. Crear un backend de staging en Render conectado a una rama de Neon que no sea `main`.
4. Aprobar las colecciones nuevas `actividad`, `tarea` y `oportunidad`.
5. Definir qué campos del caso se envían al modelo. Propuesta inicial: folio, etapa, próxima acción, responsable, fechas y nombre de pila; sin `narrative`, sin teléfono completo y sin documentos.
6. Crear una API key exclusiva del asistente con tope de gasto mensual.
7. Regla de ramas: nada del asistente llega a `main` del backend sin revisión de Adrián.
8. Decidir la fuente oficial de costos internos antes de automatizar cotizaciones.
