"""AiVIS Reranker Service , FastAPI cross-encoder reranking microservice.

Called from the Node.js backend over HTTP to reorder already-retrieved
candidates by query relevance. Node degrades gracefully if this service is
unavailable (falls back to the original retrieval order).

IMPORTANT (no-drift constraint): this service only REORDERS candidates and
annotates them with a relevance score. It must never be folded into the
deterministic CITE LEDGER score. Reranking affects evidence surfacing/ordering
only , same page evidence still yields the same deterministic score.
"""

from __future__ import annotations

import time
from contextlib import asynccontextmanager
from typing import Optional

import torch
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from loguru import logger
from sentence_transformers import CrossEncoder
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

from .config import settings
from .models import RerankRequest, RerankResponse, RerankResult

# ── Global model cache ─────────────────────────────────────────────────────────
reranker_model: Optional[CrossEncoder] = None
current_model_name: Optional[str] = None


def _load_model(model_name: str) -> None:
    """Load (and cache) a CrossEncoder. No-op if already loaded."""
    global reranker_model, current_model_name
    if reranker_model is not None and current_model_name == model_name:
        return
    if model_name not in settings.allowed_model_set:
        raise HTTPException(
            status_code=400,
            detail=f"Model '{model_name}' is not allowed. Allowed: {sorted(settings.allowed_model_set)}",
        )
    logger.info("Loading CrossEncoder model: {}", model_name)
    start = time.time()
    device = "cuda" if torch.cuda.is_available() else "cpu"
    reranker_model = CrossEncoder(model_name, max_length=settings.model_max_length, device=device)
    current_model_name = model_name
    logger.success("Model loaded on {} in {:.2f}s", device, time.time() - start)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Warm the default model on startup to avoid first-request cold starts.
    try:
        _load_model(settings.default_model)
    except Exception as exc:  # noqa: BLE001 , never block startup on warmup
        logger.error("Startup model warmup failed (will retry on first request): {}", exc)
    yield


# ── Rate limiting ───────────────────────────────────────────────────────────────
limiter = Limiter(key_func=get_remote_address, default_limits=[settings.rate_limit])

app = FastAPI(
    title="AiVIS Reranker Service",
    version="1.0.0",
    docs_url="/docs" if settings.env != "production" else None,
    redoc_url=None,
    lifespan=lifespan,
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origin_list,
    allow_methods=["POST", "GET"],
    allow_headers=["Content-Type", "X-Internal-Key"],
)


# ── Auth , shared secret matching the Node backend ────────────────────────────────
def require_internal_key(x_internal_key: Optional[str] = Header(default=None)) -> None:
    if settings.internal_key and x_internal_key != settings.internal_key:
        raise HTTPException(status_code=403, detail="Invalid internal key")


@app.get("/health")
async def health() -> dict:
    return {
        "status": "healthy",
        "model_loaded": reranker_model is not None,
        "current_model": current_model_name,
    }


@app.post("/rerank", response_model=RerankResponse, dependencies=[Depends(require_internal_key)])
@limiter.limit(settings.rate_limit)
async def rerank(request: Request, payload: RerankRequest) -> RerankResponse:
    # `request: Request` is required by slowapi's limiter key function; `payload`
    # carries the actual JSON body.
    if not payload.documents:
        return RerankResponse(
            query=payload.query,
            results=[],
            model_used=current_model_name or payload.model,
            total_processed=0,
        )

    if len(payload.documents) > settings.max_documents_per_request:
        raise HTTPException(
            status_code=400,
            detail=f"Too many documents. Max: {settings.max_documents_per_request}",
        )

    _load_model(payload.model)
    assert reranker_model is not None  # _load_model guarantees this or raised

    start_time = time.time()
    pairs = [[payload.query, str(doc.get("content", ""))] for doc in payload.documents]
    scores = reranker_model.predict(pairs)

    results: list[RerankResult] = []
    for doc, score in zip(payload.documents, scores):
        original = doc.get("score")
        combined: Optional[float] = None
        if payload.use_combined_score and original is not None:
            combined = payload.retrieval_weight * float(original) + payload.rerank_weight * float(score)
        results.append(
            RerankResult(
                id=str(doc.get("id", "unknown")),
                content=str(doc.get("content", "")),
                rerank_score=float(score),
                original_score=float(original) if original is not None else None,
                combined_score=combined,
            )
        )

    # Sort by combined score when available, else by rerank score.
    results.sort(
        key=lambda r: r.combined_score if r.combined_score is not None else r.rerank_score,
        reverse=True,
    )

    logger.info("Reranked {} documents in {:.3f}s", len(results), time.time() - start_time)

    return RerankResponse(
        query=payload.query,
        results=results[: payload.top_k],
        model_used=current_model_name or payload.model,
        total_processed=len(payload.documents),
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8001)
