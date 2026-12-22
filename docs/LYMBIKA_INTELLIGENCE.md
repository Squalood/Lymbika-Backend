# Lymbika Intelligence: progreso

Documento vivo para continuar entre sesiones. Solo registra lo que existe en el
código y se probó; lo diseñado y no hecho va en «Pendientes reales».

Última actualización: 21-dic-2026.

## 1. Arquitectura encontrada

| Pieza | Dónde | Estado |
|---|---|---|
| Backend | Strapi 5.36 + TS, Postgres (Neon), Render | Funciona |
| Asistente | `agente/servicio/` (Agent SDK + MCP privado; ~60 herramientas tipadas con zod; reglas 1–60 en `src/agente.ts`) | Funciona |
| Lógica determinística | `src/api/operacion/utils/*` (panorama, puntos, farmacias, cortes, vigía, tablero, qué pedir, atrasadas, planeador, domingo…) | Funciona |
| Rutinas | `reloj.ts`: tick de 15 min (`OPERACION_CRON=true`), detección cada 2 h, crons propios; entregas idempotentes por `opKey` | Funciona (depende de variables en Render) |
| Propuestas/aprobaciones | Propuestas firmadas del asistente (Aprobar en la interfaz), `aprendizaje` con aprobación de dirección | Funciona |
| Tareas | `tarea` con `opKey` único, compromisos, decisiones, escalamiento de vencidos | Funciona |
| Memoria institucional | `contexto-empresa` (versionado, confidencialidad, vigente/reemplazada), `aprendizaje` (aprobado), `procedimiento`, `ajuste-operacion` (puntos, proyectos) | Parcial: sin detección de contradicciones |
| Casos | `case` (coordinación quirúrgica), `actividad` (bitácora inmutable), `consulta` (Consultorio), `estudio` | Funciona |
| POS | `venta-pos`, `caja-pos`, `devolucion-pos`, `compra-pos` (**draft & publish**), stock en `pos-stock` | Funciona; ver P0 |
| Frontend | Next.js (`Lymbika-Frontend`), `/dashboard/asistente`, Mi trabajo, Configuración | Funciona |

## 2. Problemas identificados

### P0: cifras de ventas al doble (corregido, PR fix/verdad-operativa)
- **Síntoma:** «¿Cómo nos fue hoy?» dio $16,849 y 82 operaciones; el asistente después «corrigió» a la mitad a ojo.
- **Causa real:** `venta-pos`, `caja-pos`, `devolucion-pos` y `compra-pos` tienen draft & publish. En Strapi 5, cada documento publicado vive en dos filas (borrador y publicada, mismo `documentId`), y `strapi.db.query` devuelve las dos. Panorama, revisión de farmacias, puntos y cortes leían así: ventas, montos y cajas salían al doble.
- **Comprobado contra Strapi local:** 3 ventas creadas como las crea el POS = 6 filas (prueba 44).
- **No se resolvió dividiendo entre dos:** un documento solo en borrador es una fila, y uno con borrador editado tiene dos filas distintas.
- Otros problemas encontrados al revisar:
  - la revisión de farmacias contaba ventas canceladas;
  - las devoluciones no se restaban en ningún lado;
  - la ausencia de datos se veía como $0.

### Otros (corregidos hoy, PR #95–#98)
- El correo de las 8:00 y el del domingo no salían a dirección sin jornada: `cargarEquipo` la excluía.
- Las consultas de la página o del asistente no contaban, y salían «sin doctor».
- El asistente mandaba a «Adrián» lo que él podía resolver.

## 3. Cambios de la fase 1 (verdad operativa)

- `src/api/operacion/utils/metricas-pos.ts` (nuevo) es la **única** lectura de operación del POS:
  - `unaPorDocumento` deja una fila por documento: la publicada si existe; si no, el borrador.
  - Lectores: `leerVentasPOS`, `leerCajasPOS`, `leerDevolucionesPOS`.
  - `metricaVentas` calcula la venta registrada, las devoluciones y la venta neta, y cuenta operaciones y canceladas. Agrega el estado, el motivo, las inconsistencias, el desglose por farmacia, la fuente, el método, los registros (incluidos los duplicados descartados) y la fecha de actualización.
  - Estados:
    - `VERIFICADO`: cajas cerradas sin diferencias.
    - `PROVISIONAL`: hay una caja abierta hoy.
    - `INCOMPLETO`: falta un corte o una farmacia activa no tiene datos.
    - `INCONSISTENTE`: un corte tiene diferencia ≥ $50 o hay ventas sin caja ese día. Se marca «por revisar, no es faltante confirmado».
    - `SIN_INFORMACION`: no hay registros del POS. No significa $0.
- Lecturas que ahora pasan por esa capa:
  - `panorama.ts` (agrega `verdad: { hoy, ayer, semana }`);
  - `farmacias.ts` (además quita canceladas);
  - `puntos.ts`;
  - `cortes.ts`.
- `GET /operacion/panorama`: supervisión recibe `verdad` sin montos (estado y operaciones).
- Regla 60 del asistente:
  - las cifras salen solo de la herramienta, sin recalcularlas;
  - el estado se dice en palabras;
  - ante «¿seguro?» vuelve a consultar y no cambia la cifra por presión;
  - una diferencia es «por revisar»;
  - una cirugía programada no es realizada y una cotización no es ingreso.
- Pruebas:
  - unitaria `metricas-pos.test.ts`, con la regresión de 82 filas → 41 ventas;
  - integración `44-verdad-operativa.test.ts` (Strapi real: 6 filas → 2 ventas, $350, PROVISIONAL; supervisión sin montos; cortes con una sola caja; un operativo recibe 403);
  - la semilla sintética crea un POS de prueba.

## 3b. Fase 2 (en curso): contradicciones
- `src/api/operacion/utils/contradicciones.ts` (sin IA) busca farmacias con ventas reales en el POS en los últimos 30 días y las cruza con:
  - tareas abiertas;
  - líneas del contexto de empresa que hablan de abrirlas («apertura», «abrir», «inaugurar», «arranque»…) y las nombran.
- Cada contradicción trae la evidencia (ventas, primera y última venta) y una recomendación.
- **Nunca cierra nada.** Un requisito regulatorio o legal se marca para que su responsable lo confirme, no como cumplido.
- Dónde se usa:
  - el panorama trae `contradicciones`, y la regla 61 del asistente dice que nunca pregunte por una decisión que los hechos ya resolvieron;
  - el planeador recibe «Hechos observados», que mandan sobre el contexto si lo contradicen;
  - el correo del domingo recibe `contradicciones` y las lista como desactualizadas.
- Pruebas:
  - unitaria `contradicciones.test.ts`;
  - la prueba 44 verifica que el panorama traiga la lista.
- Pendiente de la fase 2:
  - vigencia y estado por elemento de memoria (hecho, propuesta, decisión, histórico);
  - otras contradicciones, por ejemplo una cirugía «programada» con fecha pasada (ya la detecta `que-pedir`) o un proyecto con todos sus requisitos cerrados.

## 4. Modelo de permisos (vigente)
- Toda identidad sale del JWT, en el backend. El modelo nunca decide alcance.
- Dinero (panorama, puntos, cortes):
  - dirección y dirección médica ven todo;
  - el encargado de un punto ve solo las farmacias de su punto;
  - supervisión ve sin montos;
  - los demás reciben 403.
- Los doctores no son empleados: quedan fuera de las métricas del equipo.
- Nada sale a pacientes sin una persona.
- Nada clínico va al grupo.

## 5. Fuentes de información
- **Ventas, cajas y devoluciones:** POS, solo lectura y una fila por documento.
- **Consultas:** hojas del Consultorio más citas con `citaConsulta` (`consultas-agendadas.ts`).
- **Casos, tareas y estudios:** `snapshot.ts`.
- **Contexto de empresa:** `contexto-empresa` vigente, filtrado por confidencialidad.

## 6. Pruebas ejecutadas (21-dic-2026)
- `PUERTO=1341 bash agente/servicio/scripts/probar.sh` dio 94 archivos y 652 pruebas OK (1 omitida, ya existente), con las pasadas A y B OK.
- `tsc --noEmit` sin errores en `src/api/operacion`.

## 7. Pendientes reales (no hechos)

Por fase del plan:

**Fase 1, falta:**
- Zona horaria por establecimiento: hoy todo usa la hora de Ciudad Juárez. Delicias es UTC−6 todo el año, así que en invierno una venta entre 00:00 y 01:00 de Delicias cae en el día anterior. Hace falta un campo de zona en `pharmacy` (es de Adrián) o un mapa en configuración.
- Conciliar venta contra lo esperado en el corte: el POS calcula `expected*` en el cliente y la venta no tiene relación con su caja. Hoy solo se usa la diferencia que registró el POS.
- Separar el ingreso propio de lo cobrado por cuenta de terceros, y calcular la utilidad y el flujo de efectivo: faltan costos y acuerdos estructurados.

**Fase 2:** la detección de una farmacia que ya opera está hecha (ver 3b). Falta la vigencia por elemento de memoria.

**Fase 3, motor de siguiente acción por caso:**
- Hay piezas sueltas: qué pedir, vigía, detección, atrasadas.
- Faltan:
  - un registro de acciones unificado con nivel de autonomía;
  - transferencias de responsabilidad con contexto.

**Fase 4, rediseño de `/dashboard/asistente`:**
- Pantalla de inicio con «Requiere tu atención» y «En curso».
- Panel contextual.
- Un layout interno sin la navegación de tienda.

**Fase 5, eventos:**
- Hoy todo es por reloj y no por evento (apertura o cierre de caja, consulta nueva).

**Fase 6, negocio:**
- Embudo quirúrgico con meta configurable (20/mes).
- Rentabilidad de red con atribución.
- Cotizaciones trazables.
- Métricas de uso y costo del modelo por herramienta: hoy solo las tienen el planeador y la entrega `plan`.

## 8. Qué falta para producción (fase 1)
- Fusionar el PR y esperar el despliegue de Render.
- Preguntar «¿cómo nos fue hoy?» y comparar contra el corte del POS de una farmacia.
