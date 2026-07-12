FROM node:20-alpine
WORKDIR /apps
COPY workers/gap-worker/package.json ./
RUN npm install
COPY workers/gap-worker/index.ts ./
USER node
CMD ["npx", "tsx", "index.ts"]
