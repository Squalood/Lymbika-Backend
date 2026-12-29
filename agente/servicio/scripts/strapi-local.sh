#!/usr/bin/env bash
# Strapi local con SQLite y secretos sintéticos, para desarrollar y probar el
# asistente sin tocar Neon ni producción.
#
#   bash agente/servicio/scripts/strapi-local.sh develop   # admin + API con autoreload
#   bash agente/servicio/scripts/strapi-local.sh start     # API ya compilada (pruebas)
#   bash agente/servicio/scripts/strapi-local.sh sembrar   # BD nueva con datos sintéticos
#   bash agente/servicio/scripts/strapi-local.sh sembrar-fase2  # + equipo, cirugías, estudios (encargo LOS)
#
# Las variables se exportan aquí y dotenv no pisa variables ya definidas: aunque
# exista un .env con DATABASE_URL de Neon, este script usa SQLite. Por si acaso,
# se borran del entorno las variables de Postgres, SMTP, AWS y Stripe reales.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$RAIZ"

unset DATABASE_URL DATABASE_HOST DATABASE_NAME DATABASE_USERNAME DATABASE_PASSWORD
unset SMTP_HOST SMTP_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY STRIPE_KEY STRIPE_WEBHOOK_SECRET

export NODE_ENV="${NODE_ENV:-development}"
export DATABASE_CLIENT=sqlite
export DATABASE_FILENAME="${DATABASE_FILENAME:-.tmp/agente-local.db}"
export HOST=127.0.0.1
export PORT="${PORT:-1337}"
export APP_KEYS="local-agente-1,local-agente-2"
export API_TOKEN_SALT=local-agente-salt
export ADMIN_JWT_SECRET=local-agente-admin
export TRANSFER_TOKEN_SALT=local-agente-transfer
export JWT_SECRET=local-agente-jwt
export STRIPE_KEY=sk_test_local_agente_sin_uso
export CLIENT_URL=http://localhost:3000
export RESUMENES_CRON=false
export OPERACION_CRON=false

case "${1:-develop}" in
  develop) exec npx strapi develop ;;
  start)   exec npx strapi start ;;
  build)   exec npx strapi build ;;
  tipos)   exec npx strapi ts:generate-types ;;
  sembrar) exec node agente/servicio/scripts/sembrar.mjs ;;
  sembrar-fase2) exec node agente/servicio/scripts/sembrar-fase2.mjs ;;
  sembrar-bajo-costo) exec node agente/servicio/scripts/bajo-costo/sembrar.mjs ;;
  *) echo "uso: $0 develop|start|build|tipos|sembrar|sembrar-fase2|sembrar-bajo-costo" >&2; exit 2 ;;
esac
