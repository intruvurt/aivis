"""Configuration for the AiVIS Reranker Service.

All settings are overridable via RERANKER_-prefixed environment variables, e.g.
RERANKER_DEFAULT_MODEL, RERANKER_MAX_DOCUMENTS_PER_REQUEST, RERANKER_RATE_LIMIT.
"""

from __future__ import annotations

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # ── Model ────────────────────────────────────────────────────────────────
    default_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    # Comma-separated allowlist of models callers may request. Accepting an
    # arbitrary HF model name from the request would let any caller trigger an
    # unbounded model download (disk/RAM abuse), so only these are permitted.
    allowed_models: str = (
        "cross-encoder/ms-marco-MiniLM-L-6-v2,"
        "cross-encoder/ms-marco-MiniLM-L-12-v2,"
        "BAAI/bge-reranker-base"
    )
    model_max_length: int = 512
    max_documents_per_request: int = 200

    # ── Auth ─────────────────────────────────────────────────────────────────
    # Shared secret matching the Node backend (sent as X-Internal-Key). Empty
    # disables the check (local dev only) — set it in every deployed env.
    internal_key: str = ""

    # ── CORS ─────────────────────────────────────────────────────────────────
    allowed_origins: str = "http://localhost:3001"

    # ── Rate limiting (slowapi) ───────────────────────────────────────────────
    rate_limit: str = "60/minute"

    # ── Runtime ──────────────────────────────────────────────────────────────
    env: str = "development"

    # protected_namespaces=() because several fields use the `model_` prefix,
    # which Pydantic v2 reserves by default and would otherwise warn/raise on.
    model_config = SettingsConfigDict(
        env_prefix="RERANKER_",
        protected_namespaces=(),
    )

    @property
    def allowed_model_set(self) -> set[str]:
        return {m.strip() for m in self.allowed_models.split(",") if m.strip()}

    @property
    def allowed_origin_list(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


settings = Settings()
