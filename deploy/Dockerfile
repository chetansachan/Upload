# Single-image deployment for Render: console (nginx) + API + BullMQ worker +
# redis live in one container, so the browser only ever talks to one origin and
# only one free instance is used.
#
#   frontend stage  vite build with the real API (no MSW)
#   backend stage   tsup build (api, worker, migrate-cli)
#   runtime         node + nginx + redis (+ poppler for pdf extraction)

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Same-origin API: nginx proxies /v1, /health, /docs and /metrics to the API.
ENV VITE_API_URL="" \
    VITE_USE_MOCKS=false
RUN npm run build

FROM node:22-bookworm-slim AS backend
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/tsconfig.json backend/tsconfig.build.json backend/tsup.config.ts ./
COPY backend/src ./src
COPY backend/migrations ./migrations
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends nginx redis-server poppler-utils ca-certificates \
  && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default

WORKDIR /app
ENV NODE_ENV=production

COPY --from=backend /app/node_modules ./node_modules
COPY --from=backend /app/dist ./dist
COPY --from=backend /app/migrations ./migrations
COPY backend/package.json ./

COPY --from=frontend /app/dist /usr/share/nginx/html

COPY deploy/nginx.conf /etc/nginx/conf.d/render.conf
COPY deploy/start.sh /app/start.sh
RUN chmod +x /app/start.sh && mkdir -p /app/.data/storage

EXPOSE 10000
CMD ["/app/start.sh"]
