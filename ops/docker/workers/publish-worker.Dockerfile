FROM node:22.22.3-bookworm-slim

WORKDIR /app

COPY workers/publish-worker/package.json .
COPY workers/publish-worker/package-lock.json .

RUN npm ci

COPY workers/publish-worker/index.ts ./

USER node

CMD ["npx", "tsx", "index.ts"]
