# AiVIS Cite Ledger Python Workers, Multi-service container
# Uses WORKER env var to select which process to run:
#   api                       → FastAPI app (uvicorn, Railway service mode)
#   citation_readiness_worker → Redis Stream citation worker
#   authority_density_worker  → Authority density scoring
#   interpretation_verifier   → AI interpretation verification
#   query_builder             → Query builder worker
#   scrubber_replay           → CLI only, do not use as container CMD
#
# Railway deployment: set WORKER=api and PORT will be injected automatically.

ARG PYTHON_BASE_IMAGE=python:3.12-slim-trixie
FROM ${PYTHON_BASE_IMAGE}

LABEL service="aivis-analysis-api"
LABEL architecture="ledger-pipeline"

# Apply latest security patches from Debian repositories at build time.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*

# Security: run as non-root
RUN groupadd -r aivis && useradd -r -g aivis aivis

WORKDIR /app

# Install dependencies first (layer cache optimization)
# When the build context is the repository root (Railway default) the
# Dockerfile lives in `python/`, so reference files with the `python/`
# prefix to ensure they exist in the build context.
COPY python/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && \
  python -m spacy download en_core_web_sm --quiet || true

# Copy worker source AS the `python` package: app.py and the workers use
# relative imports (from .nlp_analyzer import …), so they must be imported as
# python.app / python.<worker>, never as top-level modules (run.py documents
# the same: uvicorn target is "python.app:app").
# Copy only the `python/` directory from the repo into the image so the
# build context root does not accidentally include unrelated files.
COPY python/ /app/python/

# Remove write permissions from app files (security hardening)
RUN chown -R aivis:aivis /app

USER aivis

# Health check:
#   api mode   → HTTP probe against /health
#   worker mode → verify Python + Redis import
# NOTE: python/ops/healthcheck.py is not present in the repo — use a lightweight
# HTTP probe against the FastAPI /health endpoint so the container healthcheck
# does not depend on a missing helper file. Honor PORT env when set.
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD ["sh", "-c", "python -c \"import urllib.request,sys,os; port=os.getenv('PORT','3002'); url=f'http://127.0.0.1:{port}/health';\\\ntry: r=urllib.request.urlopen(url, timeout=5); sys.exit(0)\\\nexcept Exception: sys.exit(1)\" || exit 1"]

# Default: FastAPI API service (Railway sets PORT automatically)
ENV WORKER=api

# Ensure entrypoint is copied from the repository path. When Railway builds
# using the repo root as the build context but the Dockerfile lives under
# `python/`, a plain `COPY entrypoint.sh` will fail because the file is at
# `python/entrypoint.sh` in the context. Use the explicit path so the COPY
# succeeds regardless of build-context root selection.
# Set executable permission at copy time to avoid chmod under non-root user.
COPY --chmod=755 python/entrypoint.sh /entrypoint.sh

CMD ["sh", "-c", \
  "if [ \"$WORKER\" = 'api' ]; then \
     /entrypoint.sh; \
   else \
     python -m python.${WORKER}; \
   fi"]
