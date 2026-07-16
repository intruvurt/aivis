FROM node:20-alpine
WORKDIR /apps
COPY workers/feedback-loop-worker/package.json ./
RUN npm install
COPY workers/feedback-loop-worker/index.ts ./
USER node
CMD ["npx", "tsx", "index.ts"]
