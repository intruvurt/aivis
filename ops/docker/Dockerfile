# =========================
# Builder
# =========================

FROM node:22-bookworm-slim AS builder

WORKDIR /app

ENV NODE_ENV=production
ENV VITE_BUILD=true
ENV NODE_OPTIONS=--max-old-space-size=4096


RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*


# -------------------------
# Copy manifests only
# -------------------------

COPY server/package*.json ./server/
COPY client/package*.json ./client/
COPY shared/package*.json ./shared/

COPY tsconfig.base.json ./


# -------------------------
# Install shared
# -------------------------

RUN cd shared && \
    npm install && \
    npm install --no-save typescript@^5.9.3


COPY shared/src ./shared/src
COPY shared/scripts ./shared/scripts
COPY shared/types ./shared/types
COPY shared/*.ts ./shared/
COPY shared/*.d.ts ./shared/


RUN cd shared && npm run build


# -------------------------
# Install server/client deps
# -------------------------

RUN cd server && npm install

RUN cd client && npm install


# -------------------------
# Copy application source
# -------------------------

COPY server ./server
COPY client ./client
COPY tools ./tools


# -------------------------
# Inject shared package
# -------------------------

RUN mkdir -p \
    server/node_modules/@aivis/shared-types \
    client/node_modules/@aivis/shared-types


RUN cp -R shared/dist \
    server/node_modules/@aivis/shared-types/dist && \
    cp shared/package.json \
    server/node_modules/@aivis/shared-types/package.json


RUN cp -R shared/dist \
    client/node_modules/@aivis/shared-types/dist && \
    cp shared/package.json \
    client/node_modules/@aivis/shared-types/package.json


# -------------------------
# CLEAN BUILD
# -------------------------

RUN rm -rf server/dist


RUN npm --prefix client run build


RUN npm --prefix server run build:server


# -------------------------
# Verify artifact
# -------------------------

RUN echo "===== SERVER ARTIFACTS =====" && \
    find server/dist -type f -name "*.js" | sort


RUN node --check server/dist/server.js


RUN sha256sum server/dist/server.js


# Remove unnecessary generated route
RUN rm -f \
server/dist/server/src/routes/webhookStagingRoutes.js \
server/dist/server/src/routes/webhookStagingRoutes.js.map \
server/dist/server/src/routes/webhookStagingRoutes.d.ts



# =========================
# Runtime
# =========================

FROM node:22-bookworm-slim AS runtime


WORKDIR /app


ENV NODE_ENV=production
ENV PORT=3000
ENV HTTP_PORT=3000


RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*



RUN groupadd --system aivis && \
    useradd --system --gid aivis aivis


# -------------------------
# Copy ONLY runtime folders
# -------------------------

COPY --from=builder /app/server ./server
COPY --from=builder /app/client/dist ./client/dist
COPY --from=builder /app/shared/dist ./shared/dist


# -------------------------
# Production dependencies
# -------------------------

RUN cd server && npm install --omit=dev


# -------------------------
# Runtime artifact proof
# -------------------------

RUN echo "===== FINAL IMAGE SERVER CHECK =====" && \
    ls -lah /app/server/dist && \
    node --check /app/server/dist/server.js && \
    sha256sum /app/server/dist/server.js



RUN chown -R aivis:aivis /app


USER aivis


EXPOSE 3000


HEALTHCHECK \
    --interval=30s \
    --timeout=5s \
    --start-period=30s \
    CMD curl -fsS http://localhost:3000/api/health || exit 1



CMD ["node","server/startup/entry.mjs"]