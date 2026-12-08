# Guía de la plataforma del asistente (estado al 1-dic-2026, noche)

Para quien continúe el trabajo (persona o IA). Resume cómo funciona hoy; el detalle de cada entrega está en `PROGRESS.md` y las reglas de trabajo en `CLAUDE.md` (raíz y `agente/`). Este repositorio es público: aquí no van nombres del equipo, horarios, enlaces internos ni datos de pacientes.

## 1. Qué es

Un asistente para todo el equipo de coordinación de Lymbika. Su principio: **trabaja para el equipo, no al revés**. Dice qué toca, prepara el trabajo (propuestas que se aprueban con un botón), lleva el seguimiento y verifica que se cumpla. Nadie llena el dashboard a mano: se le cuenta al asistente o se le pega el chat de WhatsApp, y él lo deja listo para aprobar.

## 2. Piezas y despliegue

| Pieza | Dónde | Despliegue |
|---|---|---|
| Strapi (datos, reglas, permisos, rutinas automáticas) | este repo, `src/api/*` | Render `lymbika-backend`, al hacer push a `main` |
| Servicio del asistente (Agent SDK + MCP privado) | `agente/servicio` | Render `lymbika-agente`, al cambiar `agente/servicio/**` |
| Interfaz (`/dashboard/asistente`, Configuración) | repo Lymbika-Frontend | AWS Amplify, al hacer push a `main` |

Flujo de un mensaje: navegador → Server Action (Amplify) → servicio del asistente (Render) → herramientas MCP → Strapi con el JWT del usuario. El chat es **asíncrono**: `/chat` con `asincrono` responde 202 y el navegador recoge la respuesta en `/progreso/:id` cada 2 s (Amplify corta las peticiones largas).

## 3. Lo que ve cada persona en `/dashboard/asistente`

- **Mi jornada** (arriba): "Ahora te toca…", cómo va, qué sigue; anillo con el porcentaje del día; "Tu día" con la misión y los bloques de su rutina, cada uno con palomita (se guarda en el navegador por cuenta y día). Botones que le piden el trabajo al asistente: ¿Qué hago ahora?, Cuéntame qué hiciste, Cierra mi día, ¿Dónde encuentro lo que necesito?
- **Panel Hoy**: vencidas, para hoy, por aceptar, bloqueadas, avisos; lista de control (control) e indicador (dirección).
- **Chat**: se escribe como se habla o se dicta; **Pegar** trae lo copiado de WhatsApp; cada respuesta trae **Copiar** y **WhatsApp**; las respuestas son cortas (máximo 5 puntos) y cada sección tiene color según su emoji.
- **Propuestas**: tarjetas con Aprobar / Editar / Rechazar; **Aprobar todas**. Nada se guarda sin aprobar.
- **Atajos**: Llena los casos sin siguiente paso (de 5 en 5), ¿Qué propones esta semana? (dirección), atender mensaje e importar chat de WhatsApp.
- **← Panel** regresa al dashboard; "Ir a Operación" al CRM de casos.

### Agregado el 1-dic (tarde)
- **Lo siguiente** (una cosa a la vez, con color): escalado > vencida > para hoy > su bloque > "Empieza por…" > lo que falta registrar > entrega de turno. Botones **Ayúdame** / **Ya quedó**; lo demás en **Ver todo**.
- **Tus herramientas** (4 botones según puesto): médico, dirección general, dirección médica (cotizaciones, números del mes, aseguradoras, pagos), agenda, seguimiento, cotizaciones, control. Incluye **Foto al paciente**, **Pregúntame por mis casos** y **Entrega de turno**.
- **El equipo de un vistazo** (semáforo por persona): solo control y dirección general.
- **Foto al paciente**: busca por nombre, comprime en el teléfono y sube a los documentos del caso por `POST /api/cases/by-token/:token/documents` (la misma ruta de Operación). El asistente no la lee (A1).
- **Aviso por WhatsApp**: al dejar una tarea a otra persona, tarjeta `aviso_tarea` con botón `wa.me` a su número (`GET /operacion/equipo` trae `whatsapp` y `documentId`).
- **Respuestas con botones**: si la respuesta termina en `Opciones: A · B · C`, la interfaz las muestra como botones.
- **Correo de rutinas**: solo título, notas y puntos (sin datos crudos).

## 4. Quién ve qué

- **Equipo** = usuarios cuyo rol tiene `case.find`. Configuración › Equipo lista a todos ellos (incluye especialistas y, mientras no se separe el rol, cajeros del POS: pendiente B1 de la revisión).
- **Especialistas** (usuario ligado a un doctor): solo los casos de sus pacientes (Operación y asistente). No ven al equipo, Configuración, lo confidencial ni la guía organizacional. Sin horas de jornada no reciben rutinas ni tareas automáticas.
- **Confidencial** (pagos, nómina, facturación, contratos…): solo quien tiene `veConfidencial`; Strapi lo exige también al crear y asignar esas tareas.
- **Configuración**: solo nivel `direccion` o `direccion_medica`.
- **Guía organizacional V3** (`conocimiento_organizacional`): equipo con nivel asignado, no especialistas; cada lectura queda registrada (`GET /operacion/conocimiento/lecturas`, solo dirección).

## 5. Configuración que lo hace funcionar (sin código)

1. **Configuración › Equipo**: a cada integrante, horas de jornada (0 = no recibe tareas ni avisos), horario, áreas (seguimiento, cotizaciones, agenda, administración, control, datos…) y nivel. Las tareas automáticas se reparten por área y capacidad.
2. **Configuración › Funciones y horarios**: subir el documento de perfiles (.docx o .json). En la vista previa se liga cada perfil con su cuenta; una cuenta puede tener varios perfiles (alguien con dos papeles) y su rutina los junta. Para cambiar asignaciones se vuelve a subir el documento. Si no trae código `LOS-…`, el nombre del archivo hace de nombre del documento.
3. **Render `lymbika-backend`**: `OPERACION_CRON=true` (rutinas automáticas y detección cada 2 h).
4. **Render `lymbika-agente`**: `AGENTE_CLAVE_SERVIDOR` (obligatoria en producción: sin ella rechaza todo), `AGENTE_ESFUERZO` (low/medium para responder más rápido), `AGENTE_MODELO` opcional; archivo secreto con la guía V3 en `/etc/secrets/lymbika-conocimiento-organizacional-v3.txt`.
5. **Amplify**: `AGENTE_URL` y `AGENTE_CLAVE_SERVIDOR` (la misma de Render), y el build spec debe copiarlas: `env | grep -e AGENTE_URL -e AGENTE_CLAVE_SERVIDOR >> .env.production`. Después de cambiar variables: Redeploy.

## 6. Ritmo automático (con `OPERACION_CRON=true`, hora de Ciudad Juárez)

- Cada 2 h (minuto 05): detección → tareas de casos sin siguiente paso, sin responsable, 48 h quietos, cirugías con pendientes, postoperatorios.
- 9:00 brief de cada quien; 13:30 y 17:00 preguntas de seguimiento; 17:00 reporte del día; 17:30 supervisión para control; cierre para dirección médica; 19:00 resumen del día para dirección general; lunes planeación; viernes resumen semanal (WBR).
- Lista de control: quién lleva horas sin avance, compromisos vencidos, falta de captura (terminó su jornada sin ningún registro) y registros que su perfil pide y no hizo.

## 7. Cómo se comporta el asistente (reglas del prompt, `agente/servicio/src/agente.ts`)

- 22: tono de compañera, breve (máximo 5 puntos; el detalle si lo pide).
- 25: "¿Qué hago?" → qué toca, cómo va, 3 cosas con su siguiente paso; ofrece preparar la primera.
- 26–27: registro conversacional y memoria (registrar_trabajo, consultar_registros).
- 28: guía organizacional V3 como referencia.
- 29: "Cierra mi día".
- 30: dirección: qué preguntar ("¿cómo vas con…?") y qué delegar ("pídele a…"); sus proyectos y encargos se vuelven tareas.
- 31: lo periódico de cada perfil (lunes, viernes, cierre de mes).
- 32: llena el dashboard por el equipo (casos sin siguiente paso, de 5 en 5, para "Aprobar todas").
- 33: propuestas para crecer (dirección): 2 o 3 acciones por semana con el dato, quién y cuándo.
- 34: médicos: "¿qué hago?" = sus pacientes; nunca diagnóstico.
- 35: fluido: supone y avisa; pregunta solo si hay ambigüedad; cierra con "Opciones:".
- 36: ayuda a registrar lo que falta en un solo paso, sin presión.
- 37: entrega de turno para quien sigue (tarea + aviso).
- 38: pregunta para llenar casos (busca primero en bitácora, WhatsApp, registros y Drive).
- 10 (cambiada): pacientes por nombre; en el chat nombre de pila + folio; en reportes y correos, solo folio.
- Siempre: el modelo interpreta, el backend autoriza; identidad del JWT; no diagnostica; nada se escribe sin aprobación salvo notas, registros y tareas.

## 8. Lecciones del despliegue (30-nov / 1-dic)

- "El asistente no está bien configurado en el servidor" = la clave entre servidores no coincide o el build de Amplify no la copia.
- "No se pudo conectar con el servidor" = la respuesta tardó más de lo que Amplify espera; se resolvió con el chat asíncrono.
- Si el asistente "solo habla de casos", faltan perfiles o jornadas en Configuración.
- `pkill -f "next start"` no detiene el servidor de Next 16 (el proceso se llama `next-server`).

## 9. Decisiones pendientes (no las toma el agente)

- **A1/C4**: datos reales de pacientes hacia Anthropic (aviso de privacidad y términos, o limitar a casos de prueba). Decide dirección.
- **A2**: si dirección médica puede darse acceso a lo confidencial. **A3**: manifest de la app instalable. **B1**: separar el rol del POS del de administración.

## 10. Siguiente trabajo sugerido

0. **Bandeja lista cada mañana (prioridad).** A las 7:30 (lun–vie, `America/Ciudad_Juarez`), por cada persona con jornada, el asistente prepara sin que nadie pregunte:
   (a) confirmaciones de las citas de mañana, redactadas, con botón de WhatsApp;
   (b) sus casos sin movimiento con propuesta (próxima acción, responsable, fecha).
   Al abrir, "Lo siguiente" dice "Te dejé N cosas listas" y se aprueban con "Aprobar todas".
   Requisitos:
   - Propuestas persistentes en Strapi (colección nueva en la zona del asistente, p. ej. `propuesta-pendiente`): dueño, tipo, contenido firmado, caso, versión del caso (para no pisar cambios), caducidad de 24 h y estado (pendiente, aprobada, rechazada, caducada).
   - El token firmado actual sigue siendo la autorización al aplicar.
   - Corrida idempotente por persona y día (`opKey bandeja:<persona>:<día>`).
   - Tope de gasto por corrida y por día (variables apagadas por defecto); sin `OPERACION_CRON=true` no corre.
   - Registro de cada corrida (personas, propuestas y costo).
   - Pruebas: no duplica al correr dos veces; caduca; si el caso cambió, la propuesta se marca vieja; respeta el alcance (médicos y confidencial).
   - Avisar a dirección (A1): es el mismo tipo de dato que hoy, con más volumen.
1. **Calendario de Lymbika**: herramienta para juntas y recordatorios del equipo en un Google Calendar compartido con la cuenta de servicio (ya existe la integración para agendas de médicos en `servicios/calendario.ts`).
2. **WhatsApp entrante (API oficial de WhatsApp Business)**: proyecto aparte; necesita número dedicado y verificación de Meta.
3. Rehacer el avance de "Mi jornada" con evidencia (las palomitas se marcan sin leer).
4. Revisión de Adrián: C1, C5, C7–C18.
