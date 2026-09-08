# =========================
# Builder
# =========================
ARG NODE_BASE_IMAGE=node:22.23.1-trixie
FROM ${NODE_BASE_IMAGE} AS builder

WORKDIR /workspace

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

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

# Playwright's npm package does not include browser binaries. Install the
# production Chromium artifact during the image build so browser-based audits
# are deterministic after every Railway deploy.
RUN ./node_modules/.bin/playwright install --with-deps chromium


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

# Verify every worker is deployable by its declared mode before the runtime
# image is built. Workers fall into exactly two deployment categories:
#
#   1. Cloudflare Workers (browser-worker, cors-shield-worker,
#      visibility-worker): deployed directly from source via
#      `wrangler deploy`. They have no dist/ — Wrangler bundles on deploy.
#      Compile-cleanliness is already proven by step 23/28's
#      `npm run build:workers`. Here we confirm the worker declares a
#      typecheck script and is wired for wrangler.
#
#   2. Long-running Node workers (entity-worker, feedback-loop-worker,
#      gap-worker, page-worker, publish-worker, scan-worker): each has a
#      dedicated per-worker Dockerfile that references index.ts (or
#      copies the whole tree). Here we confirm the source entrypoint
#      the per-worker Dockerfile needs is present.
#
# A worker with NEITHER a wrangler.jsonc NOR a Dockerfile cannot be
# deployed and is reported as an error. Each worker's `start` script
# must point at a file that exists. This step never fails on the count
# of workers; it fails only on a specific missing source file or a
# missing deploy-mode declaration.
RUN set -eu; \
    echo "===== WORKER DEPLOY READINESS ====="; \
    fail_count=0; \
    ok_count=0; \
    for worker_dir in /workspace/workers/*; do \
        [ -d "$worker_dir" ] || continue; \
        worker_name="$(basename "$worker_dir")"; \
        # shared/ is a utility library (no deployable artifact)
        if [ "$worker_name" = "shared" ]; then \
            echo "[skip] $worker_name (utility library)"; \
            continue; \
        fi; \
        # tsconfig.worker.json / loose files at workers/ root aren't workers
        if [ ! -f "$worker_dir/package.json" ]; then \
            echo "[skip] $worker_name (no package.json)"; \
            continue; \
        fi; \
        echo "--- $worker_name ---"; \
        # Detect deployment mode. Exactly one of these markers must be present.
        is_cloudflare=0; \
        is_node_dockerfile=0; \
        if [ -f "$worker_dir/wrangler.jsonc" ] || [ -f "$worker_dir/wrangler.toml" ]; then \
            is_cloudflare=1; \
        fi; \
        if [ -f "$worker_dir/Dockerfile" ]; then \
            is_node_dockerfile=1; \
        fi; \
        if [ "$is_cloudflare" -eq 1 ] && [ "$is_node_dockerfile" -eq 1 ]; then \
            echo "  ERROR: $worker_name declares BOTH wrangler config and Dockerfile — pick one deployment mode"; \
            fail_count=$((fail_count + 1)); \
            continue; \
        fi; \
        if [ "$is_cloudflare" -eq 0 ] && [ "$is_node_dockerfile" -eq 0 ]; then \
            echo "  ERROR: $worker_name has neither wrangler config nor Dockerfile — no declared deployment mode"; \
            fail_count=$((fail_count + 1)); \
            continue; \
        fi; \
        # Cloudflare-mode validation. Step 23/28 (build:workers) already proved
        # tsc --noEmit passed for every worker that has a typecheck script;
        # we just confirm the wiring here.
        if [ "$is_cloudflare" -eq 1 ]; then \
            if ! grep -q '"typecheck"' "$worker_dir/package.json" 2>/dev/null; then \
                echo "  ERROR: $worker_name (cloudflare) is missing a 'typecheck' script in package.json"; \
                fail_count=$((fail_count + 1)); \
                continue; \
            fi; \
            if ! grep -Eq '"deploy"[[:space:]]*:[[:space:]]*"[^"]*wrangler deploy' "$worker_dir/package.json" 2>/dev/null; then \
                echo "  ERROR: $worker_name (cloudflare) is missing a 'deploy' script invoking 'wrangler deploy'"; \
                fail_count=$((fail_count + 1)); \
                continue; \
            fi; \
            echo "  [ok] $worker_name: cloudflare (wrangler deploy from source; typecheck proven by step 23/28)"; \
            ok_count=$((ok_count + 1)); \
            continue; \
        fi; \
        # Node-mode validation. Confirm the per-worker Dockerfile's COPY
        # source entrypoint actually exists. The vast majority of Node
        # workers copy index.ts directly; entity-worker copies the whole
        # tree, so we accept either pattern.
        if [ "$is_node_dockerfile" -eq 1 ]; then \
            if ! grep -Eq '"start"[[:space:]]*:[[:space:]]*"[^"]*index\.ts' "$worker_dir/package.json" 2>/dev/null; then \
                echo "  ERROR: $worker_name (node) start script does not reference index.ts"; \
                fail_count=$((fail_count + 1)); \
                continue; \
            fi; \
            if ! [ -f "$worker_dir/index.ts" ]; then \
                echo "  ERROR: $worker_name (node) is missing index.ts referenced by start script"; \
                fail_count=$((fail_count + 1)); \
                continue; \
            fi; \
            if ! grep -q 'index\.ts' "$worker_dir/Dockerfile" 2>/dev/null && ! grep -q 'COPY . \.' "$worker_dir/Dockerfile" 2>/dev/null && ! grep -q 'COPY[[:space:]]\+workers/' "$worker_dir/Dockerfile" 2>/dev/null; then \
                echo "  WARN: $worker_name (node) Dockerfile does not reference index.ts or COPY a tree; verify it manually"; \
            fi; \
            echo "  [ok] $worker_name: node (Dockerfile references index.ts; entrypoint present)"; \
            ok_count=$((ok_count + 1)); \
            continue; \
        fi; \
    done; \
    echo "===== SUMMARY: $ok_count ok, $fail_count failed ====="; \
    if [ "$fail_count" -gt 0 ]; then \
        echo "ERROR: $fail_count worker(s) failed deploy-readiness check"; \
        exit 1; \
    fi; \
    if [ "$ok_count" -eq 0 ]; then \
        echo "ERROR: no workers were validated (only shared/ was present)"; \
        exit 1; \
    fi; \
    echo "All $ok_count worker directories verified."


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
    test -d /ms-playwright && test -n "$(find /ms-playwright -mindepth 1 -maxdepth 1 -print -quit)" && \
    sha256sum /workspace/server/dist/server.js


# =========================
# Runtime
# =========================

FROM ${NODE_BASE_IMAGE} AS runtime

WORKDIR /app


ENV NODE_ENV=production
ENV PORT=3000
ENV NPM_CONFIG_CACHE=/home/aivis/.npm
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright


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
COPY --from=builder --chown=aivis:aivis /ms-playwright /ms-playwright

COPY --from=builder --chown=aivis:aivis /workspace/server ./server

# Ensure the non-root runtime user owns node_modules so Vite (dev/preview) can
# create its dependency-optimization cache at /app/node_modules/.vite/.
# Without this, a non-root user hits EACCES: permission denied, mkdir
# '/app/node_modules/.vite/deps_temp_*' when Vite pre-bundles dependencies.
RUN chown -R aivis:aivis /app/node_modules

# Install Chromium's shared-library dependencies in the runtime layer. The
# browser binary is copied from the builder, but Debian runtime layers do not
# inherit packages installed in the builder layer.
RUN ./node_modules/.bin/playwright install-deps chromium && \
    test -d /ms-playwright && test -n "$(find /ms-playwright -mindepth 1 -maxdepth 1 -print -quit)"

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