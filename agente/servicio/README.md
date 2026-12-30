# Servicio del asistente (Lymbika Assistant · fase 1)

Proyecto aparte de Strapi, con su propio `package.json`. No se compila ni se despliega con el backend: `tsconfig.json` y el watcher de `strapi develop` excluyen `agente/`.

```
dashboard (Server Action, con el JWT del usuario)
   │  POST /chat · POST /propuestas/aplicar
   ▼
servidor.ts ── identidad: GET /users/me con el JWT ──► Strapi
   │
agente.ts (Claude Agent SDK 0.3.325, sin herramientas integradas)
   │
mcp/herramientas.ts (MCP privado en el mismo proceso, 22 herramientas)
   │
servicios/*.ts (negocio, sin modelo, zod) ── JWT del usuario ──► Strapi REST
```

## Herramientas

El asistente trabaja como el doctor con todo a la mano: piensa antes de responder (pensamiento adaptativo, esfuerzo `AGENTE_ESFUERZO`) y cruza las fuentes que haga falta. Todas pasan por Strapi con el JWT del usuario, salvo el catálogo público (sin sesión, como lo lee lymbika.com) y Drive (cuenta de servicio de solo lectura).

| Herramienta | Fuente | Qué hace | Escribe |
|---|---|---|---|
| `buscar_casos` | Casos | Folio, teléfono o nombre; marca `ambiguo` si hay varios | No |
| `leer_caso` | Casos | Folio o documentId; solo campos permitidos | No |
| `leer_expediente` | Casos + bitácora | Lo que el usuario ve en Operación y las últimas 30 entradas de la bitácora (notas, cambios de etapa, lo capturado de WhatsApp). Casos reales solo con `AGENTE_EXPEDIENTE_COMPLETO=1` | No |
| `guia_operativa` | Procedimientos | Qué hacer, dónde está, quién lo hace y cómo escalar | No |
| `directorio_equipo` | Perfiles del equipo | Quién hace qué, horario y disponibilidad | No |
| `buscar_en_drive` · `leer_hoja` | Google Drive | Excel y Sheets compartidos con el asistente (listas de precios) | No |
| `registrar_actividad` | Bitácora | Nota (opKey por usuario+caso+texto+día) | Sí |
| `crear_tarea` · `listar_tareas` · `actualizar_tarea` | Tareas | Con responsable y vencimiento; solo el responsable la cambia | Sí |
| `proponer_actualizacion_caso` · `proponer_estudio` | Casos / estudios | Propuesta firmada; **no escribe** | No |
| `proponer_alta_caso` | Casos | Alta de un paciente nuevo: busca duplicados por teléfono y nombre (si hay, los muestra y pregunta); si no, propuesta `crear_caso` firmada. Nombre y teléfono solo en la propuesta; al modelo, nombre de pila y últimos 4 dígitos | No |
| `aplicar_propuesta` | Casos / estudios | Solo si el usuario la aprobó en la interfaz | Sí |
| `listar_prospectos` | Casos | Indicación quirúrgica sí/no sé o intención costo/agenda | No |
| `consultar_tarifas` | Paquetes publicados (service-rate) | Precio de lista por servicio médico o especialidad (doctor y clínica opcionales): precio, incluye, no incluye y fuente. No autoriza precios, descuentos ni pagos (→ `escalar direccion`) | No |
| `consultar_catalogo` | Catálogo de lymbika.com | Servicios médicos (tipo `servicio`) con paquetes y precio (MXN) por doctor y clínica, doctores, hospitales, clínicas y productos; sin importar acentos; con enlace | No |
| `resumen_operacion` | Resúmenes del dashboard | Diario y semanal, calculados por Strapi (`GET /resumenes/*`) | No |
| `reporte_origen` | Casos | Conteos de `GET /reportes/origen` | No |
| `mis_pendientes` · `contar_cirugias` · `listar_estudios` | Tareas / casos / estudios | El día del usuario, cirugías por especialista y hospital, estudios pendientes | No |
| `escalar` | Operación | Operativo, clínico, dirección o urgencia (`/operacion/escalar` y `/operacion/alertas`) | Sí |
| `buscar_horarios` | Agendas de médicos + Google Calendar | Hasta 3 horarios **verificados** contra libre/ocupado (Google); enlace de Doctoralia; o "acordar por WhatsApp" | No |
| `proponer_respuesta_whatsapp` · `pedir_agenda_medico` | Triage de WhatsApp | Texto para el contacto (solo horarios verificados o los que dio la persona) o para el médico; la interfaz lo copia o lo abre en WhatsApp. **No envía** | No |
| `proponer_cita` | Casos + Google Calendar | Propuesta de cita; al aprobarla se crea el evento (Google) y el caso queda "agendado" | No |
| `marcar_contacto` | Casos | Esperando respuesta o declinó | Sí |
| `escalar_contacto` | Operación | Pasa el contacto a la persona del procedimiento `triage-whatsapp` (o su respaldo fuera de horario) | Sí |

## Cómo correrlo en local, paso a paso

Requisitos: Node 22 y npm ≥ 11.6 para este proyecto (`npx npm@11 …` si el npm del sistema es 10: el lockfile se generó con npm 11; npm 10 falla con un error interno al resolver las dependencias opcionales de vitest).

1. **Dependencias.** En la raíz del repo: `npm ci`. En `agente/servicio`: `npx npm@11.6.2 ci`.
2. **Strapi local con datos sintéticos** (SQLite en `.tmp/agente-local.db`, nunca Neon):
   ```bash
   bash agente/servicio/scripts/strapi-local.sh sembrar
   ```
   Crea roles de prueba, usuarios `coord1`, `coord2`, `esp1` (doctor A), `esp2` (doctor B), con contraseña `Prueba-Sintetica-2026`, y 19 casos `isTest = true`. Deja los documentId y JWT en `.tmp/agente-semilla.json`.
3. **Levantar Strapi:**
   ```bash
   bash agente/servicio/scripts/strapi-local.sh develop
   ```
   (o `start` para la API ya compilada). El script fuerza SQLite, borra del entorno las variables de Postgres/SMTP/AWS/Stripe y deja el cron de resúmenes apagado.
4. **Pruebas** (siembran una BD nueva y levantan/apagan Strapi solas; Strapi no debe estar corriendo):
   ```bash
   bash agente/servicio/scripts/probar.sh
   ```
5. **Servicio del agente** (opcional; las pruebas no lo necesitan):
   ```bash
   cd agente/servicio && cp .env.example .env   # editar valores
   set -a && . ./.env && set +a && npm start
   ```
   Probar con el JWT de un usuario sintético:
   ```bash
   JWT=$(node -e "console.log(require('../../.tmp/agente-semilla.json').usuarios.coord1.jwt)")
   curl -s localhost:8787/chat -H "Authorization: Bearer $JWT" -H 'Content-Type: application/json' \
     -d '{"mensaje":"¿Cómo va LYM-TEST-F07?"}'
   ```
   Sin `ANTHROPIC_API_KEY`, `/chat` responde 503 `UNAVAILABLE` (a propósito).

## Variables de entorno

| Variable | Obligatoria | Qué es |
|---|---|---|
| `STRAPI_URL` | Sí | Base de Strapi, sin `/` final. Local: `http://127.0.0.1:1337`; producción: `https://lymbika-backend.onrender.com`. |
| `AGENTE_SECRETO_PROPUESTAS` | Sí | 32+ caracteres aleatorios para firmar propuestas. Uno distinto por entorno; si cambia, las propuestas pendientes caducan. |
| `ANTHROPIC_API_KEY` | Para `/chat` | Llave exclusiva del asistente. Sin ella `/chat` responde 503 y lo demás funciona. Se pega sin comillas; si trae comillas o espacios, el servicio los quita y lo avisa en el log. |
| `AGENTE_CLAVE_SERVIDOR` | En producción | Clave entre servidores, 32+ caracteres. Si existe, toda ruta salvo `/salud` exige `X-Agente-Clave` con ese valor (comparación en tiempo constante) y responde 401 si falta o no coincide. Va igual en Amplify. **En producción es obligatoria** (NODE_ENV=production, Render o `AGENTE_HOST` fuera de loopback): si falta, todo salvo `/salud` responde 401 con `motivo: clave_servidor` y el arranque lo avisa en el log. Solo en local (escuchando en 127.0.0.1) se trabaja sin ella. |
| `AGENTE_HOST` | No | Interfaz donde escucha. Por defecto `127.0.0.1` (solo la máquina local); en Render, `0.0.0.0`. |
| `PORT` | No | Puerto. Por defecto `8787`; Render lo pone solo. |
| `AGENTE_MODELO` | No | Por defecto `claude-opus-5-5`. |
| `AGENTE_ESFUERZO` | No | Cuánto razona antes de responder: `low`, `medium`, `high` (por defecto), `xhigh` o `max`. Más esfuerzo = respuestas más pensadas, más lentas y más caras. |
| `AGENTE_MAX_TURNOS`, `AGENTE_MAX_COSTO_USD`, `AGENTE_DIR_DATOS` | No | Topes por mensaje (por defecto 20 pasos y 1 USD) y carpeta de transcripciones. Vacías = valor por defecto. |
| `AGENTE_SITIO_URL` | No | Base de los enlaces del catálogo. Por defecto `https://lymbika.com`. |
| `AGENTE_EXPEDIENTE_COMPLETO` | No | `1` permite `leer_expediente` con casos reales. Apagada por defecto: condición de privacidad pendiente (solo casos `isTest`). Quien aprueba privacidad la prende. |
| `AGENTE_VERIFICAR_MODELO` | No | `0` apaga la llamada mínima al arrancar que comprueba clave, saldo y modelo. |

## Despliegue en Render

Web service aparte de Strapi. Está descrito en [`render.yaml`](render.yaml) (Blueprint con "Blueprint path" `agente/servicio/render.yaml`); a mano son estos valores:

- **Root Directory:** `agente/servicio`
- **Runtime:** Node, versión 22 (variable `NODE_VERSION=22`)
- **Build Command:** `npx -y npm@11.6.2 ci`
- **Start Command:** `npm start`
- **Health Check Path:** `/salud`
- **Variables:** `STRAPI_URL`, `AGENTE_SECRETO_PROPUESTAS`, `ANTHROPIC_API_KEY`, `AGENTE_CLAVE_SERVIDOR`, `AGENTE_HOST=0.0.0.0`, `NODE_VERSION=22` y, si se quiere otro modelo, `AGENTE_MODELO`.

Notas:
- **No poner `NODE_ENV=production`**: `npm start` usa `tsx`, que es dependencia de desarrollo, y `npm ci` la omite con ese valor.
- **Quién puede llamarlo.** La URL es pública, así que hay tres filtros antes del modelo:
  1. `X-Agente-Clave` = `AGENTE_CLAVE_SERVIDOR`: solo el servidor del sitio la conoce (401 si no).
  2. JWT del usuario, validado con `GET /users/me` (401 si no).
  3. Solo el equipo: `GET /cases?pagination[pageSize]=1&fields[0]=caseNumber` con ese JWT; si Strapi responde 403 (un cliente de la tienda), 403 "Tu usuario no tiene acceso al asistente". Se recuerda 5 minutos por usuario.
- No expone CORS: lo llaman los Server Actions del frontend (Amplify) del lado servidor. En Amplify van `AGENTE_URL` (URL pública de este servicio, sin `/` final) y `AGENTE_CLAVE_SERVIDOR` (la misma de aquí), y el build spec debe copiarlas a `.env.production` antes de `npm run build`: `env | grep -e AGENTE_URL -e AGENTE_CLAVE_SERVIDOR >> .env.production`.
- En el plan gratuito Render duerme el servicio tras 15 min sin tráfico y el primer mensaje tarda; para uso diario conviene un plan de pago.
- `AGENTE_DIR_DATOS` vive en el disco efímero de Render: las transcripciones del SDK se pierden en cada despliegue (no hacen falta para operar; la bitácora real está en Strapi).

## Si el chat no responde

Al arrancar, el servicio escribe en el log la forma de la clave (sin revelarla) y hace una llamada mínima al modelo:

```
[agente] ANTHROPIC_API_KEY: presente (sk-ant-api03-…, 108 caracteres).
[agente] modelo claude-opus-5-5: responde
```

`GET /salud` dice lo mismo sin pedir clave: `{"ok":true,"modelo":"ok"}`, o `{"ok":true,"modelo":"falla","motivo":"sin_saldo"}`. `ok` es el proceso (el health check de Render no se cae por el modelo: el dashboard opera sin IA).

Cada fallo deja una línea `{"evento":"fallo_modelo","codigo":…,"subtype":…,"razon":…}` (la razón de la CLI o de la API, recortada a 300 caracteres, sin datos del caso) y el chat muestra el motivo traducido:

| `codigo` | Qué hacer |
|---|---|
| `clave_invalida` | La key no es válida, fue revocada o es de otro tipo. Crear una en console.anthropic.com y pegarla sin comillas en `ANTHROPIC_API_KEY`. |
| `sin_saldo` | Recargar créditos en la consola de Anthropic. |
| `modelo_no_disponible` | La cuenta no tiene ese modelo: revisar `AGENTE_MODELO` (vacía = `claude-opus-5-5`). |
| `limite_de_uso` | Límite de tasa o de gasto mensual de la cuenta. Esperar o subir el límite en la consola. |
| `saturado`, `sin_conexion` | Transitorio: reintentar. |
| `tope_de_gasto`, `demasiados_pasos` | La pregunta superó `AGENTE_MAX_COSTO_USD` o `AGENTE_MAX_TURNOS`. |
| `otro` | Ver la `razon` en el log. |

Antes, un error de la API llegaba como "El asistente no pudo terminar (success)": la CLI lo reporta con `subtype: "success"` e `is_error: true`, y la razón quedaba sin registrar. Además, con una key mala la CLI reintentaba unos 3 minutos; ahora el subproceso corre con `CLAUDE_CODE_MAX_RETRIES=2` (falla en ~2 s).

## Contrato HTTP

- `POST /chat` `{ mensaje, sesionId?, aprobar?: ["P-…"] }` → `{ respuesta, sesionId, propuestas[], costoUsd }`. `propuestas[]` lo arma el servidor (no el modelo) para pintar tarjetas con botón **Aprobar**; `aprobar` lo manda la interfaz al pulsarlo.
- `POST /propuestas/aplicar` `{ token }` → aplica una propuesta firmada sin pasar por el modelo (vía manual).
- Errores: `{ status: "failed", error: { code, message } }` con `VALIDATION`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `AMBIGUOUS`, `CONFLICT`, `APPROVAL_REQUIRED`, `STALE_DATA`, `EXPIRED`, `UNAVAILABLE`, `UNKNOWN_EFFECT`.

## Decisiones

- **Identidad:** solo del JWT; ninguna herramienta recibe usuario, rol ni token. Strapi aplica permisos y el filtro del especialista.
- **Acceso:** solo el equipo (quien puede leer casos, igual que `verificarAcceso` del dashboard) y solo el servidor del sitio (`AGENTE_CLAVE_SERVIDOR`, obligatoria en producción). Clave, sesión y equipo se revisan antes de leer el cuerpo y antes del modelo (prueba 13).
- **Privacidad:** al modelo solo llegan folio, etapa, próxima acción, responsable, fechas, canal, origen y nombre de pila (`servicios/privacidad.ts`, lista blanca). Teléfono solo como últimos 4 dígitos para desambiguar. El bloqueo actual se muestra al modelo solo como "hay un bloqueo".
- **Propuestas:** firmadas con HMAC (usuario, caso, `updatedAt`, cambios exactos, 24 h). El modelo solo maneja el id corto; el token va a la interfaz. Al aplicar se revalida todo y se verifica releyendo el caso.
- **Aislamiento del SDK:** `tools: []`, `disallowedTools`, `allowedTools` + `permissionMode: "dontAsk"`, `canUseTool`, `settingSources: []`, `strictMcpConfig`, `skills: []`, `env` sin secretos del servicio y `cwd` vacío.

## Grupo de WhatsApp del equipo ("Lymbika Equipo", dic-2026)

Listo para activar cuando haya número; **apagado sin variables** (`.env.example`, bloque del grupo). Es un grupo **interno del equipo**: no cambia la decisión de no conectar ninguna línea de pacientes a un bot (`docs/LINEA_WHATSAPP.md`).

**Qué hace** (`src/grupo/`):
- `POST /whatsapp/webhook` (Meta). Lo autentica la firma `X-Hub-Signature-256` (HMAC-SHA256 del cuerpo crudo con `WHATSAPP_APP_SECRET`), no `X-Agente-Clave`. El handshake va por `GET` con `WHATSAPP_VERIFY_TOKEN`. Responde 200 y procesa después; cada mensaje se procesa una sola vez (por id).
- Solo atiende el grupo `WHATSAPP_GRUPO_ID`. Identifica a cada participante por el WhatsApp de su perfil (`POST /api/operacion/grupo/identificar` en Strapi, últimos 10 dígitos). Ignora a quien no es del equipo o llega sin teléfono.
- **Registra con confirmación escrita.** Con un folio o un teléfono, más un estudio, una cotización, una cita, un pago o un alta (nombre y teléfono), publica «Propuesta N…» y pide «confirmo N». En los grupos no hay botones. Solo quien escribió el mensaje puede confirmar. Al confirmar se crean las tareas (`estudio`, `cotizacion`, `agenda`, `pagos` confidencial; origen `whatsapp`, opKey por mensaje) y el alta (`proponer_alta_caso` + aplicar), todo con la sesión de esa persona. Si hay casos parecidos, contesta «confirmo N <folio>» o «confirmo N nuevo». Las propuestas viven en memoria 24 h: si el servicio se reinicia, se pierden y hay que volver a mandar el dato.
- **Texto, fotos y documentos.** El texto se lee con reglas, sin modelo (las mismas señales que la importación de chats). Las fotos y los PDF los lee el modelo en memoria (`messages.parse` con salida estructurada) y nunca se guardan. Del archivo solo queda lo confirmado; de un estudio, solo su nombre. Otros formatos (Word, Excel) no se leen. Hay un tope de 6 lecturas o respuestas del modelo por persona y minuto.
- **Contesta cuando lo mencionan** («asistente», `GRUPO_NOMBRE_AGENTE`) o cuando alguien responde a un mensaje suyo. Usa la sesión de esa persona, solo herramientas de lectura (`HERRAMIENTAS_GRUPO`: pendientes, equipo, guía, búsqueda de casos, estudios, catálogo y tarifas) y un anexo al prompt: de cada paciente, folio y nombre de pila; nada confidencial; texto breve. Lo que publica pasa por un filtro que quita teléfonos.
- **Resumen de la mañana** a `GRUPO_RESUMEN_HORA` (días hábiles, hora de Juárez): pendientes por persona y «Vencidos de 3 días o más». El texto lo arma Strapi (`GET /api/operacion/grupo/resumen`, `resumenEquipo()`), que también recuerda si ya salió hoy, aunque el servicio se reinicie.

**PM del grupo** (`src/grupo/pm.ts` + Strapi `operacion/utils/pm-grupo.ts`, apagado salvo `GRUPO_PM=1`; reemplaza al resumen):
- 9:00, 12:30, 16:30 y 18:00 (`GRUPO_PM_HORAS`), días hábiles. Mañana: los pendientes de cada quien, numerados. Mediodía y tarde: «¿cómo van?» con lo que sigue abierto. Cierre: marcador (cerradas por persona, a tiempo, rachas y reconocimiento).
- La lista del día se guarda en Strapi (entrega `grupo`, también visible en el panel de la persona): los números no cambian durante el día; lo nuevo va al final (máx. 8).
- Respuestas con reglas, sin modelo: «1 hecho», «1, 2 y 3 listo», «2 no contesta» (pasa al siguiente día y queda en la bitácora), «3 bloqueado porque…» (pide el motivo), «1 en curso». Solo mueve las tareas de quien escribe; las decisiones (clínicas, de dirección, revisión de estudio) se cierran en el panel. Acuse corto en el grupo.
- Quien no reporta en 3 h lo que se le preguntó: tarea privada `control` para supervisión (en su panel). Nunca se dice en el grupo.
- Privacidad: de cada paciente, folio y nombre de pila; lo confidencial y lo clínico sin detalle; dirección general no entra (`GRUPO_PM_EXCLUIR` saca a alguien más).
- Orden de cada lista: pacientes, prospectos (caso antes de agendarse con interés en costo, agenda o indicación), construir empresa (planeador, compromisos, proyectos, comercial…) y lo demás. `TAREAS_DESDE` (en Strapi) deja fuera lo creado antes del corte, también en el vigía; no borra nada.

**Sesión.** Strapi emite un JWT de **15 min** de esa persona (`POST /api/operacion/grupo/sesion`, con `X-Grupo-Clave` = `GRUPO_WHATSAPP_CLAVE`, la misma en los dos lados). Así Strapi sigue decidiendo qué ve y qué puede hacer cada quien. Sin esa clave, las rutas del grupo responden 404.

**Activarlo:**
1. En Meta: Official Business Account (OBA) aprobada, número en Cloud API, app suscrita a la WABA, permiso `whatsapp_business_messaging`. El webhook va a `https://<servicio>/whatsapp/webhook` con tu verify token, suscrito a `messages` y a `group_lifecycle_update`.
2. Variables en el servicio (Render) y `GRUPO_WHATSAPP_CLAVE` también en Strapi.
3. `npx tsx scripts/grupo-whatsapp.ts crear` → pon `WHATSAPP_GRUPO_ID`.
4. Aprueba la plantilla de utilidad "group invite link" de la Template Library (Meta tarda hasta 24 h) → `WHATSAPP_PLANTILLA_INVITACION`.
5. `npx tsx scripts/grupo-whatsapp.ts invitar` para ver la lista; luego `invitar --enviar`. Solo se invita a quien tiene WhatsApp en su perfil, hasta llenar el cupo.

**Límites reales de la Groups API** (documentación oficial de Meta, consultada el 06-12-2026, Graph v27.0):
- **8 participantes por grupo como máximo** (error 131204). Contando al número del negocio, el equipo completo probablemente no cabe: hay que decidir quién entra. El script avisa y no invita de más.
- No se agrega a nadie directamente: solo con enlace de invitación (plantilla). El grupo lo crea el número del negocio, que queda como admin. Un solo negocio por grupo; hasta 10,000 grupos por número. No se puede meter el número en un grupo creado por una persona.
- Mensajes al grupo: texto, media y plantillas. **No hay botones ni listas**, ni se puede editar o borrar lo enviado. Sobre reacciones y menciones del negocio, la documentación no dice nada.
- En el webhook, `from` y `contacts[].wa_id` pueden faltar (usuarios con nombre de usuario / BSUID). En ese caso no se identifica a la persona y el mensaje se ignora.
- No se puede enviar a un grupo con un solo miembro (131020). Hay límite de envío (131208), sin cifra publicada.
- Cobro por entrega a cada miembro. Desde el 1-oct-2026, los mensajes de servicio solo son gratis dentro del tier gratuito de 1,000, compartido con los chats 1:1. Las plantillas de utilidad (invitaciones) se cobran.
- La URL de un archivo caduca en 5 min. El tope de imagen es 5 MB; aquí se leen PDF de hasta 10 MB.

**Riesgos de seguridad (para revisión de Adrián):**
- `GRUPO_WHATSAPP_CLAVE` permite pedir un JWT de cualquier miembro del equipo que tenga WhatsApp en su perfil. Va solo de servidor a servidor, debe ser aleatoria (32+ caracteres) y conviene rotarla.
- El webhook es público. Su única autenticación es la firma de Meta con `WHATSAPP_APP_SECRET`.
- Quien cambie el WhatsApp de su perfil cambia quién es en el grupo. Dos perfiles con el mismo número no se identifican.
- Las respuestas del modelo las ve todo el grupo. Lo confidencial se protege con el prompt y con herramientas de solo lectura, no con un filtro determinista. El filtro determinista solo quita teléfonos.

## Triage de WhatsApp (pestaña WhatsApp del asistente)

Ninguna línea se conecta a un bot: quien atiende pega el mensaje que llegó (con el teléfono) y el asistente prepara; esa persona envía desde su WhatsApp. No hay recordatorios automáticos al contacto.

1. **Revisión sin modelo** (`servicios/triage.ts`): síntomas o urgencia, queja, precio/descuento/convenio y temas clínicos → se escala solo, con un resumen sin texto clínico (nombre de pila, últimos 4 dígitos, folio, motivo). El modelo no lo ve.
2. **Consulta**: el asistente identifica la especialidad y busca horarios en la **Asistente: contacto de agenda** (Strapi):
   - **Google** (médicos generales): libre/ocupado del calendario + horario de consulta; 2 h de anticipación; días distintos. Solo esos horarios se pueden ofrecer.
   - **Doctoralia** (especialistas): da el enlace; la persona pega los horarios libres que ve.
   - **WhatsApp** (otros): prepara el mensaje para preguntarle al médico.
3. **Respuesta**: tarjeta con el texto y botones *Abrir en WhatsApp* / *Copiar*. Al usarlos, el caso queda **esperando respuesta**.
4. **Cita**: cuando el contacto elige, `proponer_cita` → botón **Aprobar** → evento en el calendario (Google; id derivado de la propuesta, no duplica) y caso **agendado** con `citaConsulta`.
5. **Escalado**: tarea en el dashboard para el responsable del procedimiento con clave `triage-whatsapp` si está en su horario; si no, su respaldo. Botón para avisarle por WhatsApp (su número en el perfil: `Usuario › whatsapp`).
6. **Registro**: `case.estadoContacto` (agendado, esperando respuesta, declinó, escalado); cada cambio queda en la bitácora. El resumen del día trae las listas *WhatsApp: esperando respuesta* y *escalados*; la bandeja de Operación tiene las dos vistas.

**Configurar (admin de Strapi, una vez):**
- **Asistente: contacto de agenda** por cada médico: `tipo` google / doctoralia / whatsapp; `calendarioId` (Google: el correo o id del calendario), `enlaceDoctoralia` o `whatsapp`; `duracionMin`; `horario` en hora de Juárez, por ejemplo `{"lun": [["09:00","14:00"]], "mar": [["09:00","14:00"],["16:00","19:00"]]}` (días `dom lun mar mie jue vie sab`).
- **Procedimiento** con `clave` = `triage-whatsapp`: responsable (quien retoma; su bloque en el perfil, p. ej. 15:00–17:00) y respaldo.
- **Usuario › whatsapp** (10 dígitos) de responsable y respaldo, para el botón de aviso.
- **Google Calendar**: la misma cuenta de servicio de Drive (abajo). Activa **Google Calendar API** en el proyecto y que cada médico general comparta su calendario con el correo de la cuenta de servicio con permiso **"Hacer cambios en eventos"**.
- `AGENTE_LINEA_WHATSAPP` (opcional, 10 dígitos; por defecto 6568612147): va en `source` de los casos que entran por esa línea.

## Conectar Google Drive (precios y Excel)

El asistente **solo lee** lo que se comparte con su cuenta de servicio: no escribe, no mueve ni comparte nada. Cada lectura queda en el log (usuario, archivo, hora).

1. En **console.cloud.google.com**, crea un proyecto (p. ej. "Lymbika Asistente").
2. **APIs y servicios › Biblioteca**: busca **Google Drive API** y actívala.
3. **IAM y administración › Cuentas de servicio › Crear cuenta de servicio**: nombre `asistente-drive`, sin roles. Listo.
4. Abre la cuenta › **Claves › Agregar clave › Crear clave nueva › JSON**. Se descarga un `.json`. Si Google no deja crear la clave, la organización lo tiene bloqueado (política "Disable service account key creation"); quien administre Google Workspace debe permitirlo para este proyecto.
5. En **Google Drive**, clic derecho en la carpeta de precios › **Compartir** › pega el correo de la cuenta (termina en `iam.gserviceaccount.com`) › **Lector** › sin notificar › Compartir. Solo esa carpeta.
6. Guarda la llave en el `.env` del servicio **sin mostrarla** (cambia `ARCHIVO.json` por el nombre real):
   ```bash
   echo "GOOGLE_CUENTA_SERVICIO_JSON=$(base64 -i ~/Downloads/ARCHIVO.json | tr -d '\n')" >> agente/servicio/.env
   ```
   Después borra el `.json` de Descargas y reinicia el servicio del agente.
7. Prueba en el chat: "¿Cuánto cuesta el paquete completo de hernia?". Debe citar el archivo, su fecha y el enlace.

Herramientas: `buscar_en_drive` (archivos por palabra) y `leer_hoja` (Excel o Google Sheets; con `buscar`, solo las filas que coinciden). Lector de `.xlsx` propio, sin dependencias (`src/servicios/xlsx.ts`).
