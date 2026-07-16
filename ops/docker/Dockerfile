FROM node:22-bookworm-slim AS builder
ARG INSTALL_PLAYWRIGHT=false

RUN apt-get update && apt-get install -y --no-install-recommends \
	ca-certificates curl \
	&& rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy only package files first for better caching
COPY server/package*.json server/
COPY client/package*.json client/
COPY tsconfig.base.json .
COPY shared/package.json shared/
COPY shared/src shared/src
COPY shared/scripts shared/scripts
COPY shared/tsconfig.json shared/tsconfig.json
COPY shared/tsconfig.types.json shared/tsconfig.types.json
COPY shared/types shared/types
COPY shared/*.ts shared/
COPY shared/*.d.ts shared/

# Install dependencies (npm only)
RUN set -eux; \
	echo "=== Installing Shared build deps and building shared ==="; \
	cd /app/shared && \
	if [ -f package-lock.json ]; then \
		npm ci || npm install; \
	else \
		npm install; \
	fi; \
	# Ensure TypeScript is available for emitting declaration files during build
	npm install --no-save typescript@^5.9.3; \
		npm run build; \
		# Remove devDependencies from shared so we can copy only production deps to runtime
		cd /app/shared && npm prune --production || true; \
	echo "=== Installing Server Dependencies ==="; \
	cd /app/server && \
	if [ -f package-lock.json ]; then \
		CYPRESS_INSTALL_BINARY=0 npm ci || (echo "npm ci failed, falling back..." && CYPRESS_INSTALL_BINARY=0 npm install); \
	else \
		CYPRESS_INSTALL_BINARY=0 npm install; \
	fi; \
	echo "=== Installing Client Dependencies ==="; \
	cd /app/client && \
	if [ -f package-lock.json ]; then \
		CYPRESS_INSTALL_BINARY=0 npm ci || (echo "npm ci failed, falling back..." && CYPRESS_INSTALL_BINARY=0 npm install); \
	else \
		CYPRESS_INSTALL_BINARY=0 npm install; \
	fi

COPY client/ client/
COPY server/ server/
COPY shared/types shared/types
COPY tools/ tools/

# Validate the shared package runtime+consumer contract inside the builder.
# This prevents Docker-only builds from bypassing the repository-level guard.
RUN set -eux; \
	echo "=== Verifying shared runtime contract inside Docker builder ==="; \
	# Only verify the shared runtime contract here (shared/dist exists). Defer
	# the consumer contract check until after the server has been built so the
	# checker can analyze compiled JS under server/dist instead of raw TS/JSX
	# sources (avoids parser mismatches during builder stage).
	node /app/tools/check-shared-runtime-contract.mjs;

ENV NODE_ENV=production
ENV VITE_BUILD=true
ENV NODE_OPTIONS=--max-old-space-size=4096

RUN set -eux; \
	# Ensure local built shared package is available to both client and server builds
	mkdir -p /app/server/node_modules/@aivis/shared-types /app/client/node_modules/@aivis/shared-types; \
	cp -R /app/shared/dist /app/server/node_modules/@aivis/shared-types/dist; \
	cp /app/shared/package.json /app/server/node_modules/@aivis/shared-types/package.json || true; \
	cp -R /app/shared/dist /app/client/node_modules/@aivis/shared-types/dist; \
	cp /app/shared/package.json /app/client/node_modules/@aivis/shared-types/package.json || true; \
	# Build client (vite) first to generate static assets, then build server
	npm --prefix client run build; \
	npm --prefix server run build:server; \
	# After building the server we can run the consumer contract checker against
	# the compiled JS in server/dist so it reliably resolves imports against the
	# runtime shared package. Fail the build if any server imports reference
	# missing shared exports.
	node /app/tools/check-shared-consumer-contract.mjs; \
	# Prune dev deps from server to keep runtime minimal
	npm --prefix server prune --production || true; \
	rm -f server/dist/server/src/routes/webhookStagingRoutes.js \
			 server/dist/server/src/routes/webhookStagingRoutes.d.ts \
			 server/dist/server/src/routes/webhookStagingRoutes.js.map

# Optionally install Playwright browsers in the builder so we can copy the
# downloaded browser artifacts into the final runtime image. This makes CI
# builds deterministic and avoids downloading browsers during the runtime
# image build step.
RUN set -eux; \
	if [ "${INSTALL_PLAYWRIGHT}" = "true" ]; then \
		echo "=== Installing Playwright system libs + Chromium (builder) ==="; \
		apt-get update && apt-get install -y --no-install-recommends \
			libatk1.0-0 libcairo2 libcups2 libdbus-1-3 libdrm2 \
			libexpat1 libfontconfig1 libgbm1 libglib2.0-0 libgtk-3-0 \
			libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 \
			libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 \
			libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 \
			libxss1 libxtst6 xdg-utils && rm -rf /var/lib/apt/lists/*; \
		export PLAYWRIGHT_BROWSERS_PATH=/ms-playwright; \
		npx --yes playwright install --with-deps chromium; \
	else \
		echo "Skipping Playwright install in builder (INSTALL_PLAYWRIGHT=${INSTALL_PLAYWRIGHT})"; \
	fi

# Ensure the Playwright browser path exists even when installers are skipped
RUN mkdir -p /ms-playwright

# ====================== Runtime ======================
FROM node:22-bookworm-slim AS runtime

# Control whether Playwright browsers and heavy system libs are installed
ARG INSTALL_PLAYWRIGHT=false

# Minimal system packages required in all runtime images
RUN apt-get update && apt-get install -y --no-install-recommends \
		ca-certificates curl \
		&& rm -rf /var/lib/apt/lists/*

# Install Playwright system libraries only when requested (keeps image small and reduces CVE surface)
RUN if [ "${INSTALL_PLAYWRIGHT}" = "true" ]; then \
			apt-get update && apt-get install -y --no-install-recommends \
				libatk1.0-0 libcairo2 libcups2 libdbus-1-3 libdrm2 \
				libexpat1 libfontconfig1 libgbm1 libglib2.0-0 libgtk-3-0 \
				libnspr4 libnss3 libpango-1.0-0 libpangocairo-1.0-0 \
				libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxcursor1 \
				libxdamage1 libxext6 libxfixes3 libxi6 libxrandr2 libxrender1 \
				libxss1 libxtst6 xdg-utils && rm -rf /var/lib/apt/lists/*; \
		else \
			echo "Skipping Playwright system libraries installation (INSTALL_PLAYWRIGHT=${INSTALL_PLAYWRIGHT})"; \
		fi

WORKDIR /app

RUN groupadd --system aivis && useradd --system --gid aivis --create-home aivis || true

ENV NODE_ENV=production \
		HTTP_PORT=3000 \
		PORT=3000 \
		PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Note: runtime stage left as-is for CI/deploy. For local development, Docker is optional; see ops/docker/README.md.

COPY --from=builder /app/server /app/server
COPY --from=builder /app/client/dist /app/client/dist
# Copy Playwright browser artifacts installed in the builder (if present)
COPY --from=builder /ms-playwright /ms-playwright

# Production deps (installer is preserved for CI builds only)
RUN set -eux; \
		echo "=== Installing Production Server Dependencies ==="; \
		cd /app/server && \
		if [ -f package-lock.json ]; then \
				npm ci --omit=dev || (echo "npm ci failed, falling back..." && npm install --omit=dev); \
		else \
				echo "No lockfile → npm install --omit=dev" && npm install --omit=dev; \
		fi

# Ensure the built local shared package is present at runtime so ESM imports
# like `import '@aivis/shared-types'` resolve even though the monorepo workspace
# dependency isn't published to the registry.
COPY --from=builder /app/shared/dist /app/server/node_modules/@aivis/shared-types/dist
COPY --from=builder /app/shared/package.json /app/server/node_modules/@aivis/shared-types/package.json
# Also expose the shared package at the repository root node_modules so tools
# executed from /app/tools (outside /app/server) can resolve the package.
COPY --from=builder /app/shared/dist /app/node_modules/@aivis/shared-types/dist
COPY --from=builder /app/shared/package.json /app/node_modules/@aivis/shared-types/package.json
# Copy shared production dependencies (pruned in builder) so runtime imports
# of those packages (e.g. `zod`) succeed when tools run during image build.
COPY --from=builder /app/shared/node_modules /app/server/node_modules/@aivis/shared-types/node_modules
# Also copy shared production deps to the package path Node resolves when the
# package is imported from /app/node_modules so runtime checks can find them.
COPY --from=builder /app/shared/node_modules /app/node_modules/@aivis/shared-types/node_modules

# Copy runtime tools from builder and run an image-level contract check to ensure
# the final image contains the expected `@aivis/shared-types` artifact and that
# server/dist imports match the runtime exports. Fails the build if mismatch.
COPY --from=builder /app/tools /app/tools
RUN set -eux; \
	echo "=== Diagnostics: list shared package paths (root & server) ==="; \
	ls -la /app/node_modules/@aivis/shared-types || true; \
	ls -la /app/node_modules/@aivis/shared-types/dist || true; \
	ls -la /app/node_modules/@aivis/shared-types/node_modules || true; \
	ls -la /app/server/node_modules/@aivis/shared-types || true; \
	ls -la /app/server/node_modules/@aivis/shared-types/node_modules || true; \
	echo "=== Diagnostics: attempt to resolve 'zod' from package context ==="; \
	# Resolve as if required from the shared package file and from CWD
	node -e "try{console.log('REQ_FROM_SHARED:', require('module').createRequire('/app/node_modules/@aivis/shared-types/dist/telemetry/types.js').resolve('zod'))}catch(e){console.error('REQ_FROM_SHARED_ERR',e.message)}"; \
	node -e "try{console.log('REQ_FROM_CWD:', require('module').createRequire(process.cwd()).resolve('zod'))}catch(e){console.error('REQ_FROM_CWD_ERR',e.message)}"; \
	echo "=== Running runtime import checks ==="; \
	node /app/tools/check-runtime-imports.mjs;

RUN if [ "${INSTALL_PLAYWRIGHT}" = "true" ]; then \
			npx --prefix server playwright install --with-deps chromium; \
		else \
			echo "Skipping Playwright browser install (INSTALL_PLAYWRIGHT=${INSTALL_PLAYWRIGHT})"; \
		fi

RUN chown -R aivis:aivis /app/server/dist /app/client/dist 2>/dev/null || true || true
# Ensure Playwright artifacts are owned by a non-root runtime user. Some
# container platforms use the `node` user; attempt to chown to `node:node` but
# fall back harmlessly if the user/group does not exist in the image.
RUN if [ -d "/ms-playwright" ]; then chown -R node:node /ms-playwright 2>/dev/null || chown -R aivis:aivis /ms-playwright 2>/dev/null || true; fi || true

EXPOSE 3000

USER aivis

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
	CMD curl -fsS "http://localhost:${HTTP_PORT}/api/health" || exit 1

CMD ["node", "server/startup/entry.mjs"]
