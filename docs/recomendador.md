# Recomendador de productos (chat de lymbika.com)

Chat público que ayuda a un cliente a encontrar productos de **venta libre** para molestias leves y responde dudas de productos. Se basa en la ficha clínica (`docs/ficha-clinica-productos.md`).

No tiene relación con el asistente interno del equipo (`agente/`): es otro producto, sin login, sin acceso a casos de pacientes, y corre dentro de Strapi.

## 1. Cómo funciona

```
Cliente en lymbika.com (burbuja de chat del frontend)
   │  POST /api/recomendador/chat  { mensajes: [{ rol, texto }] }
   ▼
Strapi (Render) · src/api/recomendador
   ├─ controllers/recomendador.ts   valida, límite por visitante, nunca guarda el texto
   ├─ utils/chat.ts                 Claude Haiku 5.5 + 5 herramientas de solo lectura
   ├─ utils/catalogo.ts             consultas al catálogo publicado
   ├─ utils/reglas.ts               reglas de seguridad (qué se puede sugerir a quién)
   ├─ utils/condiciones.ts          enfermedades y medicamentos actuales → qué evitar
   └─ utils/sustancias.ts           sustancias de un producto y cuándo dos no van juntos
   ▼
{ respuesta: "texto", productos: [tarjetas con precio e imagen de Strapi] }
```

- **Corre en el backend y no en Next.js**: Amplify corta las peticiones largas (le pasó al asistente el 30-nov-2026), y un turno con herramientas tarda de 3 a 15 s. Además, la API key nunca llega al navegador y el límite en memoria funciona porque Render es un solo proceso.
- **Sin estado**: el frontend manda el historial (solo texto, últimos 12 mensajes) en cada mensaje. Las conversaciones **no se guardan**: los síntomas son datos de salud. El log solo registra métricas (tokens, herramientas, tiempo, número de tarjetas).

### Herramientas del modelo

| Herramienta | Qué hace |
|---|---|
| `buscar_candidatos` | Productos para 1–3 indicaciones, ya filtrados por las reglas y el perfil. Devuelve las señales de alarma y especialidades de cada indicación |
| `armar_kit` | De 2 a 5 necesidades: busca cada una por separado, elige la combinación que cubre más sin repetir sustancia, muestra las tarjetas (máx. 5) y dice qué quedó sin producto |
| `buscar_producto` | Por palabras, sin importar acentos, dosis ni presentación («loratadina 10 mg tabletas»); primero lo que hay en existencia. Incluye los de receta marcados `apto=false` con el motivo |
| `ficha_producto` | Sustancias (embarazo, lactancia, somnolencia, contraindicaciones, interacciones), modo de uso solo si se capturó del empaque |
| `mostrar_productos` | Elige las tarjetas (máx. 4). **Solo acepta productos que pasaron las reglas en esa misma petición** y rechaza el que repita sustancia, o un segundo antiinflamatorio |

El modelo nunca escribe precios ni enlaces: las tarjetas salen de Strapi. Si nombra productos aptos y olvida mostrarlos, el servidor le pide elegir las tarjetas en una ronda extra.

## 2. Reglas de seguridad (en código, `utils/reglas.ts`)

Un producto se puede sugerir solo si:

- Está publicado, activo, **con existencia** (`stock_central > 0`), con precio y con ficha.
- No requiere receta: `conReceta` no es `true`, y si es `medicamento` tiene fracción **V o VI** (sin fracción no entra).
- **Edad**: la persona tiene al menos `edadMinimaMeses`. Un medicamento sin edad mínima capturada no entra para menores de 12 años.
- **Embarazo / lactancia**: todas sus sustancias marcadas `compatible`. Sin sustancias capturadas solo pasan dispositivos e higiene.
- **Datos que faltan** (30-dic-2026): un medicamento o suplemento no es apto sin saber la edad ni, de 12 a 55 años y salvo hombres, si hay embarazo o lactancia. La herramienta responde `faltaPreguntar` y el modelo lo pregunta en un solo mensaje. Dispositivos e higiene no lo necesitan.
- **Alergias**: se comparan por sustancia y familia con `revisarAlergias` (la misma función de la receta médica). «No pude comprobarlo» también descarta.
- **Enfermedades y medicamentos que ya toma**: tabla en `utils/condiciones.ts`. Lo que no esté en la tabla no se adivina: no se sugiere ningún medicamento y se manda a consultar. Tabla con el visto bueno del Dr. Parra (30-dic-2026); cualquier cambio lo necesita de nuevo.
- **Evitar somnolencia** (si la persona maneja o lo pide): ninguna sustancia con `causaSomnolencia`.

**Fichas pendientes (decisión de Adrián, 2-dic-2026):** mientras no haya fichas revisadas, también se sugieren las `pendiente` generadas por IA; cada tarjeta trae `fichaRevisada` y el frontend muestra "ficha en revisión". Con `RECOMENDADOR_SOLO_REVISADAS=true` vuelve la regla estricta de §6.3 de la guía (ficha y todas sus sustancias revisadas). Conviene activarla en cuanto haya suficientes fichas revisadas.

El prompt además le pide al modelo:

- No diagnosticar ni dar dosis propias.
- Ante señales de alarma (dolor de pecho, dificultad para respirar, fiebre en bebé menor de 3 meses…, o las `senalesAlarma` de la indicación) no sugerir nada y mandar a urgencias o al médico.
- Preguntar por alergias, enfermedades y medicamentos, y pasar a la herramienta lo que la persona haya dicho. El servidor solo puede revisar lo que el modelo le pasa.

Eso depende del modelo; lo que filtran las reglas, no.

## 3. Variables (Render) y permisos

| Variable | Valor | Para qué |
|---|---|---|
| `RECOMENDADOR_ACTIVO` | `true` | Sin ella responde 503 `APAGADO` |
| `RECOMENDADOR_ANTHROPIC_API_KEY` | `sk-ant-…` | Key propia del bot (ver costo) |
| `RECOMENDADOR_MODELO` | `claude-haiku-5-5` (default) | Si Haiku falla en algo importante, probar `claude-sonnet-5-5` |
| `RECOMENDADOR_ESFUERZO` | `low` (default) | `medium` piensa más y tarda más |
| `RECOMENDADOR_SOLO_REVISADAS` | `false` (default) | `true` = solo fichas revisadas |
| `RECOMENDADOR_LIMITE_HORA` / `_DIA` / `_GLOBAL_DIA` | 20 / 60 / 3000 | Mensajes por visitante y tope diario entre todos |

**Permiso:** *Settings → Users & Permissions → Roles → Public → Recomendador → `chat`*. En cada entorno.

**Errores** (`{ error: { code } }`): `APAGADO` (503), `LIMITE` (429), `NO_DISPONIBLE` (503, falló Claude o falta la key), `INVALIDO` (400).

## 4. Costo

Con Haiku 5.5 un mensaje cuesta del orden de **US$0.0003–0.003** (medido con `scripts/probar-recomendador.js`, que imprime el costo). El tope diario global (3,000 mensajes) limita el gasto a unos pocos dólares por día.

**La defensa de costo real es la API key:** crear en console.anthropic.com un workspace para el bot, con **límite de gasto mensual**, y una key de ese workspace en `RECOMENDADOR_ANTHROPIC_API_KEY`. El límite en memoria (por visitante y global) se reinicia con cada deploy y no sirve si algún día hay varias instancias.

## 5. Pruebas

```bash
npx tsc -p . && node scripts/probar-recomendador-reglas.js   # reglas, kits y búsqueda, sin modelo ni BD
node scripts/probar-recomendador.js          # 26 casos con el modelo, 6 a la vez (~1 min)
node scripts/probar-recomendador.js --solo 4,8 --ver           # algunos, con la respuesta completa
```

Corre contra la BD del `.env` local (Neon `dev-local`; se niega a correr contra producción). Para que haya fichas, primero "Reset from parent" del branch `dev-local` en Neon. Revisa que cada tarjeta sea apta para el perfil **real** del caso, que urgencias y recetas no muestren productos y que el texto mencione lo que debe.

## 6. Pendiente

- Frontend hecho (`components/features/recomendador/`, se muestra con `NEXT_PUBLIC_RECOMENDADOR=true` en Amplify). Tarjeta compacta propia (ProductCard no cabe en el panel) con el mismo carrito.
- Capturar la fracción sanitaria: en `dev-local` (30-dic-2026), 118 de 193 medicamentos con existencia y sin marca de receta no la tienen, así que el asistente no puede sugerirlos.
- Revisar fichas para poder activar `RECOMENDADOR_SOLO_REVISADAS`.
