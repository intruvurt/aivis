FROM node:20-alpine
WORKDIR /apps
COPY workers/scan-worker/package.json ./
RUN npm install
COPY workers/scan-worker/index.ts ./
USER node
CMD ["npx", "tsx", "index.ts"]
