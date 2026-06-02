"""Request/response schemas for the reranker service."""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class RerankRequest(BaseModel):
    # protected_namespaces=() so the `model` field doesn't collide with
    # Pydantic v2's reserved `model_` namespace.
    model_config = ConfigDict(protected_namespaces=())

    query: str
    documents: List[Dict[str, Any]]
    top_k: int = 10
    model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    use_combined_score: bool = True
    retrieval_weight: float = Field(default=0.4, ge=0.0, le=1.0)
    rerank_weight: float = Field(default=0.6, ge=0.0, le=1.0)


class RerankResult(BaseModel):
    id: str
    content: str
    rerank_score: float
    combined_score: Optional[float] = None
    original_score: Optional[float] = None


class RerankResponse(BaseModel):
    model_config = ConfigDict(protected_namespaces=())

    query: str
    results: List[RerankResult]
    model_used: str
    total_processed: int
