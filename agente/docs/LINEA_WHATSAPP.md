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
