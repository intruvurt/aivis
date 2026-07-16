FROM node:20-alpine
WORKDIR /apps
COPY workers/entity-worker/package.json ./
RUN npm install
COPY workers/entity-worker/index.ts ./
USER node
CMD ["npx", "tsx", "index.ts"]
