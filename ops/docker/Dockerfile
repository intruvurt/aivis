# =========================
# Builder
# =========================
FROM node:22.22.3-bookworm-slim AS builder

WORKDIR /workspace

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*


# -------------------------
# Copy manifests first
# -------------------------

COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/
COPY shared/package*.json ./shared/

# Use npm ci to install exact lockfile-resolved dependency tree in CI/production
# Ensure package-lock.json is present in the build context for reproducible installs
COPY package-lock.json ./
RUN npm ci


# -------------------------
# Copy source
# -------------------------

COPY tsconfig.base.json ./

COPY shared ./shared
COPY server ./server
COPY client ./client
COPY tools ./tools


# -------------------------
# Clean ALL generated output
# -------------------------

RUN rm -rf \
    server/dist \
    shared/dist \
    client/dist


# -------------------------
# Build shared
# -------------------------

RUN npm --workspace shared run build


# -------------------------
# Link shared package
# -------------------------

RUN mkdir -p server/node_modules/@aivis/shared-types && \
    cp -R shared/dist server/node_modules/@aivis/shared-types/dist && \
    cp shared/package.json server/node_modules/@aivis/shared-types/package.json


# -------------------------
# Build frontend
# -------------------------

RUN npm --prefix client run build


# -------------------------
# Build backend
# -------------------------

RUN npm --prefix server run build:server


# -------------------------
# Artifact verification
# -------------------------

RUN echo "===== SERVER ARTIFACTS =====" && \
    find /workspace/server/dist -type f -name "*.js" | sort && \
    echo "===== NODE CHECK =====" && \
    node --check /workspace/server/dist/server.js && \
    sha256sum /workspace/server/dist/server.js


# =========================
# Runtime
# =========================

FROM node:22.22.3-bookworm-slim AS runtime

WORKDIR /app


ENV NODE_ENV=production
ENV PORT=3000
ENV HTTP_PORT=3000


COPY --from=builder /workspace/client/dist ./client/dist
COPY --from=builder /workspace/shared/dist ./shared/dist

COPY --from=builder /workspace/server ./server

# Final runtime artifact fingerprint (verify artifact preserved after copy)
RUN echo "=== FINAL RUNTIME ARTIFACT ===" && \
    ls -lh /app/server/dist/server.js && \
    node --check /app/server/dist/server.js && \
    sha256sum /app/server/dist/server.js


RUN groupadd --system aivis && \
    useradd --system --gid aivis aivis


RUN chown -R aivis:aivis /app


USER aivis


EXPOSE 3000


HEALTHCHECK --interval=30s --timeout=5s \
 CMD curl -fsS http://localhost:3000/api/health || exit 1


CMD ["node","server/startup/entry.mjs"]