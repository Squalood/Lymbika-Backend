#!/usr/bin/env bash
# Corre todas las pruebas del asistente contra un Strapi local nuevo con SQLite:
#   1. siembra una BD nueva con datos sintéticos (.tmp/agente-local.db)
#   2. levanta Strapi en segundo plano (puerto 1337, o PUERTO=1338 si 1337 está ocupado)
#   3. pasada A: prueba 7 (conteos exactos sobre la BD recién sembrada)
#   4. apaga Strapi y siembra la fase 2 (equipo sintético, cirugías, estudios)
#   5. pasada B: el resto (escriben en la BD) + pruebas unitarias
#   6. apaga Strapi
# El servicio del agente NO se levanta: las herramientas se llaman directo, sin
# modelo. Requiere haber compilado Strapi una vez (lo hace la semilla).
set -uo pipefail
AQUI="$(cd "$(dirname "$0")/.." && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
LOG="$RAIZ/.tmp/agente-strapi-pruebas.log"
mkdir -p "$RAIZ/.tmp"
# Otro puerto si 1337 lo usa otra copia del repo (worktree): Strapi y vitest lo siguen.
PUERTO="${PUERTO:-1337}"
export PORT="$PUERTO" STRAPI_URL="http://127.0.0.1:$PUERTO"
# Rutas del grupo de WhatsApp (prueba 24): clave sintética, solo local.
export GRUPO_WHATSAPP_CLAVE="${GRUPO_WHATSAPP_CLAVE:-clave-sintetica-del-grupo-solo-pruebas-0123456789}"
# Agente proactivo del médico (prueba 52): encendido solo para los doctores sintéticos A y B.
export AGENTE_PROACTIVO_MEDICOS="${AGENTE_PROACTIVO_MEDICOS:-dr-sintetico-a,dr-sintetico-b}"
export AGENTE_PROACTIVO_PRUEBAS=true

if curl -s -o /dev/null "$STRAPI_URL/_health"; then
  echo "[probar] ya hay algo escuchando en :$PUERTO; apágalo o usa PUERTO=<otro> (las pruebas necesitan una BD recién sembrada)." >&2
  exit 2
fi

bash "$AQUI/scripts/strapi-local.sh" sembrar || exit 1

PID=""
# npx deja a Strapi como proceso hijo: matar solo $PID no lo apaga.
apagar() {
  [ -n "$PID" ] && { pkill -P $PID 2>/dev/null; kill $PID 2>/dev/null; wait $PID 2>/dev/null; }
  # Solo el Strapi de esta copia del repo: no apagar el de otra sesión u otro worktree.
  pkill -f "$RAIZ/node_modules/.bin/strapi star[t]" 2>/dev/null
  PID=""
}
arrancar() {
  bash "$AQUI/scripts/strapi-local.sh" start >>"$LOG" 2>&1 &
  PID=$!
  for _ in $(seq 1 60); do
    curl -s -o /dev/null "$STRAPI_URL/_health" && return 0
    sleep 1
  done
  echo "[probar] Strapi no arrancó; ver $LOG" >&2
  exit 1
}
trap apagar EXIT
: >"$LOG"

arrancar
cd "$AQUI"
npx vitest run tests/integracion/07-resumenes-y-origen.test.ts; A=$?
apagar
for _ in $(seq 1 20); do curl -s -o /dev/null "$STRAPI_URL/_health" || break; sleep 1; done
bash "$AQUI/scripts/strapi-local.sh" sembrar-fase2 || exit 1
arrancar
npx vitest run --exclude "tests/integracion/07-*" ; B=$?
echo "[probar] pasada A (prueba 7): $([ $A -eq 0 ] && echo OK || echo FALLÓ) · pasada B: $([ $B -eq 0 ] && echo OK || echo FALLÓ)"
exit $(( A || B ))
