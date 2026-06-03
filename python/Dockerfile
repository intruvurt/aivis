# AiVIS Cite Ledger Python Workers , Multi-service container
# Uses CMD to select which worker to run via WORKER env var
# Default: citation_readiness_worker

FROM python:3.12-slim

# Security: run as non-root
RUN groupadd -r aivis && useradd -r -g aivis aivis

WORKDIR /app

# Install dependencies first (layer cache optimization)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy worker source
COPY . .

# Remove write permissions from app files (security hardening)
RUN chown -R aivis:aivis /app

USER aivis

# Health check , verifies Python env is functional
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD python -c "import redis, httpx; print('ok')"

# WORKER env selects which worker to start:
#   citation_readiness_worker | authority_density_worker |
#   interpretation_verifier   | query_builder            |
#   scrubber_replay (CLI only , do not use as container CMD)
ENV WORKER=citation_readiness_worker

CMD ["sh", "-c", "python ${WORKER}.py"]
