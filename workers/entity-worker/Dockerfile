FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY workers/entity-worker/package*.json ./workers/

RUN npm ci

COPY . .

RUN npm run build --workspace=workers

RUN npm prune --omit=dev

# ----------------------------

FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache dumb-init wget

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

ENTRYPOINT ["dumb-init", "--"]

CMD ["node", "index.js"]