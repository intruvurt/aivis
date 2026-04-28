FROM node:20-alpine
WORKDIR /app
COPY workers/publish-worker/package.json ./
RUN npm install
COPY workers/publish-worker/index.ts ./
USER node
CMD ["npx", "tsx", "index.ts"]
