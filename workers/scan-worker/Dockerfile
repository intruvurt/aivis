FROM node:20-alpine
WORKDIR /app
COPY workers/scan-worker/package.json ./
RUN npm install
COPY workers/scan-worker/index.ts ./
USER node
CMD ["npx", "tsx", "index.ts"]
