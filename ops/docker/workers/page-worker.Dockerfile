FROM node:20-alpine
WORKDIR /apps
COPY workers/page-worker/package.json ./
RUN npm install
COPY workers/page-worker/index.ts ./
USER node
CMD ["npx", "tsx", "index.ts"]
