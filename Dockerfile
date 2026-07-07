FROM node:22.22.3-bookworm-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy server and client folders (including package.json + package-lock.json)
COPY server/ server/
COPY client/ client/
COPY shared/types shared/types

# Install dependencies robustly. Prefer `npm ci` when a lockfile exists
# but fall back to `npm install` so builds don't fail if lockfiles are
# absent in the build context (workspace variations like pnpm can omit them).
RUN set -eux; \
        # Ensure corepack is available to support pnpm/yarn when lockfiles are present
        if ! command -v corepack >/dev/null 2>&1; then \
            echo "corepack not found — installing globally"; \
            npm install -g corepack; \
        fi; \
        # Install server dev dependencies (needed for build) — prefer npm
        if [ -f /app/server/package-lock.json ]; then \
            cd /app/server && CYPRESS_INSTALL_BINARY=0 npm ci || (echo "npm ci failed, falling back to npm install" && CYPRESS_INSTALL_BINARY=0 npm install); \
        elif [ -f /app/server/pnpm-lock.yaml ]; then \
            corepack enable && corepack prepare pnpm@latest --activate; \
            cd /app/server && pnpm install; \
        elif [ -f /app/server/yarn.lock ]; then \
            corepack enable && corepack prepare yarn@stable --activate; \
            cd /app/server && yarn install; \
        else \
            cd /app/server && npm install; \
        fi; \
        # Install client dependencies (dev deps required for Vite build)
        if [ -f /app/client/package-lock.json ]; then \
            cd /app/client && CYPRESS_INSTALL_BINARY=0 npm ci || (echo "npm ci failed, falling back to npm install" && CYPRESS_INSTALL_BINARY=0 npm install); \
        elif [ -f /app/client/pnpm-lock.yaml ]; then \
            corepack enable && corepack prepare pnpm@latest --activate; \
            cd /app/client && CYPRESS_INSTALL_BINARY=0 pnpm install; \
        elif [ -f /app/client/yarn.lock ]; then \
            corepack enable && corepack prepare yarn@stable --activate; \
            cd /app/client && CYPRESS_INSTALL_BINARY=0 yarn install; \
        else \
            cd /app/client && CYPRESS_INSTALL_BINARY=0 npm install; \
        fi

COPY . .

ENV NODE_ENV=production
ENV VITE_BUILD=true
# Increase Node heap for Vite chunk-rendering phase (1100+ modules needs > default 512 MB)
ENV NODE_OPTIONS=--max-old-space-size=4096

RUN npm --prefix client run build \
    && npm --prefix server run build:server \
    && rm -f server/dist/server/src/routes/webhookStagingRoutes.js server/dist/server/src/routes/webhookStagingRoutes.d.ts server/dist/server/src/routes/webhookStagingRoutes.js.map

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

# Copy the built artifacts and the server sources (lockfiles included when present)
COPY --from=builder /app/server /app/server
COPY --from=builder /app/client/dist /app/client/dist

# Install production dependencies. Support pnpm, yarn, or npm depending on
# which lockfile is present in the server package. Use Corepack to enable
# pnpm/yarn when needed so the runtime image remains flexible.
RUN set -eux; \
        # Ensure corepack is available; install globally if it's missing. This
        # avoids hard failures on builder images that don't include the bundled
        # `corepack` binary.
        if ! command -v corepack >/dev/null 2>&1; then \
            echo "corepack not found — installing globally"; \
            npm install -g corepack; \
        fi; \
        if [ -f /app/server/package-lock.json ]; then \
            cd /app/server && npm ci --omit=dev || (echo "npm ci failed, falling back to npm install" && npm install --omit=dev); \
        elif [ -f /app/server/pnpm-lock.yaml ]; then \
            corepack enable && corepack prepare pnpm@latest --activate; \
            cd /app/server && pnpm install --prod --frozen-lockfile || pnpm install --prod; \
        elif [ -f /app/server/yarn.lock ]; then \
            corepack enable && corepack prepare yarn@stable --activate; \
            cd /app/server && yarn install --production --frozen-lockfile || yarn install --production; \
        else \
            cd /app/server && npm install --omit=dev; \
        fi

RUN npx --prefix server playwright install --with-deps chromium

RUN chown -R aivis:aivis /app/server/dist /app/client/dist 2>/dev/null || true
RUN if [ -d "/ms-playwright" ]; then \
      chown -R aivis:aivis /ms-playwright; \
    fi

EXPOSE 3000

USER aivis

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS "http://localhost:${HTTP_PORT}/api/health" || exit 1

CMD ["node", "--import", "./server/dist/server/src/instrument.js", "server/dist/server/src/server.js"]
