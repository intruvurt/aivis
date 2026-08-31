# =========================
# Builder
# =========================
ARG NODE_BASE_IMAGE=node:22.23.1-trixie
FROM ${NODE_BASE_IMAGE} AS builder

WORKDIR /workspace

RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*


# -------------------------
# Copy manifests first
# -------------------------

COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/
# The client workspace declares a postinstall hook (node scripts/ensure-rollup-binary.cjs)
# that runs during `npm ci` below. Copy the scripts dir now so the hook can resolve its
# entrypoint before the full source tree is copied later.
COPY client/scripts ./client/scripts
COPY shared/package*.json ./shared/
COPY workers ./workers

# Use npm ci to install exact lockfile-resolved dependency tree in CI/production
# Ensure package-lock.json is present in the build context for reproducible installs
COPY package-lock.json ./
# Ensure platform-specific optional native packages (eg. rollup linux binaries)
# are installed inside the Linux builder. This preserves lockfile determinism
# while forcing npm to also install optional dependencies that may be
# required when the lockfile was generated on Windows but built on Linux.
RUN npm ci --include=optional
# Some npm versions skip installing optional native binaries for workspace builds
# in this monorepo even though the lockfile references them. Install the Linux
# Rollup binary explicitly at the repo root so the hoisted Rollup package under
# /workspace/node_modules can resolve it at runtime during the client build.
RUN npm install --no-save --include=optional @rollup/rollup-linux-x64-gnu@4.62.3


# -------------------------
# Copy source
# -------------------------

COPY tsconfig.base.json ./
COPY tsconfig.json ./

# Copy project sources (workers included) after manifest copy so Docker cache can
# reuse installed node_modules when manifests haven't changed.
COPY shared ./shared
COPY server ./server
COPY client ./client
COPY workers ./workers
COPY tools ./tools

# [TEMP] Validate fixed exportQueueWorker.ts before building
RUN echo "=== exportQueueWorker.ts SHA256 ===" \
 && sha256sum server/src/workers/exportQueueWorker.ts \
 && echo "=== lines 550-600 ===" \
 && sed -n '550,600p' server/src/workers/exportQueueWorker.ts \
 && echo "=== BROKEN CHECK ===" \
 && if grep -n "});$" server/src/workers/exportQueueWorker.ts | head -1 | grep -q "^565"; then \
      echo "POSSIBLE STALE SOURCE at line 565"; \
    fi \
 && echo "=== validation complete ==="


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

# Build all worker packages. Fail the image if any worker fails to compile —
# suppressed failures hide broken audit/scoring/export pipelines in production.
# NOTE: This proves workers compiled and produced artifacts. It does NOT prove
# workers can start and execute at runtime — only a worker smoke-test can do that.
RUN npm run build:workers

# Verify all worker dist artifacts exist and contain JS before the runtime image
# is built. Each worker is responsible for a critical background pipeline;
# missing or empty dist/ indicates a broken build that would cause silent
# failures in production.
# NOTE: shared/ is a utility library with no build, and cors-shield-worker
# has only typecheck (no build script) — these are skipped.
RUN set -eu; \
    echo "===== WORKER ARTIFACTS ====="; \
    worker_count=0; \
    for worker_dir in /workspace/workers/*; do \
        [ -d "$worker_dir" ] || continue; \
        worker_name="$(basename "$worker_dir")"; \
        # Skip shared/ (utility library, not a deployable worker)
        if [ "$worker_name" = "shared" ]; then \
            echo "[skip] $worker_name (utility library)"; \
            continue; \
        fi; \
        # Skip workers without a build script (e.g. cors-shield-worker)
        # Also skip typecheck-only builds (e.g. visibility-worker: "build": "npm run typecheck")
        if [ ! -f "$worker_dir/package.json" ]; then \
            echo "[skip] $worker_name (no package.json)"; \
            continue; \
        fi; \
        if ! grep -q '"build"' "$worker_dir/package.json" 2>/dev/null; then \
            echo "[skip] $worker_name (no build script)"; \
            continue; \
        fi; \
        # Skip workers whose build script is just a typecheck alias — these produce no dist/.
        # Example: visibility-worker has "build": "npm run typecheck" (Wrangler deploys from source).
        if grep -E '"build"[[:space:]]*:[[:space:]]*"npm run typecheck"' "$worker_dir/package.json" 2>/dev/null; then \
            echo "[skip] $worker_name (typecheck-only build, no dist/)"; \
            continue; \
        fi; \
        worker_count=$((worker_count + 1)); \
        dist_dir="$worker_dir/dist"; \
        echo "--- $worker_name ---"; \
        if [ ! -d "$dist_dir" ]; then \
            echo "ERROR: missing $dist_dir"; \
            exit 1; \
        fi; \
        artifact_count="$(find "$dist_dir" -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.cjs' \) | wc -l)"; \
        if [ "$artifact_count" -eq 0 ]; then \
            echo "ERROR: no JavaScript artifacts found in $dist_dir"; \
            exit 1; \
        fi; \
        find "$dist_dir" -type f \( -name '*.js' -o -name '*.mjs' -o -name '*.cjs' \) -print | sort; \
        echo "Verified $worker_name: $artifact_count artifact(s)"; \
    done; \
    if [ "$worker_count" -eq 0 ]; then \
        echo "ERROR: no worker directories found"; \
        exit 1; \
    fi; \
    echo "All $worker_count worker directories verified."


# -------------------------
# Link shared package
# -------------------------
# Create a self-contained @aivis/shared-types package under server/node_modules
# so the server build (tsc) and the runtime can resolve it. The package must
# mirror the real shared/package.json exports layout: dist/ holds the built JS,
# and the package.json "exports"/"main" point at ./dist/*.js. Do NOT place
# index.js/server-index.js at the package root — that creates a flat layout that
# breaks Node's exports resolution at runtime (Cannot find package .../index.js).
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

FROM ${NODE_BASE_IMAGE} AS runtime

WORKDIR /app


ENV NODE_ENV=production
ENV PORT=3000
ENV NPM_CONFIG_CACHE=/home/aivis/.npm


RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* && \
    groupadd --system aivis && \
    useradd --system --create-home --home-dir /home/aivis --gid aivis aivis && \
    mkdir -p /home/aivis/.npm && \
    chown -R aivis:aivis /home/aivis


COPY --from=builder --chown=aivis:aivis /workspace/client/dist ./client/dist
# Copy the ENTIRE shared package (package.json + dist + src shims), not just
# dist. The root node_modules symlink @aivis/shared-types -> ../../shared
# resolves to /app/shared, and Node needs /app/shared/package.json to read the
# "exports"/"main" fields. Copying only shared/dist left package.json missing,
# so Node fell back to looking for index.js at the package root and crashed
# with "Cannot find package .../shared-types/index.js".
COPY --from=builder --chown=aivis:aivis /workspace/shared ./shared
COPY --from=builder --chown=aivis:aivis /workspace/package.json ./package.json
COPY --from=builder --chown=aivis:aivis /workspace/package-lock.json ./package-lock.json

# npm workspaces installs runtime deps at repo root (/workspace/node_modules).
# Copy root node_modules so server dist imports resolve in runtime container.
COPY --from=builder --chown=aivis:aivis /workspace/node_modules ./node_modules

COPY --from=builder --chown=aivis:aivis /workspace/server ./server

# Ensure the non-root runtime user owns node_modules so Vite (dev/preview) can
# create its dependency-optimization cache at /app/node_modules/.vite/.
# Without this, a non-root user hits EACCES: permission denied, mkdir
# '/app/node_modules/.vite/deps_temp_*' when Vite pre-bundles dependencies.
RUN chown -R aivis:aivis /app/node_modules

# Final runtime artifact fingerprint (verify artifact preserved after copy)
RUN echo "=== FINAL RUNTIME ARTIFACT ===" && \
    ls -lh /app/server/dist/server.js && \
    node --check /app/server/dist/server.js && \
    sha256sum /app/server/dist/server.js


USER aivis


EXPOSE 3000


HEALTHCHECK --interval=30s --timeout=5s --start-period=300s \
 CMD sh -c 'curl -fsS "http://localhost:${HTTP_PORT:-${PORT:-3000}}/api/live" || exit 1'


CMD ["node","server/startup/entry.mjs"]