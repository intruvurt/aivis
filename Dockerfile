# Multi-stage build for Node.js server

# Build stage
FROM node:22.23.1-trixie AS builder

WORKDIR /app

# Copy root package files
COPY package*.json ./
COPY .npmrc ./

# Copy server and shared packages
COPY server ./server
COPY shared ./shared

# Install dependencies
RUN npm ci

# Build server
WORKDIR /app/server
RUN npm run build

# Runtime stage
FROM node:22.23.1-trixie

WORKDIR /app

# Install curl for healthcheck
RUN apk add --no-cache curl

# Copy root package files
COPY package*.json ./
COPY .npmrc ./

# Copy server and shared from builder
COPY --from=builder /app/server ./server
COPY --from=builder /app/shared ./shared

# Install production dependencies only
ENV NODE_ENV=production
RUN npm ci --only=production

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -f http://localhost:3001/health || exit 1

CMD ["npm", "run", "start:prod"]
