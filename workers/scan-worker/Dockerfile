FROM node:22.22.3-bookworm-slim

WORKDIR /app

COPY workers/scan-worker/package.json .
COPY workers/scan-worker/package-lock.json .

# Use npm ci to install exactly the lockfile tree for reproducible builds
RUN npm ci

COPY workers/scan-worker/index.ts ./

USER node

CMD ["npx", "tsx", "index.ts"]
