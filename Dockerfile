FROM node:22.22.3-bookworm-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy dependency definitions first
COPY server/package*.json server/
COPY client/package*.json client/
COPY shared/types shared/types

# Install dependencies (npm only)
RUN set -eux; \
    # Server - dev dependencies needed for build
    cd /app/server && \
    if [ -f package-lock.json ]; then \
        CYPRESS_INSTALL_BINARY=0 npm ci || (echo "npm ci failed, falling back to npm install" && CYPRESS_INSTALL_BINARY=0 npm install); \
    else \
        echo "No package-lock.json found, running npm install" && \
        CYPRESS_INSTALL_BINARY=0 npm install; \
    fi; \
    # Client - dev dependencies needed for Vite build
    cd /app/client && \
    if [ -f package-lock.json ]; then \
        CYPRESS_INSTALL_BINARY=0 npm ci || (echo "npm ci failed, falling back to npm install" && CYPRESS_INSTALL_BINARY=0 npm install); \
    else \
        echo "No package-lock.json found, running npm install" && \
        CYPRESS_INSTALL_BINARY=0 npm install; \
    fi

# Copy the rest of the source code
COPY . .

ENV NODE_ENV=production
ENV VITE_BUILD=true
# Increase heap size for large Vite builds
ENV NODE_OPTIONS=--max-old-space-size=4096

RUN npm --prefix client run build \
    && npm --prefix server run build:server \
    && rm -f server/dist/server/src/routes/webhookStagingRoutes.js \
             server/dist/server/src/routes/webhookStagingRoutes.d.ts \
             server/dist/server/src/routes/webhookStagingRoutes.js.map

# ====================== Runtime Stage ======================
FROM node:22.22.3-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl \
    libatk1.0-0 libcairo2 libcups2 libdbus-1-3 libdrm2 \
    libexpat1 libfontconfig1 libgbm1 libglib2.0-0 libgtk-3-0 \
    libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 \
    libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 \
    libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 \
    libxss1 libxtst6 xdg-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

RUN groupadd --system aivis && useradd --system --gid aivis --create-home aivis

ENV NODE_ENV=production
ENV HTTP_PORT=3000
ENV PORT=3000
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Copy built artifacts
COPY --from=builder /app/server /app/server
COPY --from=builder /app/client/dist /app/client/dist

# Production dependencies (npm only)
RUN set -eux; \
    cd /app/server && \
    if [ -f package-lock.json ]; then \
        npm ci --omit=dev || (echo "npm ci failed, falling back to npm install" && npm install --omit=dev); \
    else \
        echo "No package-lock.json found, running npm install --omit=dev" && \
        npm install --omit=dev; \
    fi

RUN npx --prefix server playwright install --with-deps chromium

RUN chown -R aivis:aivis /app/server/dist /app/client/dist 2>/dev/null || true
RUN if [ -d "/ms-playwright" ]; then chown -R aivis:aivis /ms-playwright; fi

EXPOSE 3000

USER aivis

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS "http://localhost:${HTTP_PORT}/api/health" || exit 1

CMD ["node", "--import", "./server/dist/server/src/instrument.js", "server/dist/server/src/server.js"]