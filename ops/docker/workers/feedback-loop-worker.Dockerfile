FROM node:22.22.3-bookworm-slim

WORKDIR /app

COPY workers/feedback-loop-worker/package.json .
COPY workers/feedback-loop-worker/package-lock.json .

RUN npm ci

COPY workers/feedback-loop-worker/index.ts ./

USER node

CMD ["npx", "tsx", "index.ts"]
