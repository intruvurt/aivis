# AiVIS Reranker Service

A FastAPI cross-encoder reranking microservice. The Node.js backend calls it over
HTTP to reorder already-retrieved candidates by query relevance. Node degrades
gracefully if the service is down (it keeps the original retrieval order).

> **No-drift constraint:** this service only **reorders** candidates and annotates
> them with a relevance score. It must **never** be folded into the deterministic
> CITE LEDGER score. Reranking affects evidence surfacing/ordering only.

## Layout

```
python/reranker/
├── app/
│   ├── __init__.py
│   ├── main.py      # FastAPI app: lifespan warmup, auth, rate limiting, /rerank
│   ├── config.py    # RERANKER_-prefixed env settings
│   └── models.py    # request/response schemas
├── requirements.txt
├── Dockerfile
└── README.md
```

## Run locally

```bash
cd python/reranker
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
```

Test:

```bash
curl -X POST http://localhost:8001/rerank \
  -H "Content-Type: application/json" \
  -H "X-Internal-Key: $RERANKER_INTERNAL_KEY" \
  -d '{
    "query": "best jungle tours in Suriname",
    "documents": [
      {"id": "1", "content": "Explore the Amazon with local guides...", "score": 0.82},
      {"id": "2", "content": "Paramaribo city tour and historical sites...", "score": 0.75}
    ],
    "top_k": 5
  }'
```

## Docker (CPU)

```bash
docker build -t aivis-reranker:latest .
docker run -d --name aivis-reranker -p 8001:8001 --restart unless-stopped \
  -e RERANKER_INTERNAL_KEY="$RERANKER_INTERNAL_KEY" \
  -e RERANKER_ALLOWED_ORIGINS="https://aivis.biz" \
  -e RERANKER_ENV=production \
  aivis-reranker:latest
```

## Docker (GPU)

Requires the NVIDIA Container Toolkit on the host.

```bash
docker build -f Dockerfile.gpu -t aivis-reranker:gpu .
docker run -d --name aivis-reranker --gpus all -p 8001:8001 --restart unless-stopped \
  -e RERANKER_INTERNAL_KEY="$RERANKER_INTERNAL_KEY" \
  -e RERANKER_ALLOWED_ORIGINS="https://aivis.biz" \
  -e RERANKER_ENV=production \
  aivis-reranker:gpu
```

The service auto-selects `cuda` when `torch.cuda.is_available()`, else `cpu` ,
no config change needed. Keep `--workers 1` on a single GPU to avoid memory
contention (each worker loads its own copy of the model).

Both images pre-bake the default model at build time, so there is no
cold-download on first request.

## Configuration (env, `RERANKER_` prefix)

| Variable                              | Default                                     | Notes |
|---------------------------------------|---------------------------------------------|-------|
| `RERANKER_DEFAULT_MODEL`              | `cross-encoder/ms-marco-MiniLM-L-6-v2`      | Warmed on startup. |
| `RERANKER_ALLOWED_MODELS`             | MiniLM-L-6, MiniLM-L-12, bge-reranker-base  | Comma-separated allowlist. Requests for any other model are rejected (prevents arbitrary model downloads). |
| `RERANKER_MODEL_MAX_LENGTH`           | `512`                                       | Token truncation length. |
| `RERANKER_MAX_DOCUMENTS_PER_REQUEST`  | `200`                                       | Hard cap per call. |
| `RERANKER_INTERNAL_KEY`               | _(empty)_                                   | Shared secret; sent by Node as `X-Internal-Key`. **Set in every deployed env.** |
| `RERANKER_ALLOWED_ORIGINS`            | `http://localhost:3001`                     | Comma-separated CORS allowlist. |
| `RERANKER_RATE_LIMIT`                 | `60/minute`                                 | Per-client-IP limit (slowapi). |
| `RERANKER_ENV`                        | `development`                               | `production` disables `/docs`. |

## Endpoints

- `GET /health` , liveness + which model is loaded.
- `POST /rerank` , rerank candidates. Auth: `X-Internal-Key` when configured.
  Returns results sorted by `combined_score` (when `use_combined_score` and an
  original `score` are present) else by `rerank_score`.
