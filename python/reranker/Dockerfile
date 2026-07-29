# ====================== STAGE 1: Builder ======================
FROM python:3.11-slim-bookworm AS builder

LABEL service="aivis-reranker"
LABEL architecture="ml-inference"

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY python/reranker/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Pre-download the default model into the HF cache so the runtime image never
# cold-downloads on first request (and so the build fails loudly if the model
# name is wrong).
ENV HF_HOME=/opt/hf-cache
RUN python -c "from sentence_transformers import CrossEncoder; CrossEncoder('cross-encoder/ms-marco-MiniLM-L-6-v2', max_length=512)"

# ====================== STAGE 2: Runtime ======================
FROM python:3.11-slim-bookworm AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Installed packages + pre-warmed model cache from the builder stage.
COPY --from=builder /usr/local/lib/python3.11/site-packages /usr/local/lib/python3.11/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin
COPY --from=builder /opt/hf-cache /opt/hf-cache

COPY python/reranker/app/ ./app/

# Non-root user owns the model cache so warmup-on-start can write if needed.
RUN useradd -m -u 1000 appuser && chown -R appuser:appuser /opt/hf-cache
USER appuser

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD curl -f http://localhost:8001/health || exit 1

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HF_HOME=/opt/hf-cache \
    PORT=8001

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "2"]
