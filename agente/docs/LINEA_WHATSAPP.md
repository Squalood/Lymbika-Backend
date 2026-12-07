# Línea de entrada de WhatsApp

Fase 1 no se integra con WhatsApp. Este documento fija cómo registrar **por qué línea entró** un caso, para que el reporte de origen pueda distinguirlas cuando haya más de una.

## Hoy

- Línea principal: **656 110 0446** (`+52 656 110 0446`).
- `case.channel = whatsapp` dice que entró por WhatsApp, pero no por cuál número. Con una sola línea basta.
- El reporte de origen (`GET /reportes/origen`) ya cuenta por `channel`, `originType`, `source`, `landingPath`, `utm_source` y `utm_campaign`, y muestra cuántos casos no tienen canal (`sinCanal`).

## Convención propuesta (sin cambios de esquema)

Cuando exista una segunda línea, coordinación registra la línea en `source`, que ya existe y que el reporte ya agrupa (`porSource`):

| Entrada | `channel` | `source` |
|---|---|---|
| WhatsApp, línea principal | `whatsapp` | `whatsapp:6561100446` |
| WhatsApp, otra línea | `whatsapp` | `whatsapp:<10 dígitos de esa línea>` |
| Enlace `wa.me` desde el sitio o una campaña | `whatsapp` | `whatsapp:<línea>` + `utm_source` / `utm_campaign` del enlace |

- Siempre 10 dígitos, sin espacios ni `+52`, para que se agrupen igual.
- `source` hoy lo llenan el intake web (`procedure_page`, etc.) y el lifecycle (`coordinacion` si va vacío). Para casos de WhatsApp capturados a mano, coordinación pone `whatsapp:<línea>` en lugar de dejar `coordinacion`.

## Fase 2 (integración con WhatsApp)

- La API de WhatsApp Business entrega en cada mensaje el `phone_number_id` de la línea que recibió. El servicio que cree el caso traduce ese id a `whatsapp:<10 dígitos>` con una tabla de configuración (no en el código) y lo escribe en `source`.
- Si se necesita filtrar o reportar por línea con más detalle, se propone un campo aditivo `entryLine` (texto, 10 dígitos) en `case`. No se agrega en fase 1.

## Línea de consultas y triage asistido (30-nov-2026)

- **Decisión del Product Owner:** ninguna línea se conecta directo a un bot ("divagan mucho"). Una persona atiende la línea y usa el asistente como apoyo.
- Línea de consultas: **656 861 2147**, distinta de la del catálogo de farmacia. Configurable con `AGENTE_LINEA_WHATSAPP` en el servicio del asistente.
- Los casos que el asistente da de alta desde un mensaje de esa línea llevan `channel = whatsapp` y `source = whatsapp:6568612147`, con la convención de arriba.
- El flujo completo (revisión sin modelo, horarios verificados, respuesta lista para enviar, cita aprobada y escalamiento) está en `agente/servicio/README.md`, sección "Triage de WhatsApp".
- Si algún día se conecta la API de WhatsApp Business, la misma revisión y las mismas herramientas sirven para un modo "borrador" (el asistente prepara y una persona aprueba antes de enviar). No se habilita sin aprobación.


## Grupo interno del equipo (6-dic-2026)

- La decisión de no conectar ninguna línea a un bot sigue en pie y se refiere a las líneas de **pacientes**. El agente del grupo "Lymbika Equipo" atiende solo al equipo: ignora cualquier número que no esté en un perfil del equipo. Ningún paciente le escribe.
- Necesita un número del negocio propio en Cloud API, con OBA. Detalle, límites (8 participantes, sin botones) y cómo activarlo: `agente/servicio/README.md`, sección "Grupo de WhatsApp del equipo".
