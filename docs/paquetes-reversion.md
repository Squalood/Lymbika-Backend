# Paquetes de cirugía — cómo retirarlos sin perder datos (27-dic-2026)

Pedido del Dr. Parra (Fase 1, punto 7): desactivación controlada que conserve esquemas y datos.
**Nunca** se retira un paquete publicado poniendo su precio en cero.

## 1. Interruptor (sin deploy de código, reversible)
- Variable `PAQUETES_CIRUGIA` del servicio de Strapi. Vacía o cualquier otro valor = encendido.
  `0`, `no`, `apagado`, `off` o `false` = apagado (`src/api/paquete-cirugia/utils/activo.ts`).
- Apagado:
  - toda ruta `/api/paquetes-cirugia/*` responde 404 «Los paquetes de cirugía están desactivados.»;
  - el intake público ignora `paquete`: el caso nace sin él;
  - no se borra nada; los casos, los precios publicados (`service-rate`) y las landings siguen igual.
- Encenderlo otra vez devuelve todo tal como estaba (fichas, costos, cotizaciones, ajustes, permisos).
- En Render: Environment → `PAQUETES_CIRUGIA=0` → reinicio del servicio. Lo hace quien administra Render.

## 2. Revertir el código y conservar los esquemas
Si hiciera falta quitar el código:
- revertir controllers, rutas y utils de `paquete-cirugia`, y los cambios de `case/controllers/case.ts` y
  `users-permissions/strapi-server.ts`;
- **conservar** estos esquemas, porque Strapi borra la columna de un campo que ya no está en el esquema:
  - `src/api/paquete-cirugia/content-types/paquete-cirugia/schema.json`;
  - `case`: `paqueteCirugia`, `fechaNacimiento`, `listoParaOperarEn/Por`, `cotizaciones`, `ajustesPaquete`;
  - `estudio`: `requisito`, `noAplicaMotivo`, `noAplicaPor`, estados `falta`/`no_aplica`;
  - `hospital.formatos`, `ajuste-operacion.perfilesMedicos`;
  - `user.verCostosPaquetes`.
  Una API de Strapi con solo su content type (sin rutas ni controller) conserva su tabla y no expone
  ninguna ruta.

## 3. Prueba en entorno aislado (27-dic-2026)
Se hizo sobre copias de la base SQLite sintética de la prueba 51; no se tocó producción.
Se contaron las filas antes y después de cada paso: fichas 3, casos con paquete 2, casos con
cotizaciones 1, casos con ajustes 1, usuarios con permiso de costos 1, requisitos 5.

| Paso | Rutas | Datos |
|---|---|---|
| Interruptor apagado (`PAQUETES_CIRUGIA=0`) | `/paquetes-cirugia/*` → 404; `/cases` → 200 | sin cambios |
| Interruptor encendido otra vez | `/paquetes-cirugia/*` → 200 | sin cambios |
| Código de `origin/main` con los esquemas de la rama | `/paquetes-cirugia/*` → 404; `/cases` → 200 | sin cambios |
| Regreso al código de la rama sobre esa misma base | el caso abre con su cotización v2 | sin cambios |

Script de la prueba: `reversion.sh`, en el scratchpad de la sesión (no está en el repo; usa copias en
`.tmp/`).

## 4. Orden de publicación, validación y reversión (para Adrián)

Nada de esto se ha hecho: es el orden propuesto para cuando dirección escriba «fusionar» con el número del PR.

**Antes de fusionar**
1. En Render (servicio del backend), agregar `PAQUETES_CIRUGIA=0`. Así, el primer arranque con el código nuevo nace apagado.
2. Confirmar que #122 y #183 siguen al día con `main` y con CI verde.

**Publicación**
3. Fusionar **#122 primero** (backend). Render despliega solo y Strapi agrega las columnas nuevas, vacías:
   - `user.verCostosPaquetes`
   - `case.cotizaciones`
   - `case.ajustesPaquete`

   Todas son solo de agregado: no se renombra ni se borra nada.
4. Validar el backend apagado:
   - `/_health` responde 204.
   - `GET /api/cases` del equipo responde 200.
   - `GET /api/paquetes-cirugia/mi-perfil` responde 404.
   - El POS y la tienda funcionan igual (una venta de prueba no hace falta: no se tocó dinero ni stock).
5. Permisos de colaboradores, sin interrumpir a nadie:
   - Dirección ya tiene todos los permisos por su nivel.
   - Para quien capture costos, se marca `verCostosPaquetes` en su usuario, en Content Manager → User. Funciona aunque el interruptor esté apagado y no cambia su rol ni lo demás que ya usa.
   - Más adelante, con el interruptor encendido, lo hace dirección desde «Quién captura y consulta costos».
   - A un doctor no se le puede dar.
6. Fusionar **#183** (frontend, Amplify). Con el backend apagado, las pantallas de paquetes muestran «Los paquetes de cirugía están pausados» con «Volver»; Inicio, consultas y casos siguen igual.
7. Encender: `PAQUETES_CIRUGIA` vacío o `1` en Render y reiniciar.
8. Prueba con una cuenta de prueba (`isTest`), sin datos reales:
   - El cirujano abre Paquetes y ve su paquete.
   - Dirección abre una revisión y ve costos y rentabilidad.
   - El coordinador ve costos, pero no márgenes.
   - Un caso de prueba con paquete muestra requisitos y su cotización.

**Reversión** (de menor a mayor)
- A. `PAQUETES_CIRUGIA=0` y reiniciar (sección 1). Rutas en 404 y casos intactos. El frontend se queda con el aviso de pausa.
  - Los precios que dirección ya publicó siguen como `service-rate` normales; nunca se ponen en 0.
  - Las tareas ya creadas (decisión de precio, «Paquete de …», «Que Lymbika lo consiga») quedan abiertas: su enlace muestra el aviso. Se cierran a mano si hace falta.
- B. Revertir #183 en Amplify si el aviso estorba.
- C. Revertir el código de #122 conservando los esquemas (sección 2). Nunca borrar campos del esquema: borraría columnas y datos.
