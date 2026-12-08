# Despliegue del servicio del asistente

El asistente tiene tres piezas en producción:

| Pieza | Dónde | Qué hace |
|---|---|---|
| Strapi (`Lymbika-Backend`) | Render, servicio **lymbika-backend** (ya existe) | Datos, permisos, rutinas del equipo (panel "Hoy", correos) |
| Servicio del asistente (`agente/servicio`) | Render, **servicio aparte** (lymbika-agente) | Chat con el modelo, triage de WhatsApp, propuestas firmadas |
| Frontend (`Lymbika-Frontend`) | AWS Amplify | `/dashboard/asistente`, `/dashboard/configuracion`, avisos |

Esta guía prepara el servicio aparte. **No despliega nada**: cada paso lo hace una persona en el panel de Render o de Amplify. Los valores de las variables nunca van al repositorio ni al chat; aquí solo van los nombres.

## 1. Render: web service aparte

Se puede crear de dos formas:

- **Blueprint:** New → Blueprint → repo `Squalood/Lymbika-Backend` → "Blueprint path" = `agente/servicio/render.yaml`.
- **A mano:** New → Web Service → mismo repo, con los valores de la tabla.

| Campo | Valor |
|---|---|
| Name | `lymbika-agente` |
| Branch | `main` |
| Root Directory | `agente/servicio` |
| Runtime | Node (variable `NODE_VERSION=22`) |
| Build Command | `npx -y npm@11.6.2 ci` |
| Start Command | `npm start` |
| Health Check Path | `/salud` |
| Auto-Deploy | On Commit |
| Build Filters (Included Paths) | `agente/servicio/**`, para que solo se redespliegue cuando cambia el servicio |
| Región | La misma que `lymbika-backend`: menos latencia entre los dos |
| Plan | De pago (Starter o mayor). En el gratuito, el servicio se duerme a los 15 min y el primer mensaje del día tarda |

Notas:
- **No poner `NODE_ENV=production`.** `npm start` usa `tsx`, que es dependencia de desarrollo, y `npm ci` la omitiría.
- **Revisar que Auto-Deploy esté encendido.** El 30-nov no se observó que lymbika-agente reiniciara después de los merges a `main`, aunque tocaron `agente/servicio/`. Si está en "Off" (o en "After CI checks pass" sin CI), hay que usar **Manual Deploy → Deploy latest commit** después de cada merge.
- Los datos en `AGENTE_DIR_DATOS` (transcripciones del SDK) viven en el disco efímero y se pierden en cada despliegue. No hacen falta para operar.

## 2. Variables del servicio del asistente (Render › lymbika-agente › Environment)

**Obligatorias:**

| Variable | Para qué |
|---|---|
| `NODE_VERSION` | `22` |
| `AGENTE_HOST` | `0.0.0.0` (escuchar detrás del proxy de Render) |
| `STRAPI_URL` | Base de Strapi, sin `/` final (la URL de lymbika-backend) |
| `AGENTE_SECRETO_PROPUESTAS` | 32+ caracteres aleatorios: firma de las propuestas |
| `AGENTE_CLAVE_SERVIDOR` | 32+ caracteres aleatorios: solo el servidor del sitio puede llamar al servicio. **La misma va en Amplify** |
| `ANTHROPIC_API_KEY` | Llave exclusiva del asistente, sin comillas |

`PORT` lo pone Render solo; no se define.

**Opcionales** (vacías = valor por defecto):

| Variable | Por defecto | Para qué |
|---|---|---|
| `AGENTE_MODELO` | `claude-opus-5-5` | Modelo |
| `AGENTE_ESFUERZO` | `high` | Cuánto razona: low, medium, high, xhigh o max |
| `AGENTE_MAX_TURNOS` / `AGENTE_MAX_COSTO_USD` | 20 / 1 | Topes por mensaje |
| `AGENTE_EXPEDIENTE_COMPLETO` | apagada | `1` permite `leer_expediente` con casos reales. Condición de privacidad pendiente |
| `AGENTE_LINEA_WHATSAPP` | `6568612147` | Línea de consultas: va en `source` de los casos |
| `AGENTE_SITIO_URL` | `https://lymbika.com` | Enlaces del catálogo |
| `GOOGLE_CUENTA_SERVICIO_JSON` | — | Drive (Excel) y Google Calendar (agendas de médicos generales) |
| `AGENTE_VERIFICAR_MODELO` | encendida | `0` apaga la llamada mínima al modelo al arrancar |
| `AGENTE_DIR_DATOS` | `.datos` | Carpeta de transcripciones |

No se usan en producción: `GOOGLE_TOKEN_URL` y `GOOGLE_API_URL` (solo apuntan las pruebas a un simulador) y `AGENTE_ORIGENES` (el servicio no expone CORS).

## 3. Variables de Strapi relacionadas (Render › lymbika-backend › Environment)

No son del servicio aparte, pero el asistente depende de ellas:

| Variable | Para qué |
|---|---|
| `OPERACION_CRON` | `true` enciende las rutinas del equipo: brief, seguimiento 13:30 y 17:00, supervisión 17:30, cierre para dirección médica, resumen del día para dirección general (19:00) y detección |
| `RESUMEN_DIA_HORA` | Opcional. Hora (HH:MM, Juárez) del resumen del día de dirección general; por defecto `19:00` |
| `OPERACION_DIAS` | Días hábiles, por defecto `1-5` |
| `OPERACION_CORREO` | `false` apaga el correo de las rutinas: siguen en el panel "Hoy". Interruptor del servidor; dirección también lo apaga desde `/dashboard/configuracion`. Las alertas de urgencia siempre salen |
| `RESUMENES_CRON`, `RESUMEN_DIRECCION_EMAILS` | Resúmenes por correo |
| `SMTP_HOST` (y las demás `SMTP_*`), `EMAIL_FROM`, `CASE_NOTIFY_EMAILS`, `CLIENT_URL` | Correo y enlaces del dashboard en los correos |

## 4. Amplify (frontend): para que encuentre el servicio

| Variable | Valor |
|---|---|
| `AGENTE_URL` | URL pública del servicio, sin `/` final (p. ej. `https://lymbika-agente.onrender.com`) |
| `AGENTE_CLAVE_SERVIDOR` | La **misma** que en Render |

Las dos son solo de servidor (sin `NEXT_PUBLIC_`). Amplify no las pasa al SSR por sí solo: el build spec las copia antes del build.

```yaml
build:
  commands:
    - env | grep -e AGENTE_URL -e AGENTE_CLAVE_SERVIDOR >> .env.production
    - npm run build
```

Después de cambiarlas, hay que volver a desplegar en Amplify (Redeploy this version).

## 5. Verificar (sin datos de pacientes)

1. `https://<servicio>/salud` debe responder `{"ok":true,"modelo":"ok"}`.
   - Si dice `"modelo":"falla"`, el `motivo` y la línea `fallo_modelo` del log de Render dicen la causa: `clave_invalida`, `sin_saldo`, `modelo_no_disponible`…
   - Detalle en `agente/servicio/README.md` › "Si el chat no responde".
2. En lymbika.com, con un usuario del equipo, abrir `/asistente`: debe llevar a `/dashboard/asistente`, pasando antes por el inicio de sesión si no hay sesión.
3. Preguntar "¿Cuáles son mis pendientes de hoy?".
   - Si responde "El asistente no está bien configurado en el servidor", `AGENTE_CLAVE_SERVIDOR` no coincide entre Render y Amplify.
   - Si dice "no está configurado", falta `AGENTE_URL` en el build de Amplify.

## 6. Orden al publicar cambios

1. Primero el backend (merge a `main` → Render publica Strapi y, si cambió `agente/servicio/`, el servicio).
2. Confirmar que Strapi responde con la versión nueva y que `/salud` del servicio dice `ok`.
3. Después el frontend (merge a `main` → Amplify). El frontend puede pedir campos nuevos de Strapi: si se publica antes, la bandeja o el panel fallan con 400.

## Rollback

- Render: **Rollback** al despliegue anterior en el servicio afectado.
- Amplify: **Redeploy** de la versión anterior.
- Apagar el servicio del asistente no afecta el dashboard: Operación y la aprobación manual siguen funcionando.
