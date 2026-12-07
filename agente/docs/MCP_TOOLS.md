# Catálogo inicial de herramientas MCP

Nombres y campos propuestos; adaptar a esquemas existentes tras diagnóstico. El contexto de autorización lo inyecta el servidor, no es parámetro controlado por el modelo. Usar validación estricta y campos/entidades permitidos. No aceptar actualizaciones genéricas sin lista blanca.

| Herramienta | Entrada de negocio mínima | Resultado / control |
|---|---|---|
| buscar_registros | tipo permitido, filtros acotados, cursor | IDs y resúmenes autorizados; límite de filas |
| leer_registro | tipo, ID | registro mínimo, versión, fuente, vigencia; no acceso indebido |
| listar_tareas | estado, responsable opcional, plazo, cursor | tareas visibles por rol, paginadas |
| crear_tarea | título, responsable, plazo, prioridad, vínculo opcional | ID y estado persistido; validar ámbito y duplicación |
| cerrar_tarea | ID, resultado, evidencia, versión | cierre autorizado; no marcar tarea por mero envío |
| registrar_actividad | tipo, entidad, fecha, nota, fuente | actividad persistida; identidad confirmada; evitar duplicados |
| crear_oportunidad | tipo B2B/red médica, empresa o médico, etapa inicial, responsable, próxima acción, plazo | propuesta y luego alta aprobada con ID; deduplicar |
| crear_caso | identidad verificada, origen, responsable, acción y plazo | propuesta y alta aprobada; validar consentimiento cuando aplique |
| proponer_actualizacion | entidad, ID, versión, campos permitidos, razón | aprobación pendiente; no modificar aún |
| consultar_resumen | métrica autorizada, período, filtros | cifras calculadas, denominador/fecha y fuentes |
| buscar_documento | consulta, tipo, límite | fragmentos autorizados, versión, enlace, vigencia |
| consultar_catalogo | tipo producto/estudio, sede, identificador | precio/existencia de fuente vigente o no disponible |

## Contrato común
Respuesta de ejemplo (estructura, no API instalada):
```json
{"status":"executed","operationId":"op_test_001","data":{"recordId":"task_test_001","version":1},"source":"test-db","asOf":"2026-11-25T10:00:00Z","error":null}
```
Estados: proposed, pending_approval, executed, failed, unknown; para efectos externos diferenciar delivered y verified. Errores tipados: VALIDATION, FORBIDDEN, NOT_FOUND, AMBIGUOUS, CONFLICT, APPROVAL_REQUIRED, STALE_DATA, UNAVAILABLE, RATE_LIMIT, UNKNOWN_EFFECT. No revelar existencia de registros no autorizados.

Escrituras: clave idempotente generada/validada por el backend para la operación lógica y vinculada al usuario y payload; conservarla en reintentos. Versionado si modifica un registro. Aprobación persistida con actor, parámetros exactos, versión, caducidad; revalidación en la ejecución. No confiar solamente en hooks del SDK. Los servicios comparten controles con interfaz manual y workers. Lecturas limitadas y paginadas. Las tareas programadas no dependen de una sesión de chat.

Gráficas (dic-2026): `resumen_operacion`, `contar_cirugias`, `reporte_origen` y `mis_pendientes` devuelven además `graficas_disponibles: [{id, titulo}]`, fuera de `datos_no_confiables`. El servidor arma la gráfica con los mismos datos (`servicios/graficas.ts`, solo conteos); el modelo solo la coloca con `[[grafica:G1]]` y `/chat` entrega `graficas[]`. Un marcador con id que no se armó en la petición se quita.

## Primer corte
Implementar leer_registro (caso), listar_tareas, crear_tarea, registrar_actividad y crear_oportunidad con propuesta/confirmación, solo en pruebas. Incorporar buscar_registros si se necesita desambiguación. El resto se agrega por fase. Si ya hay servicios equivalentes, envolverlos en MCP en lugar de replicarlos.

## Herramientas con control propio

### `conocimiento_organizacional` (revisión de Adrián, C6)
- **Qué entrega:** el documento organizacional V3 (personal, horarios, delegaciones) como texto, la fuente y el nombre de la sesión autenticada. Sin argumentos.
- **De dónde:** solo del archivo secreto de Render `/etc/secrets/lymbika-conocimiento-organizacional-v3.txt` (ruta fija en `servicios/conocimiento.ts`; ninguna variable de entorno la cambia). Debe traer la marca `LOS-KB-003` y medir menos de 50 000 caracteres. El documento nunca va al repositorio.
- **Quién:** lo decide Strapi con el JWT de quien pregunta (`POST /operacion/conocimiento/lectura`): integrantes con nivel asignado en Configuración (operativo, control, técnico, dirección médica, dirección), no bloqueados y que no sean especialistas (usuario ligado a un doctor). Tener permiso de casos no basta (los cajeros del POS lo tienen). Sin acceso → `FORBIDDEN` y sin texto.
- **Registro:** cada consulta, permitida o negada, queda como `actividad` tipo `sistema`, sin caso, con autor y fecha (`opKey` `conocimiento:…`). Si no se puede registrar, no se entrega el documento. Dirección lo consulta en `GET /operacion/conocimiento/lecturas` (quién, cuándo, resultado).
- **Pruebas:** `tests/unit/conocimiento.test.ts` y `tests/integracion/21-conocimiento-organizacional.test.ts`.

