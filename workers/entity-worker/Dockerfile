FROM node:22.22.3-bookworm-slim AS builder

WORKDIR /app

COPY package*.json ./
COPY workers/entity-worker/package*.json ./workers/

RUN npm ci

COPY . .

RUN npm run build --workspace=workers

RUN npm prune --omit=dev

# ----------------------------

FROM node:22.22.3-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends dumb-init wget ca-certificates && rm -rf /var/lib/apt/lists/*

RUN addgroup -S nodejs -g 1001 && \
    adduser -S nodejs -u 1001

COPY --from=builder --chown=nodejs:nodejs /app/workers ./dist
COPY --from=builder --chown=nodejs:nodejs /app/package-lock.json ./package-lock.json
COPY --from=builder --chown=nodejs:nodejs /app/package.json ./package.json

ENV NODE_ENV=production
ENV PORT=3001

USER nodejs

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget --spider -q /api/health || exit 1

ENTRYPOINT ["/usr/bin/dumb-init", "--"]

CMD ["node", "index.js"]