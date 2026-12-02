# Catálogo de cirugías (selector por nombre de Star Médica y UME)

La colección **Catálogo de cirugías** (`catalogo-cirugia`) alimenta el buscador "¿Qué cirugía te
indicaron?" de los subsitios `lymbika.com/star-medica-juarez` y `lymbika.com/ume-juarez`.

No reemplaza nada: cada registro **enlaza** al `medical-service` que ya alimenta el catálogo de
cirugías de lymbika.com (sus landings, tarifas y hospitales siguen donde están). No guarda precios:
las tarifas validadas por hospital no se tocan.

## Campos

| Campo | Para qué |
|---|---|
| Nombre para paciente | Lo que se ve en grande: "Cirugía de vesícula" |
| Nombre médico | Debajo, más chico: "Colecistectomía laparoscópica" |
| Clave | Identificador único; se genera del nombre médico. Es lo que evita duplicados al reimportar |
| Sinónimos | Separados por coma. Se buscan con o sin acentos: "vesicula, piedras en la vesícula, hiel" |
| Especialidad | Filtro por especialidad del selector |
| Grupo + Técnica | Registros con el mismo **grupo** son técnicas de un mismo procedimiento. Si en una sede hay dos o más, el paciente elige la técnica o "No sé qué técnica me indicaron" |
| Medical service | El procedimiento del catálogo web al que corresponde (opcional) |
| **Sedes** | Hospitales donde Lymbika puede coordinarlo. **Solo aparece en el subsitio de las sedes marcadas aquí** |
| Sedes por confirmar | Lo que una fuente sugiere (p. ej. el Excel) pero falta validar. Privado: no sale en la web |
| Destacado | Aparece en "Puedes empezar aquí" al abrir Cotizar |
| Orden | Menor = más arriba |
| Fuente | De dónde salió: catálogo web, selector de la sede, Excel maestro v2 o equipo. Privado |
| Nota de validación | Interna (privada): duplicados detectados, dudas, etc. |

## Agregar una cirugía (sin tocar código)

1. Content Manager → **Catálogo de cirugías** → *Create new entry*.
2. Llena nombre para paciente, nombre médico, sinónimos y especialidad.
3. En **Sedes** agrega Star Médica, UME o ambas.
4. Marca **Destacado** si debe salir al abrir Cotizar.
5. **Publish**. El subsitio la muestra en máximo una hora (caché del sitio).

Para validar una sede pendiente: pásala de *Sedes por confirmar* a *Sedes* y publica. Para quitar
una cirugía de una sede, quítala de *Sedes* (o despublica el registro para quitarla de todas).

## Importación del catálogo maestro

`catalogo-maestro.json` cruza tres fuentes (detalle y tabla de decisiones en `comparacion.md`) y
valida **por combinación de procedimiento y hospital**:
- Strapi producción: `medical-service` tipo procedimiento y su relación `hospitals` → **sede confirmada**.
- Selector de cada sede del paquete `unidades-lymbika.zip` (`config.js`, `ume.js`) → **sede pendiente**.
- `Lymbika_Cirugías_Master_v2.xlsx` (columnas SÍ/NO por hospital) → **sede pendiente**.

Una sede pendiente no aparece en el subsitio; queda en *Sedes por confirmar* y en la nota de
validación ("Sede pendiente: UME (solo selector del prototipo)"). El procedimiento sigue en el
catálogo maestro, y si está confirmado en otro hospital se conserva esa sede.

Para regenerarlo: `python3 -I scripts/catalogo-cirugias/generar-maestro.py <ms.json> <dump.txt> catalogo-maestro.json comparacion.md`.

```bash
# 1) Simulación (no escribe)
STRAPI_URL=https://lymbika-backend.onrender.com STRAPI_TOKEN=<token> node scripts/importar-catalogo-cirugias.js
# 2) Escribir
STRAPI_URL=... STRAPI_TOKEN=... node scripts/importar-catalogo-cirugias.js --aplicar
```

- El token es un API token (Settings → API Tokens) de tipo full access, creado solo para esto y
  borrado después. No se comparte por chat ni se guarda en el repo.
- Registros con al menos una sede confirmada se publican (48); los demás entran **en borrador** (52).
- Es idempotente por `clave`: si ya existe (borrador o publicado) no se toca, así que repetirlo no
  duplica ni pisa lo que el equipo editó en el admin.
- No crea ni modifica `service-rate` ni precios.

## Permisos (una vez por entorno)

Settings → Users & Permissions → Roles → **Public** → Catalogo-cirugia: `find` y `findOne`.
(Hospital y Service ya tienen `find` público; el filtro por sede los necesita.) Sin esto el subsitio
sigue funcionando con su respaldo, pero no verá los cambios del admin.

## Qué ve el público

La API pública (`GET /api/catalogo-cirugias`) devuelve **solo registros publicados**, aunque se
pida `?status=draft` (el controller lo fuerza; solo un API token puede leer borradores). Los campos
`fuente`, `sedesPorConfirmar` y `notaValidacion` son privados y no salen en ninguna respuesta.
