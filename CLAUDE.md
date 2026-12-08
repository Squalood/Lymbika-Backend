# Lymbika-Backend — memoria del proyecto para Claude

Contexto general (máquina, Neon `dev-local` vs `main`, `.env` local vs `.env.production`, flujo local → Render): ver `..\..\CLAUDE.md`. Aquí solo lo específico de este repo.

## Qué es
- API + admin de Lymbika (tienda de farmacia en línea, servicios médicos/cirugías, membresía, casos de pacientes y POS de farmacias). Lo consumen `Lymbika-Frontend` (www.lymbika.com) y `point-of-sale`.
- Strapi **5.36** + TypeScript, Node ≤ 22. BD Postgres (Neon) vía `DATABASE_URL`; también soporta sqlite/mysql (`config/database.ts`, sin defaults a propósito: si falta una variable revienta el arranque).
- Deploy: Render (`lymbika-backend.onrender.com`), despliega al hacer push a `main`.
- Media: provider **aws-s3** (bucket privado + CloudFront, `AWS_CDN_URL`). Cloudinary es legado (la dependencia sigue en package.json; los `scripts/` de migración la mencionan).
- Correo: nodemailer contra SMTP de Resend, solo si existe `SMTP_HOST` (`config/plugins.ts`).
- Stripe SDK v17 (`STRIPE_KEY`, `STRIPE_WEBHOOK_SECRET`). Variables documentadas en `.env.example` (no leer `.env`/`.env.production`).

## Comandos
- `npm run develop` → admin y API en http://localhost:1337 (autoreload; **sincroniza el esquema de la BD**).
- `npm run build` (compila admin) · `npm run start` (prod, sin autoreload).
- No hay linter. Pruebas solo del asistente (vitest, en `agente/servicio`, contra Strapi local SQLite): `bash agente/servicio/scripts/probar.sh`. Lo demás se verifica compilando (`npm run build`) o arrancando `develop`.
- `node scripts/probar-webhook.js` manda eventos firmados al webhook local sin Stripe CLI.

## Mapa de content types (`src/api/*`)
Casi todos usan controller/service/router de fábrica (`factories.createCore*`, archivos de 2–7 líneas). Lo personalizado se indica con ★.

**Catálogo / tienda en línea**
- `product` (precio, `priceMember`, `priceInpatient`, `impuesto`, `stock_central`, lotes, stock por farmacia), `category`, `laboratorio`, `review` ★ (`create` fuerza `user` = usuario del JWT).
- **Ficha clínica** (base del futuro chatbot; guía completa en `docs/ficha-clinica-productos.md`): `product` tiene `tipoProducto`, `composicion` (componente `producto.composicion` → `principio-activo`), forma, vía, contenido, `fraccion` COFEPRIS, `edadMinimaMeses`, `indicaciones`, posología, `estadoFicha` (`pendiente`/`revisada`; null en productos anteriores = sin capturar) y `fuenteInfo`. Lo que depende de la sustancia (embarazo, lactancia, contraindicaciones, interacciones, `causaSomnolencia`, `esAntibiotico`, ATC) vive en `principio-activo` y se captura una vez. `indicacion` (síntomas, `senalesAlarma`, relación con `service`/especialidades). Ambas sin draft.
  - ★ `sal` y `conReceta` se **derivan** de `composicion` y `fraccion` (I–IV = receta) cuando hay datos; si no, se respetan los manuales. Middleware del Document Service en `src/api/product/utils/derivar-ficha.ts` (registrado en `register()`), escribe por SQL por fila. Editarlos a mano en un producto con ficha no sirve: se recalculan al guardar.
  - `principio-activo` e `indicacion` también tienen `estadoFicha`/`fuenteInfo`: lo generado por IA queda `pendiente`.
  - Pre-llenado con IA: `scripts/prellenar-fichas.js` (Claude Opus 5.5 vía `@anthropic-ai/sdk`; pasos `productos` → `catalogos` → `csv` → revisión en Excel → `aplicar-catalogos` → import del POS; avance en `scripts/prellenado/`, ignorado en git). Solo campos vacíos, nunca fichas `revisada`, `fuenteInfo = ia`, sin posología; no baja un producto con receta a venta libre. El bot solo debe recomendar productos `revisada` (con sus principios activos revisados) de fracción V–VI o no medicamentos.
- `order` ★ — `create`: acepta solo `{id, quantity}`, precios desde Strapi (`status: 'published'`), precio de miembro si `membershipActive`, envío `DELIVERY_COST_MXN`, crea sesión de Stripe Checkout; **no valida stock** (el stock es del POS). Ruta extra `GET /orders/by-session/:sessionId` (`routes/order-consulta.ts`).
- `stripe` ★ (sin content type) — `POST /api/stripe/webhook` (`auth: false`, única ruta pública por firma). Verifica firma con el cuerpo crudo, idempotencia con `stripe-event` (`eventId` único, estados recibido/procesado/ignorado/fallido) y despacha a `handlers/orders.ts` (marca órdenes pagadas) y `handlers/subscriptions.ts`.
- `export` ★ (sin content type) — `GET /export/products` (CSV con BOM, incluye la ficha clínica), `POST /export/products/import[?dryRun=true][&crearFaltantes=true][&soloVacios=true][&crearProductos=true]` (multipart `file` o JSON `csv`; separador `,` o `;`; `crearFaltantes` da de alta solo con nombre los principios activos/indicaciones que no existan; `soloVacios` descarta celdas de campos ya capturados; sin `crearProductos` una fila sin documentId es error; el POS manda soloVacios activado y crearProductos apagado por defecto), `GET /export/products/:documentId/prompt` (texto para llenar la ficha de un producto con ChatGPT/Claude; §5.6 de la guía), `POST /export/products/reset-stock`. Los botones Exportar/Importar/Copiar prompt del POS van con el JWT del usuario: permisos `exportProducts`/`importProducts`/`fichaPrompt` **solo al rol Operador** (Authenticated = clientes de la tienda); `reset-stock` a ningún rol. Import: celda vacía = no cambia, `-` = borra, fila con cualquier error se salta entera, principios activos/indicaciones/categorías se resuelven por nombre y deben existir, **nunca importa `stock_central`**. Reglas completas en `docs/ficha-clinica-productos.md` §5.4.

- `recomendador` ★ (sin content type) — `POST /recomendador/chat`: chat público de lymbika.com que sugiere productos de venta libre (Claude Haiku 5.5, herramientas de solo lectura; lógica en `utils/`: `reglas.ts` = reglas de seguridad en código, `chat.ts` = ciclo con Claude). Apagado sin `RECOMENDADOR_ACTIVO=true`; permiso `recomendador.chat` al rol Public. No guarda conversaciones. Pruebas con el modelo real: `scripts/probar-recomendador.js`. Guía: `docs/recomendador.md`.
- `principio-activo` e `indicacion` completan su `slug` en lifecycles (`src/utils/slug.ts`); los viejos se llenan con `scripts/llenar-slugs.js`.

**Membresía / usuarios**
- `membership` (planes; `stripePriceIdP`/`F` = personal/familiar), `membership-page` (single).
- `subscription` ★ (sin content type) — `POST /subscription/checkout` y `/subscription/portal` (Customer Portal). Planes leídos solo vía `services/planes.ts`.
- `stripe/services/membership.ts` = **única** regla de `membershipActive` (active/trialing/past_due conceden).
- `profile` ★ — `PUT /profile`: el usuario edita solo `firstName`, `lastName`, `bio` (reemplaza el `update` de users-permissions, que dejaba regalarse la membresía).
- `src/extensions/users-permissions/`: campos extra del `user` (Stripe, suscripción, `membershipManual`, `membershipActive`) y `strapi-server.ts` que hace visible `provider` en el admin.

**Clínicas / servicios médicos**
- `clinic`, `doctor`, `hospital`, `service` (especialidad), `medical-service` (con landing: hero, FAQ, galería, hospitales), `service-rate` (precio por servicio+doctor+clínica, paquetes), `surgery`, `faq-group`.
- Diseño nuevo de clínicas (nov-2026; detalle en el CLAUDE.md del front): `clinic.disenoNuevo` lo activa por clínica; `clinic` suma `heroEyebrow`, `heroPills`, `heroImageMobile`, `urgencia` (componente `clinic.urgencia`), `hospitals` (manyToMany ↔ `hospital.clinics`), `faq_group` (oneToOne ↔ `faq-group.clinic`), `mensajeWhatsapp`, `textoEquipo`, `avisoLegal`. `service-rate` (= paquete) suma `enCatalogo`, `tituloTarjeta`, `descripcion`, `periodo`, `detallePrecio`, `textoSinPrecio`, `noIncluye`, `estiloTarjeta`, `icono`. `medical-service` suma `paraQuien` y `pasos` (componente `item.paso`). Todo opcional: sin capturar, el front cae al diseño anterior.
- `case` ★ — casos de pacientes (sin draft). Rutas públicas en `routes/case-paciente.ts` (`auth: false`): `POST /cases/intake`, `GET /cases/by-token/:token`, `POST /cases/by-token/:token/documents`. Ningún rol debe tener permisos sobre el core router de `case`. `lifecycles.ts` completa token/número (`LYM-<año>-<000001>`)/link si se crea desde el panel (`utils/identidad-caso.ts`); `utils/notificar-caso.ts` avisa por correo a `CASE_NOTIFY_EMAILS` con datos mínimos y nunca lanza.

**Asistente (en `main` desde el 29-nov-2026; desarrollo en la rama `agente/fase-0`; ver `agente/docs/`)**
- `actividad` ★ — bitácora de un caso (nota, cambio_etapa, captura, resumen, sistema), `opKey` único (índice en `src/index.ts`), inmutable. Rutas propias `GET/POST /actividades` con los permisos de `case` (`find` para leer, `update` para escribir); el especialista solo ve lo de sus casos (`case/utils/alcance.ts`). `cambio_etapa`/`sistema` solo los escribe el servidor: el lifecycle de `case` registra cada cambio de `estado`.
- `tarea` ★ — caso, título, responsable (del equipo), vencimiento, estado, `opKey` único. `GET/POST /tareas`, `PUT /tareas/:id`, mismos permisos.
- `resumen` ★ (sin content type) — `GET /resumenes/diario`, `/resumenes/semanal`, `/reportes/origen`. Cálculo puro sin IA en `utils/calculo.ts`, fechas de `America/Ciudad_Juarez` (`case/utils/fechas.ts`); en producción excluye `isTest`. Correo por el SMTP existente con cron (solo con `RESUMENES_CRON=true`).
- Triage de WhatsApp (asistente): `agenda-medico` (sin draft; tipo google/doctoralia/whatsapp, horario de consulta; `GET /agendas` solo equipo), `case.estadoContacto` + `case.citaConsulta` (el lifecycle registra cada cambio de contacto), `user.whatsapp`, `procedimiento.clave` (`triage-whatsapp` = responsable/respaldo de los escalados). Detalle en `agente/servicio/README.md`.
- Supervisión, proyectos y vencidos (dic-2026): `nivelEquipo: control` = supervisión (solo tareas `control`/`regulatorio`, `operacion/utils/equipo.ts`); proyectos sin caso en `operacion/utils/proyectos.ts` (estado en `ajuste-operacion.proyectos`, requisitos = `tarea.proyecto`, con fecha y cierre con evidencia; "Regulatorio Farma RC" inicial); escalamiento de vencidos en `operacion/utils/vencidos.ts` (`tarea.fechaCompromiso`, `tarea.avisoVencido`, rutina `vencidos`, `PUT /tareas/:id/compromiso`). Pruebas con otro puerto: `PUERTO=1338 bash agente/servicio/scripts/probar.sh`.
- Grupo de WhatsApp del equipo (dic-2026, apagado sin variables): webhook, propuestas «confirmo N» y resumen en `agente/servicio/src/grupo/`; lado Strapi en `operacion/controllers/grupo.ts` + `utils/grupo.ts` (rutas `/operacion/grupo/*` con `auth: false` y `X-Grupo-Clave` = `GRUPO_WHATSAPP_CLAVE`; sin ella 404). Límite de Meta: 8 participantes por grupo.
- `contexto-empresa` (dic-2026) — qué construye la empresa y por qué: secciones rumbo (objetivos con meta), compromisos (proyecto, responsable, fecha), quién hace qué y reglas de la casa, cada una confidencial o no. Una fila por versión (`vigente`/`reemplazada`; `propuesta`/`rechazada` para cambios propuestos). Solo dirección la ve y edita (`GET/PUT /contexto-empresa`, bitácora sin el texto). El asistente la recibe por `POST /operacion/conocimiento/lectura` (filtrada por `veConfidencial`); sustituye al V3, que queda de respaldo. **Su contenido nunca va al repo** (ni semillas ni pruebas: textos sintéticos).
- `aprendizaje` (dic-2026) — memoria con aprobación del asistente: regla, alcance (equipo/persona/área), origen (corrección, rechazo, sugerencia, pregunta sin respuesta), tema, `requiereCodigo`, estado propuesta/aprobada/retirada, quién propuso y quién aprobó. El agente propone (`proponer_aprendizaje`, nunca con mensaje entrante ni en el grupo: C5); solo dirección aprueba, edita o retira (`PUT /aprendizajes/:id`, bitácora de Configuración); los aprobados entran al prompt de sistema (máx. 40, `GET /aprendizajes/activos`). Valida que no traiga datos de pacientes (`aprendizaje/utils/aprendizajes.ts`). Es distinto de `sugerencia` (comentario libre del equipo con estados nueva/revisada/hecha). Rutina `mejoras` (viernes 9:00, dirección) en `aprendizaje/utils/mejoras.ts`.
- `agente/servicio/` — servicio del asistente (Agent SDK + MCP privado), proyecto aparte, excluido del build. Strapi local con SQLite y semilla sintética: `bash agente/servicio/scripts/strapi-local.sh sembrar|develop`; pruebas: `bash agente/servicio/scripts/probar.sh`.

**Contenido / páginas (single types)**
- `home-page` (dynamic zone de `components/home/*`; ver `docs/home-page-migration.md`), `about-page`, `navbar-section`, `schedules-page`, `site-config` (constantes globales del frontend), `page` (collection, legado).

**POS / inventario**
- `caja-pos` (apertura/corte por farmacia, MXN/USD/tarjeta/transferencia), `venta-pos` (items = componente `venta-item` con `unitCost`, tax; `recargoTarjeta`, `managementFee`, `esProveedor`, `esMembresia`), `devolucion-pos`, `compra-pos` (items `compra-item` con `costoUnitario`, IVA, `destination_pharmacy`), `proveedor`, `factura` (borradores de CFDI, ligadas a venta/farmacia).
- `pharmacy`, `pharmacy-stock` (fila por producto-farmacia, `pairKey`), `inventory-lot` (lotes, caducidad, merma), `stock-transfer`, `stock-operation` (bitácora idempotente; sin controller/rutas).
- `pos-stock` ★ (sin content type) — toda la lógica en `services/stock-core.ts`; rutas `POST /pos-stock/{sale,return,purchase,transfer,adjust,count,discard-lot,move-all}` y `GET /pos-stock/levels`. Requieren JWT y habilitar cada acción al rol Authenticated en Users & Permissions.

## Patrones a respetar
- **Stock** (leer el encabezado de `src/api/pos-stock/services/stock-core.ts` antes de tocarlo):
  - `product.stock_central` = total; cada farmacia en `pharmacy-stock`; **bodega = total − Σ farmacias** (no se guarda). Ubicación `null`/`"bodega"` = bodega.
  - Todo movimiento dentro de `strapi.db.transaction` con `FOR UPDATE`; orden de bloqueo producto → farmacias. El cliente manda el documento (venta/compra/devolución) o el delta, nunca el valor final.
  - `stock_central` se escribe por SQL sobre `document_id`, nunca con el Document Service (re-publicaría el borrador del producto).
  - Cada operación registra `stock-operation` con `opKey` único (reintentos idempotentes). Lotes FEFO; fechas en zona `America/Mexico_City`. Devoluciones no tocan lotes.
  - Errores como `StockError(status, code, …)`; el controller los traduce a `{ error: { code } }` estable para el POS.
  - Los índices únicos (`pharmacy_stocks.pair_key`, `stock_operations.op_key`) se crean en cada arranque en `src/index.ts` (Strapi no los declara y el sync puede borrarlos).
- **Seguridad de precios/identidad**: el servidor resuelve precios, usuario y membresía; descartar cualquier campo extra del body (ver `order`, `subscription`, `profile`, `review`).
- Rutas custom de varios segmentos (`/orders/by-session/:x`, `/cases/by-token/:x`) para no chocar con `GET /:id` del core router. `auth: false` solo con otra forma de autenticación (firma, token secreto).
- Middleware `strapi::body` con `includeUnparsed: true` (`config/middlewares.ts`): necesario para la firma de Stripe. El CSP deriva el dominio del CDN de `AWS_CDN_URL`.
- `src/index.ts` bootstrap: suscripción a lifecycles de `plugin::upload.file` que genera variantes WebP en S3 vía `lib/media-variants.js` (JS fuera de `src/` porque el build solo transpila `.ts`; nunca lanza). Reparación: `scripts/sync-new-media.js --fix`.
- Efectos secundarios (correo, variantes) **nunca lanzan**: registran con `strapi.log` y siguen.
- Código y comentarios en español; los comentarios explican el *porqué* y las decisiones (mantener ese estilo). Secciones con `// ── Título ───`.
- `api.ts`: `defaultLimit 25`, `maxLimit 5000`.

## Convenciones de commits
- Conventional commits en español: `tipo(scope): descripción`, tipos `feat`, `fix`, `refactor`, `chore`, `perf`; scope = content type o área (`stock`, `case`, `stripe`, `subscription`, `media`, `site-config`…). Ej.: `feat(stock): conteo físico por lote (/pos-stock/count)`.
- Descripción en minúscula, verbo en presente (agrega, quita, migra…). Trabajo normalmente directo en `main`; ramas `chore/...` + PR para cambios sensibles.
- Los cambios de schema van junto con `types/generated/*.d.ts` (los regenera `strapi develop`).

## Catálogo de cirugías de las unidades (dic-2026)
- `catalogo-cirugia` (draft & publish): selector por nombre de los subsitios `lymbika.com/star-medica-juarez` y `/ume-juarez`. Nombre para paciente, nombre médico, `clave` (uid, llave de importación), sinónimos (texto separado por comas), `especialidad` (→ `service`), `grupo` + `tecnica` (técnicas de un mismo procedimiento), `medical_service` (enlace al catálogo web; no lo reemplaza), `sedes` (→ `hospital`, filtra qué se ve en cada subsitio), `sedesPorConfirmar` y `notaValidacion` (privados), `destacado`, `orden`, `fuente`.
- Relaciones unidireccionales: no se tocó el schema de `hospital`, `service` ni `medical-service`. No guarda precios.
- Una sede solo está confirmada si el catálogo web (medical-service.hospitals) la tiene; selector del prototipo y Excel solo proponen (`sedesPorConfirmar` + nota). `fuente`, `sedesPorConfirmar` y `notaValidacion` son privados, y el controller fuerza `status=published` salvo con API token (Strapi 5 dejaría a cualquiera con `find` pedir `?status=draft`).
- Importación idempotente por REST: `scripts/importar-catalogo-cirugias.js` (guía y comparación de fuentes en `scripts/catalogo-cirugias/`). Permiso `find`/`findOne` público por entorno (admin).

## Agentes de IA trabajando en este repo
En este repo trabajan Adrián (con Claude Code) y el agente del asistente, que encarga el Dr. Parra. Las reglas y la bitácora del asistente están en `agente/` (`CLAUDE.md`, `docs/PROGRESS.md`). Estas reglas valen para cualquier agente y sirven para no pisarse; no son un trámite de aprobación.
- **Zona del asistente** (se trabaja libremente): `agente/` y `src/api/{actividad,tarea,entrega,estudio,procedimiento,sugerencia,operacion,resumen}`.
- **Fuera de esa zona**, solo el cambio mínimo que necesite el asistente. En el commit o PR se listan los archivos compartidos que se tocaron y el motivo, para poder revisarlos rápido. Hay que ir con más cuidado en: `case` (controllers, rutas públicas del paciente, lifecycles), `users-permissions`, `src/index.ts`, `config/`, y en los schemas existentes, donde solo se permiten cambios aditivos.
- **No tocar sin petición expresa:** dinero y stock (`order`, `stripe`, `subscription`, `membership`, `pos-stock`, `caja-pos`, `venta-pos`, `compra-pos`, `devolucion-pos`, `factura`). Los usan la tienda y el POS en producción.
- **Trabajo en curso de Adrián:** diseño nuevo de clínicas. Los campos nuevos de `clinic`, `service-rate` y `medical-service` los define él (ver arriba y el CLAUDE.md del front).
- **Antes de crear un content type nuevo, revisar si cabe como campos en uno existente** (sobre todo `medical-service`, `service-rate`, `hospital`, `clinic`, `doctor`, `service`). Se prefiere agregar campos: así lo hizo el diseño nuevo de clínicas, sin colección nueva, con campos en `service-rate`. Un mismo dato vive en un solo lugar; no se copia a otra colección (nombre, especialidad, hospitales donde se hace algo…), porque nada mantiene iguales las dos copias. Si de verdad hace falta una colección nueva, en el PR se explica por qué no cabía en las existentes y qué campos repite, si repite alguno. Caso conocido: `catalogo-cirugia` repite `nombreMedico`, `especialidad` y sobre todo `sedes` de `medical-service` (`name`, `specialty`, `hospitals`: dic-2026, 34 sedes de Star y 36 de UME, copiadas tal cual); si un hospital se liga en un lado, el otro no se entera. Queda como deuda: no crear más colecciones así, y si el catálogo crece, considerar pasar sus campos propios (nombre para paciente, sinónimos, grupo/técnica, sedes por confirmar) a `medical-service`.
- **"Procedimiento" significa dos cosas.** La colección `procedimiento` es la guía operativa interna del asistente. En el frontend, "página de procedimiento" es la página pública de un `medical-service` con sus tarifas (paquetes). No mezclarlas.
- **Revisión de Adrián:** no hace falta para avanzar ni para hacer merge (esto aclara lo que dice `agente/CLAUDE.md`). Pero nunca se anota que Adrián revisó o aprobó algo si él no lo escribió (en GitHub o en `agente/docs/PROGRESS.md`). Si no lo revisó, se pone "sin revisión de Adrián".
- **Condiciones de privacidad o seguridad pendientes** (p. ej. `leer_expediente` "solo con datos sintéticos hasta aprobar privacidad") no se dejan solo como comentario. Se hacen cumplir en código o con una variable de entorno apagada por defecto.
- **Este archivo:** cada quien agrega lo suyo; no se reescriben ni borran secciones de otros.

## Gotchas
- `strapi develop` sincroniza el esquema: renombrar/borrar un campo borra la columna y sus datos. **Nunca** correr local contra la BD de producción (usar branch Neon `dev-local`).
- Cambios de estructura se hacen en el admin local (Content-Type Builder escribe `schema.json`), se commitean y Render los aplica en prod. Avisar antes de renombrar/borrar campos que el frontend o el POS consuman.
- Permisos de rutas nuevas (users-permissions) no viven en el código: hay que habilitarlos en el admin de cada entorno (p. ej. `find`/`findOne` públicos de `principio-activo` e `indicacion`).
- `order` nace publicada (no borrador). `stripe-event`, `case`, `factura`, `pharmacy*`, `inventory-lot`, `stock-*`, `service-rate`, `site-config`, `principio-activo`, `indicacion` no tienen draft & publish.
- Para OXXO/SPEI habría que añadir `checkout.session.async_payment_*` al webhook (ver comentario en `src/api/stripe/controllers/stripe.ts`).
- Local: sin llaves AWS no se sube/borra media; sin `SMTP_HOST` no salen correos; Stripe con `sk_test_`.
