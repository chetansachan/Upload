#!/bin/sh
# Starts redis, the API, the BullMQ worker and nginx in one container.
#
# Render assigns the public port through $PORT: nginx listens on it and proxies
# /v1, /health, /docs and /metrics to the API on 127.0.0.1:3000.
set -e

PUBLIC_PORT="${PORT:-10000}"
sed -i "s/__PORT__/${PUBLIC_PORT}/" /etc/nginx/conf.d/render.conf

echo "starting redis"
# noeviction is required by BullMQ; the cap keeps the instance inside the free
# memory budget.
redis-server \
  --bind 127.0.0.1 \
  --port 6379 \
  --save '' \
  --appendonly no \
  --maxmemory 64mb \
  --maxmemory-policy noeviction &
REDIS_PID=$!

echo "applying migrations"
node dist/migrate-cli.js

echo "starting api on 3000"
# Render's PORT belongs to nginx here, so the API keeps a private port.
PORT=3000 HOST=0.0.0.0 node dist/server.js &
API_PID=$!

echo "starting worker"
node dist/worker.js &
WORKER_PID=$!

nginx -g 'daemon off;' &
NGINX_PID=$!

stop() {
  kill -TERM "${NGINX_PID}" "${WORKER_PID}" "${API_PID}" "${REDIS_PID}" 2>/dev/null || true
}
trap stop TERM INT

wait "${NGINX_PID}"
