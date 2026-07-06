FROM node:22.22.3-bookworm-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy server and client folders (including package.json + package-lock.json)
COPY server/ server/
COPY client/ client/
COPY shared/types shared/types

# Quick sanity check to ensure lockfiles are present before installing
RUN set -eux; \
    test -f server/package-lock.json; \
    test -f client/package-lock.json; \
    cd server && CYPRESS_INSTALL_BINARY=0 npm ci; \
    cd ../client && CYPRESS_INSTALL_BINARY=0 npm ci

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

COPY --from=builder /app/server/dist /app/server/dist
COPY --from=builder /app/client/dist /app/client/dist
COPY --from=builder /app/server/package.json /app/server/package.json
COPY --from=builder /app/server/package-lock.json /app/server/package-lock.json

RUN cd server && npm ci --omit=dev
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
