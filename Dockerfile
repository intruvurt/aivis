FROM node:22.22.3-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY .npmrc ./
COPY server/package*.json ./server/
COPY shared/package*.json ./shared/

RUN npm ci

COPY server ./server
COPY shared ./shared

RUN npm --workspace server run build
RUN npm prune --omit=dev


FROM node:22.22.3-alpine AS runtime

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/.npmrc ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/shared/dist ./shared/dist

USER node

EXPOSE 3001

HEALTHCHECK \
    --interval=30s \
    --timeout=10s \
    --start-period=60s \
    --retries=3 \
    CMD curl --fail --silent --show-error http://127.0.0.1:3001/health || exit 1

WORKDIR /app/server

CMD ["npm", "run", "start:prod"]