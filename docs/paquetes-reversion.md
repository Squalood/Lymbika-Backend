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
