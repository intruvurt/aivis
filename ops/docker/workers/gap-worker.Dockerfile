FROM node:22.22.3-bookworm-slim

WORKDIR /app

COPY workers/gap-worker/package.json .
COPY workers/gap-worker/package-lock.json .

RUN npm ci

COPY workers/gap-worker/index.ts ./

USER node

CMD ["npx", "tsx", "index.ts"]
