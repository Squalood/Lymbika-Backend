# Propuesta: dónde vive el servicio del asistente

**Estado:** propuesta para la revisión de Adrián y la decisión del Dr. Parra. No hay código, despliegue ni secretos reales en este documento. Nada de esto se ejecuta sin aprobación (ver `agente/CLAUDE.md`).

## Situación actual

- **Frontend:** Next.js 16 en AWS Amplify. Las Server Actions corren en Lambda.
- **Strapi:** en Render (`lymbika-backend.onrender.com`); despliega al hacer push a `main`.
- **Servicio del asistente** (`agente/servicio`): Node 22 con el Agent SDK 0.3.325, que lanza un subproceso por conversación. Tiene su propio servidor HTTP: `/chat`, `/propuestas/aplicar`, `/importar-whatsapp`, `/progreso/:id` y `/salud`.
- **El bloqueo:** el servicio escucha solo en `127.0.0.1` (`src/servidor.ts`, `listen`) y no tiene autenticación de servicio: confía en que solo lo llame el servidor del frontend con el JWT del usuario. Desde Amplify (Lambda, otra red) **no se puede alcanzar** tal como está.
- **Estado en memoria:** el id corto de las propuestas, el dueño de cada sesión, el límite de peticiones y el progreso viven en la memoria del proceso. Por eso tiene que ser **una sola instancia**. Un reinicio pierde los ids cortos, pero el token firmado que guarda la interfaz sigue sirviendo.
- **Transcripciones:** las sesiones del SDK se guardan en `AGENTE_DIR_DATOS` (disco) para poder continuar una conversación. Llevan datos ya minimizados de casos.

## Requisitos

1. Alcanzable por HTTPS desde el servidor del frontend (Lambda). No desde navegadores: sigue sin CORS.
2. Una sola instancia.
3. Disco persistente pequeño para `AGENTE_DIR_DATOS`, con una retención definida.
4. Acceso a Strapi (`STRAPI_URL`).
5. Secretos como variables del proveedor, nunca en el repositorio: `ANTHROPIC_API_KEY` (exclusiva, con tope de gasto), `AGENTE_SECRETO_PROPUESTAS` (32 o más caracteres) y un secreto de servicio nuevo (abajo).
6. Linux x64 con Node 22: el SDK trae su binario para esa plataforma.

## Opciones

| Opción | A favor | En contra |
|---|---|---|
| **A. Render, Web Service** (recomendada) | Mismo proveedor que Strapi; una instancia; disco persistente; HTTPS; health check en `/salud`; variables de entorno; despliegue por rama, así que staging y producción quedan separados | El endpoint queda público en internet: hace falta el secreto de servicio. Costo de una instancia pequeña más el disco (verificar precio vigente) |
| B. Railway | Parecido a Render; el playbook lo mencionaba para staging | Agrega un proveedor más que administrar |
| C. Dentro de Amplify o Lambda | Sin servidor aparte | No sirve: el SDK lanza un subproceso, las conversaciones duran hasta minutos y no hay disco persistente |
| D. Managed Agents de Anthropic | Anthropic hospeda el loop | Cambia el stack (no autorizado). Evaluarlo más adelante |

## Cambios de código necesarios (pequeños; requieren revisión de seguridad)

1. **Servicio:** host de escucha configurable (`HOST`). Por defecto, `127.0.0.1`; en Render, `0.0.0.0`.
2. **Servicio:** secreto de servicio obligatorio en cuanto escuche fuera de `127.0.0.1`. Un encabezado (p. ej. `X-Agente-Servicio`) se compara en tiempo constante; sin él, responde 401 antes de mirar el JWT. Es defensa en profundidad: el JWT del usuario ya se valida contra `/users/me`.
3. **Frontend:** `app/data/services/agente-service.ts` envía ese encabezado con `AGENTE_TOKEN_SERVICIO`, una variable solo de servidor, igual que `AGENTE_URL`.
4. **Amplify:** `AGENTE_URL` y `AGENTE_TOKEN_SERVICIO` como variables de entorno. Son las primeras variables solo de servidor del frontend. Hay que confirmar en staging que lleguen al runtime de las Server Actions; según la documentación de Amplify, puede hacer falta escribirlas en `.env.production` durante el build (`amplify.yml`, que hoy no está en el repositorio).
5. **Retención:** borrar las transcripciones de `AGENTE_DIR_DATOS` con más de N días (propuesta: 30), con una tarea del propio servicio.
6. **Logs:** confirmar que no se registran cuerpos de peticiones ni respuestas.

## Plan por etapas

1. **Staging:** Strapi de staging (rama de Neon que no sea `main`), el servicio en Render (servicio de staging) y una rama de preview de Amplify apuntando a él. Solo datos sintéticos. Repetir `probar.sh` contra Postgres y las pruebas en navegador.
2. **Producción:** solo después de la aprobación de privacidad. Servicio de producción en Render y `AGENTE_URL` en la rama `main` de Amplify. El acceso ya está limitado al equipo (mismo `verificarAcceso` que Operación).
3. **Rollback:** quitar `AGENTE_URL` en Amplify. La pantalla muestra "no configurado" y el dashboard sigue funcionando sin IA.

## Decisiones pendientes

- Opción A (Render) o B (Railway).
- Secreto de servicio: sí o no, y su nombre.
- Días de retención de las transcripciones.
- Modelo: Claude Opus 5.5 (el actual) o Claude Sonnet 5.5 (la mitad del costo por token), y el tope mensual de gasto.
- Confirmar una sola instancia mientras el estado viva en memoria.
