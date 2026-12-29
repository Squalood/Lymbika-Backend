#!/bin/bash
# Prueba de la venta bajo costo: semilla sintética + Strapi local (SQLite) + pruebas HTTP.
# Uso: bash agente/servicio/scripts/bajo-costo/correr.sh   (desde la raíz del repo)
set -e
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
export DATABASE_FILENAME=.tmp/bajo-costo.db PORT=${PORT:-1361}
bash agente/servicio/scripts/strapi-local.sh tipos >/dev/null 2>&1 || true
bash agente/servicio/scripts/strapi-local.sh sembrar-bajo-costo
bash agente/servicio/scripts/strapi-local.sh develop > .tmp/bajo-costo-strapi.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null; sleep 1; pkill -P $PID 2>/dev/null || true' EXIT
for i in $(seq 1 120); do curl -s -o /dev/null "http://127.0.0.1:$PORT/_health" && break; sleep 2; done
node agente/servicio/scripts/bajo-costo/probar.mjs
