# syntax=docker/dockerfile:1
#
# Image of the CRM: the Fastify + SQLite server (server/) serving the built
# front (Vite `dist`). One process, one data volume (/data).
#
# Base image pinned by digest (index digest of node:22-bookworm-slim, read from
# the Docker Hub registry on 2026-11-29). Refresh deliberately, never by tag.
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

# ---- Front: build the static bundle -----------------------------------------
FROM ${NODE_IMAGE} AS web
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

# ---- Server: production dependencies only -----------------------------------
# better-sqlite3 is native: use a prebuilt binary, or compile when none fits.
FROM ${NODE_IMAGE} AS server-deps
WORKDIR /app/server
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

# ---- Runtime ----------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/crm.db \
    STATIC_DIR=/app/dist
WORKDIR /app/server
COPY --from=server-deps /app/server/node_modules ./node_modules
COPY server/package.json ./
COPY server/src ./src
COPY server/migrations ./migrations
COPY --from=web /src/dist /app/dist
# The named volume inherits this ownership on first use.
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/index.ts"]
