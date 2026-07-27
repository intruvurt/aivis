FROM node:22.22.3-bookworm-slim

WORKDIR /app

COPY workers/page-worker/package.json .
COPY workers/page-worker/package-lock.json .

RUN npm ci

COPY workers/page-worker/index.ts ./

USER node

CMD ["npx", "tsx", "index.ts"]
