FROM node:22.23.1-trixie AS builder

WORKDIR /app

COPY package*.json ./
COPY .npmrc ./

COPY server ./server
COPY shared ./shared

RUN npm ci

WORKDIR /app/server
RUN npm run build


FROM node:22.23.1-trixie AS runtime

WORKDIR /app

RUN apt-get update \
    && apt-get install -y curl \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
COPY .npmrc ./

COPY --from=builder /app/server ./server
COPY --from=builder /app/shared ./shared

ENV NODE_ENV=production

RUN npm ci --omit=dev

EXPOSE 3001

HEALTHCHECK \
    --interval=30s \
    --timeout=10s \
    --start-period=60s \
    --retries=3 \
    CMD curl -f http://localhost:3001/health || exit 1

CMD ["npm", "run", "start:prod"]