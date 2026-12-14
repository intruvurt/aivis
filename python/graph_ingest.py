"""Graph ingestion endpoint for AiVIS Cite Ledger knowledge layer.

Receives raw HTML/text from the Node orchestrator and returns:
- Semantic chunks with embeddings
- Resolved entity candidates (by name, not UUID, Node owns DB writes)
- Extracted claims per chunk (SPO triples with weights)

Node side handles all DB writes (entities, claims, clusters, edges).
This layer handles only compute: parsing → chunking → embedding → extraction.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
from typing import Any

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field

logger = logging.getLogger("aivis.graph_ingest")

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

OPENAI_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_EMBEDDING_MODEL = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")
OPENAI_BASE_URL = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
EMBEDDING_DIM = 768  # matches schema (text-embedding-3-small supports truncation)

# OpenRouter, used for all LLM inference calls (matching the rest of the stack)
# and for embeddings (openai/text-embedding-3-small) unless OpenRouter is not
# configured or PREFER_DIRECT_AI_KEYS=true.
OPENROUTER_KEY = os.getenv("OPENROUTER_API_KEY", os.getenv("OPEN_ROUTER_API_KEY", ""))
OPENROUTER_EMBEDDINGS_URL = "https://openrouter.ai/api/v1/embeddings"
OPENROUTER_EMBEDDING_MODEL = os.getenv("OPENROUTER_EMBEDDING_MODEL", "openai/text-embedding-3-small")
_PREFER_DIRECT = os.getenv("PREFER_DIRECT_AI_KEYS", "").lower() == "true"
if OPENROUTER_KEY and not _PREFER_DIRECT:
    EMBED_URL, EMBED_KEY, EMBED_MODEL = OPENROUTER_EMBEDDINGS_URL, OPENROUTER_KEY, OPENROUTER_EMBEDDING_MODEL
elif OPENAI_KEY:
    EMBED_URL, EMBED_KEY, EMBED_MODEL = f"{OPENAI_BASE_URL}/embeddings", OPENAI_KEY, OPENAI_EMBEDDING_MODEL
else:
    EMBED_URL, EMBED_KEY, EMBED_MODEL = "", "", "hash-fallback"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
# Model for claim validation. Use OpenRouter namespaced format, e.g. "openai/gpt-4o-mini".
OPENROUTER_VALIDATION_MODEL = os.getenv("OPENROUTER_VALIDATION_MODEL", "openai/gpt-4o-mini")

CHUNK_SIZE_WORDS = 120
CHUNK_OVERLAP_WORDS = 20

# Predicates to attempt extraction for (extensible)
EXTRACTABLE_PREDICATES: list[tuple[str, str]] = [
    # (predicate_key, description_for_prompt)
    ("type", "what type/category of thing is this"),
    ("description", "a short description of the subject"),
    ("foundedYear", "year the entity was founded or established"),
    ("headquarters", "city or country where the entity is based"),
    ("founderName", "name of the person who founded it"),
    ("ceoName", "current CEO or leader"),
    ("primaryProduct", "main product or service offered"),
]

# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------


class CiteLedgerRow(BaseModel):
    id: str
    scan_id: str
    query_id: str | None = None
    source_id: str | None = None
    source_type: str | None = None
    position: int | None = None
    mentioned: bool | None = None
    cited: bool | None = None
    context: str | None = None
    sentiment: str | None = None
    confidence: float | None = None
    model: str | None = None
    raw_evidence: str
    extracted_signal: dict[str, Any] | str | None = None
    evidence_hash: str
    ledger_hash: str | None = None
    created_at: str | None = None


class IngestRequest(BaseModel):
    scan_id: str
    url: str = ""
    html: str = ""
    text: str = ""
    cite_rows: list[CiteLedgerRow] = Field(default_factory=list)
    model_name: str = "graph-ingest-v1"
    internal_key: str | None = None


class ExtractedEntity(BaseModel):
    name: str
    type: str  # org | person | product | concept
    embedding: list[float]
    source_chunk_index: int = 0
    cite_ledger_id: str | None = None


class ExtractedClaim(BaseModel):
    subject_name: str        # entity name (Node resolves to UUID)
    predicate: str
    object_value: str
    confidence: float        # 0.0 – 1.0
    source_url: str
    chunk_index: int = 0
    cite_ledger_id: str | None = None
    extraction_method: str
    prompt_hash: str
    validated: bool = False          # True if confirmed by LLM validation pass
    subject_inferred: bool = False   # True if subject type didn't match predicate's preferred type


class ExtractedMention(BaseModel):
    entity_name: str
    entity_type: str = "concept"
    cite_ledger_id: str
    claim_text: str


class IngestionChunk(BaseModel):
    index: int
    text: str
    embedding: list[float]


class IngestResponse(BaseModel):
    scan_id: str
    chunks: list[IngestionChunk]
    entities: list[ExtractedEntity]
    claims: list[ExtractedClaim]
    mentions: list[ExtractedMention] = Field(default_factory=list)
    model_used: str
    total_chunks: int
    total_entities: int
    total_claims: int


# ---------------------------------------------------------------------------
# Embedding helpers
# ---------------------------------------------------------------------------


async def _embed_texts(texts: list[str]) -> list[list[float]]:
    """Call the embeddings API (OpenRouter or OpenAI). Falls back to deterministic hash-based vectors."""
    if not EMBED_KEY:
        return [_hash_embed(t) for t in texts]

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                EMBED_URL,
                headers={"Authorization": f"Bearer {EMBED_KEY}"},
                json={"model": EMBED_MODEL, "input": texts, "dimensions": EMBEDDING_DIM},
            )
        if resp.status_code != 200:
            logger.warning("Embedding API error %s, using fallback", resp.status_code)
            return [_hash_embed(t) for t in texts]

        data = resp.json()["data"]
        # API returns them in order
        return [item["embedding"] for item in sorted(data, key=lambda x: x["index"])]
    except Exception as exc:
        logger.warning("Embedding request failed: %s, using fallback", exc)
        return [_hash_embed(t) for t in texts]


def _hash_embed(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Deterministic hash-based embedding (zero-cost fallback)."""
    tokens = re.sub(r"[^a-z0-9 ]", "", text.lower()).split()
    vec = [0.0] * dim
    if not tokens:
        return vec
    for token in tokens:
        digest = hashlib.sha256(token.encode()).digest()
        for i, byte in enumerate(digest):
            bucket = byte % dim
            sign = 1 if digest[(i + 11) % len(digest)] % 2 == 0 else -1
            vec[bucket] += sign * (byte / 255.0 + 0.1)
    norm = sum(v * v for v in vec) ** 0.5
    if norm < 1e-9:
        return vec
    return [round(v / norm, 6) for v in vec]


# ---------------------------------------------------------------------------
# Text utilities
# ---------------------------------------------------------------------------


def _extract_text(html: str, text: str) -> str:
    """Return clean text, prefer provided text, fall back to HTML strip."""
    if text.strip():
        return re.sub(r"\s+", " ", text).strip()
    # Lightweight HTML strip (no BeautifulSoup dependency here)
    stripped = re.sub(r"<(script|style|noscript)[^>]*>.*?</\1>", "", html, flags=re.DOTALL | re.IGNORECASE)
    stripped = re.sub(r"<[^>]+>", " ", stripped)
    stripped = re.sub(r"&[a-z]+;", " ", stripped)
    return re.sub(r"\s+", " ", stripped).strip()


def _chunk_text(text: str) -> list[str]:
    """Split text into overlapping word-based chunks."""
    words = text.split()
    if not words:
        return []
    chunks: list[str] = []
    i = 0
    while i < len(words):
        chunk_words = words[i : i + CHUNK_SIZE_WORDS]
        chunks.append(" ".join(chunk_words))
        if i + CHUNK_SIZE_WORDS >= len(words):
            break
        i += CHUNK_SIZE_WORDS - CHUNK_OVERLAP_WORDS
    return chunks


# ---------------------------------------------------------------------------
# NLP entity + claim extraction (regex heuristics, no LLM dependency)
# Uses spaCy if available, degrades gracefully without it.
# ---------------------------------------------------------------------------

_ENTITY_TYPE_MAP = {
    "ORG": "org",
    "PERSON": "person",
    "PRODUCT": "product",
    "GPE": "concept",
    "LOC": "concept",
    "EVENT": "concept",
    "WORK_OF_ART": "concept",
    "TECH": "product",
}

_PREDICATE_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    # (predicate, description, pattern)
    # Note: patterns ordered roughly by specificity (most specific first)
    ("foundedYear",   "founded in",   re.compile(r"founded(?:\s+in)?\s+(\d{4})", re.IGNORECASE)),
    ("founderName",   "founded by",   re.compile(r"founded by\s+([A-Z][a-z]+ [A-Z][a-z]+)", re.IGNORECASE)),
    ("ceoName",       "ceo is",       re.compile(r"(?:ceo|chief executive)[:\s]+([A-Z][a-z]+ [A-Z][a-z]+)", re.IGNORECASE)),
    ("headquarters",  "based in",     re.compile(r"(?:based|headquartered|located)\s+in\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)", re.IGNORECASE)),
    ("employeeCount", "employees",    re.compile(r"(\d[\d,]+)\s+employees", re.IGNORECASE)),
    # Broad catch-all, kept last; lowest base confidence
    ("type",          "is a",         re.compile(r"\bis\b.*?\b(platform|tool|engine|system|service|startup|company|framework|api)\b", re.IGNORECASE)),
]

# ---------------------------------------------------------------------------
# Predicate metadata: subject-type affinity + base confidence
# ---------------------------------------------------------------------------

# Predicates where the subject of the triple should be an ORG entity.
# For founderName/ceoName the *object* is the person; the org is still the subject.
_ORG_SUBJECT_PREDICATES: frozenset[str] = frozenset({
    "foundedYear", "headquarters", "type", "founderName",
    "ceoName", "employeeCount", "primaryProduct",
})

# Per-predicate base confidence reflecting pattern specificity.
# Lower = broader pattern = higher false-positive risk.
_PREDICATE_BASE_CONFIDENCE: dict[str, float] = {
    "foundedYear":   0.82,  # very specific: numeric year after "founded in"
    "founderName":   0.80,  # specific: "founded by Firstname Lastname"
    "ceoName":       0.78,  # specific: "CEO: Firstname Lastname"
    "headquarters":  0.72,  # somewhat specific: based/headquartered in City
    "employeeCount": 0.70,  # numeric: N,NNN employees
    "type":          0.50,  # broad: catches many false positives
}
_DEFAULT_BASE_CONFIDENCE = 0.55  # fallback for predicates not in the dict


def _select_subject_for_predicate(
    predicate: str,
    chunk_entities: list[ExtractedEntity],
) -> tuple[str, bool]:
    """
    Return (subject_name, subject_inferred).

    subject_inferred=True means we could not find an entity of the preferred
    type and fell back to the first available entity, the triple's subject
    assignment is uncertain.

    Returns ("unknown", True) only when the chunk has no entities at all;
    callers should skip the claim in that case.
    """
    if not chunk_entities:
        return "unknown", True

    if predicate in _ORG_SUBJECT_PREDICATES:
        # Prefer the first org-type entity as subject
        for ent in chunk_entities:
            if ent.type == "org":
                return ent.name, False
        # No org found, use first entity of any type, flag as inferred
        return chunk_entities[0].name, True

    # For predicates not in the ORG set use first entity (still flagged as inferred
    # because we have no strong prior for what type the subject should be)
    return chunk_entities[0].name, True


def _extract_entities_from_chunk(
    chunk: str,
    chunk_index: int,
    embedding: list[float],
) -> list[ExtractedEntity]:
    """Extract named entities from a chunk using spaCy (or regex fallback)."""
    results: list[ExtractedEntity] = []
    try:
        import spacy  # noqa: PLC0415

        nlp = _get_spacy_model()
        if nlp:
            doc = nlp(chunk[:5000])  # cap length
            seen: set[str] = set()
            for ent in doc.ents:
                name = ent.text.strip()
                if len(name) < 2 or name.lower() in seen:
                    continue
                seen.add(name.lower())
                entity_type = _ENTITY_TYPE_MAP.get(ent.label_, "concept")
                results.append(
                    ExtractedEntity(
                        name=name,
                        type=entity_type,
                        embedding=embedding,  # reuse chunk embedding as proxy
                        source_chunk_index=chunk_index,
                    )
                )
    except Exception:
        # Regex fallback: capitalize-word pairs likely to be proper nouns
        for match in re.finditer(r"\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})\b", chunk):
            name = match.group(1).strip()
            if len(name) < 3:
                continue
            results.append(
                ExtractedEntity(
                    name=name,
                    type="concept",
                    embedding=embedding,
                    source_chunk_index=chunk_index,
                )
            )
    return results[:20]  # cap per chunk


_spacy_model: Any = None


def _get_spacy_model() -> Any:
    global _spacy_model
    if _spacy_model is None:
        try:
            import spacy  # noqa: PLC0415

            try:
                _spacy_model = spacy.load("en_core_web_sm")
            except OSError:
                from spacy.cli import download  # noqa: PLC0415

                download("en_core_web_sm")
                _spacy_model = spacy.load("en_core_web_sm")
        except Exception:
            _spacy_model = False  # mark as unavailable
    return _spacy_model if _spacy_model is not False else None


def _extract_claims_from_chunk(
    chunk: str,
    chunk_index: int,
    source_url: str,
    entities: list[ExtractedEntity],
    model_name: str,
) -> list[ExtractedClaim]:
    """
    Extract candidate SPO claims from a chunk using regex patterns.

    Subject selection is predicate-aware: predicates with ORG semantics
    (foundedYear, headquarters, ceoName, …) prefer the first org-type entity
    in the chunk rather than blindly using the first entity of any type.

    Returned claims are *candidates*, call _validate_claims_with_llm() to
    confirm/reject each triple before writing to the knowledge graph.
    """
    claims: list[ExtractedClaim] = []
    chunk_entities = [e for e in entities if e.source_chunk_index == chunk_index]

    for predicate, _desc, pattern in _PREDICATE_PATTERNS:
        match = pattern.search(chunk)
        if not match:
            continue
        object_value = match.group(1).strip()
        if not object_value:
            continue

        subject_name, subject_inferred = _select_subject_for_predicate(predicate, chunk_entities)
        # Skip claims with no plausible subject, persisting them would corrupt the graph
        if subject_name == "unknown":
            logger.debug(
                "[graph_ingest] Skipping claim %s→%s: no entities in chunk %d",
                predicate, object_value, chunk_index,
            )
            continue

        base_confidence = _PREDICATE_BASE_CONFIDENCE.get(predicate, _DEFAULT_BASE_CONFIDENCE)
        prompt_input = f"{predicate}:{chunk[:200]}"
        prompt_hash = hashlib.sha256(prompt_input.encode()).hexdigest()[:16]

        claims.append(
            ExtractedClaim(
                subject_name=subject_name,
                predicate=predicate,
                object_value=object_value,
                confidence=base_confidence,
                source_url=source_url,
                chunk_index=chunk_index,
                extraction_method="regex-candidate",
                prompt_hash=prompt_hash,
                validated=False,
                subject_inferred=subject_inferred,
            )
        )

    return claims


async def _validate_claims_with_llm(
    claims: list[ExtractedClaim],
    url: str,
    chunks: list[IngestionChunk],
) -> list[ExtractedClaim]:
    """
    Validate regex-extracted SPO claims using an LLM.

    Sends a single batched prompt containing each candidate triple and its
    source chunk text. The LLM confirms or rejects each triple.

    - Accepted: confidence updated to LLM value; extraction_method → "regex+llm-validated".
    - Rejected: claim dropped from results.
    - LLM unavailable / error: claims retained at base_confidence × 0.60,
      extraction_method → "regex-unvalidated". These are below the legacy
      0.65 threshold, signalling lower trust to downstream consumers.
    """
    if not claims:
        return claims

    def _downgrade(c: ExtractedClaim) -> ExtractedClaim:
        return c.model_copy(update={
            "confidence": round(c.confidence * 0.60, 4),
            "extraction_method": "regex-unvalidated",
            "validated": False,
        })

    if not OPENROUTER_KEY:
        return [_downgrade(c) for c in claims]

    chunk_text_map: dict[int, str] = {c.index: c.text for c in chunks}

    claim_items = [
        {
            "index": i,
            "subject": c.subject_name,
            "predicate": c.predicate,
            "object": c.object_value,
            "context": chunk_text_map.get(c.chunk_index, "")[:300],
        }
        for i, c in enumerate(claims)
    ]

    system_prompt = (
        "You are a fact-extraction validator for a knowledge graph pipeline. "
        "For each item, assess whether the chunk context actually supports the "
        "subject → predicate → object triple. "
        "Reply with a JSON object only: {\"results\": [{\"index\": <int>, "
        "\"accept\": <bool>, \"confidence\": <0.0-1.0>}, ...]}. "
        "Be conservative: reject if the triple is ambiguous, misattributed, or not clearly stated."
    )
    user_prompt = "Validate these triples:\n" + json.dumps(claim_items, ensure_ascii=False)

    try:
        async with httpx.AsyncClient(timeout=20) as client:
            resp = await client.post(
                OPENROUTER_URL,
                headers={
                    "Authorization": f"Bearer {OPENROUTER_KEY}",
                    "Content-Type": "application/json",
                    "HTTP-Referer": "https://aivis.biz",
                    "X-Title": "AiVIS Cite Ledger Graph Ingest",
                },
                json={
                    "model": OPENROUTER_VALIDATION_MODEL,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user",   "content": user_prompt},
                    ],
                    "temperature": 0,
                    "max_tokens": 512,
                    "response_format": {"type": "json_object"},
                },
            )

        if resp.status_code != 200:
            logger.warning(
                "[graph_ingest] OpenRouter validation HTTP %s for %s, keeping claims at reduced confidence",
                resp.status_code, url,
            )
            return [_downgrade(c) for c in claims]

        # Check for OpenRouter-level error envelope (can arrive with HTTP 200)
        body = resp.json()
        if body.get("error"):
            err_msg = body["error"] if isinstance(body["error"], str) else body["error"].get("message", json.dumps(body["error"]))
            raise ValueError(f"OpenRouter error envelope: {err_msg}")
        choice = body["choices"][0]
        if choice.get("finish_reason") is None:
            raise ValueError("OpenRouter: generation interrupted (finish_reason=null)")
        content = choice["message"]["content"]
        parsed = json.loads(content)
        # Unwrap common envelope shapes: {"results": [...]} or bare [...]
        if isinstance(parsed, dict):
            parsed = parsed.get("results", parsed.get("validations", []))
        if not isinstance(parsed, list):
            raise ValueError(f"unexpected LLM response shape: {type(parsed)}")

        accept_map: dict[int, dict] = {
            int(item["index"]): item
            for item in parsed
            if isinstance(item, dict) and "index" in item
        }

        validated: list[ExtractedClaim] = []
        for i, claim in enumerate(claims):
            decision = accept_map.get(i)
            if decision is None:
                # No decision returned, keep at reduced confidence
                validated.append(_downgrade(claim))
                continue
            if not decision.get("accept", False):
                logger.debug(
                    "[graph_ingest] LLM rejected triple: %s → %s → %s",
                    claim.subject_name, claim.predicate, claim.object_value,
                )
                continue
            llm_conf = decision.get("confidence")
            final_conf = float(llm_conf) if isinstance(llm_conf, (int, float)) else claim.confidence
            validated.append(claim.model_copy(update={
                "confidence": round(max(0.0, min(1.0, final_conf)), 4),
                "extraction_method": "regex+llm-validated",
                "validated": True,
            }))

        logger.info(
            "[graph_ingest] OpenRouter validation: %d/%d claims accepted for %s",
            len(validated), len(claims), url,
        )
        return validated

    except Exception as exc:
        logger.warning(
            "[graph_ingest] OpenRouter validation failed (%s), keeping claims at reduced confidence", exc,
        )
        return [_downgrade(c) for c in claims]




def _cite_row_text(row: CiteLedgerRow) -> str:
    parts = [row.raw_evidence or "", row.context or ""]
    signal = row.extracted_signal
    if isinstance(signal, dict):
        parts.extend(str(v) for v in signal.values() if isinstance(v, (str, int, float, bool)))
    elif isinstance(signal, str):
        parts.append(signal)
    return "\n".join(part for part in parts if str(part).strip())


def _assign_cite_ids_to_entities(
    entities: list[ExtractedEntity],
    chunks: list[IngestionChunk],
    chunk_cite_ids: dict[int, str],
) -> list[ExtractedEntity]:
    if not chunk_cite_ids:
        return entities
    assigned: list[ExtractedEntity] = []
    for ent in entities:
        cite_id = chunk_cite_ids.get(ent.source_chunk_index)
        if cite_id:
            assigned.append(ent.model_copy(update={"cite_ledger_id": cite_id}))
    return assigned


def _assign_cite_ids_to_claims(
    claims: list[ExtractedClaim],
    chunk_cite_ids: dict[int, str],
) -> list[ExtractedClaim]:
    if not chunk_cite_ids:
        return claims
    assigned: list[ExtractedClaim] = []
    for claim in claims:
        cite_id = chunk_cite_ids.get(claim.chunk_index)
        if cite_id:
            assigned.append(claim.model_copy(update={"cite_ledger_id": cite_id}))
    return assigned


def _build_mentions(
    entities: list[ExtractedEntity],
    claims: list[ExtractedClaim],
) -> list[ExtractedMention]:
    mentions_by_key: dict[tuple[str, str, str], ExtractedMention] = {}

    for ent in entities:
        if not ent.cite_ledger_id:
            continue
        claim_text = f"Entity mention: {ent.name}"
        mentions_by_key[(ent.cite_ledger_id, ent.name.lower(), claim_text)] = ExtractedMention(
            entity_name=ent.name,
            entity_type=ent.type,
            cite_ledger_id=ent.cite_ledger_id,
            claim_text=claim_text,
        )

    entity_type_by_name = {ent.name.lower(): ent.type for ent in entities}
    for claim in claims:
        if not claim.cite_ledger_id:
            continue
        claim_text = f"{claim.subject_name} {claim.predicate} {claim.object_value}"
        mentions_by_key[(claim.cite_ledger_id, claim.subject_name.lower(), claim_text)] = ExtractedMention(
            entity_name=claim.subject_name,
            entity_type=entity_type_by_name.get(claim.subject_name.lower(), "concept"),
            cite_ledger_id=claim.cite_ledger_id,
            claim_text=claim_text,
        )

    return list(mentions_by_key.values())

# ---------------------------------------------------------------------------
# Main ingest handler, called from app.py router
# ---------------------------------------------------------------------------


async def handle_ingest(req: IngestRequest) -> IngestResponse:
    """Full ingestion pipeline: text → chunks → embeddings → entities → claims."""
    # 1. Extract + clean text from canonical citation_ledger rows.
    if req.cite_rows:
        clean_text = "\n\n".join(_cite_row_text(row) for row in req.cite_rows).strip()
    else:
        clean_text = _extract_text(req.html, req.text)
    if not clean_text:
        raise HTTPException(status_code=422, detail="No extractable text in request")

    # 2. Chunk. When cite rows are provided, preserve one chunk per row so every
    # mention can be linked back to the exact citation_ledger.id.
    raw_chunks = [_cite_row_text(row) for row in req.cite_rows] if req.cite_rows else _chunk_text(clean_text)
    if not raw_chunks:
        raise HTTPException(status_code=422, detail="Text produced no chunks")

    # 3. Embed all chunks in a single API call
    embeddings = await _embed_texts(raw_chunks)

    chunks = [
        IngestionChunk(index=i, text=t, embedding=embeddings[i])
        for i, t in enumerate(raw_chunks)
    ]
    chunk_cite_ids = {i: row.id for i, row in enumerate(req.cite_rows)}

    # 4. Entity extraction per chunk
    all_entities: list[ExtractedEntity] = []
    seen_names: set[str] = set()
    for chunk in chunks:
        for ent in _extract_entities_from_chunk(chunk.text, chunk.index, chunk.embedding):
            key = ent.name.lower()
            if key not in seen_names:
                seen_names.add(key)
                all_entities.append(ent)

    # 5. Claim extraction per chunk (regex candidates only)
    all_claims: list[ExtractedClaim] = []
    for chunk in chunks:
        all_claims.extend(
            _extract_claims_from_chunk(
                chunk.text,
                chunk.index,
                req.url,
                all_entities,
                req.model_name,
            )
        )

    # 6. LLM validation, confirm/reject each regex-extracted candidate triple.
    # Accepted claims get extraction_method="regex+llm-validated" and updated confidence.
    # Rejected claims are dropped. If LLM is unavailable, all claims are retained
    # at reduced confidence (base × 0.60) with extraction_method="regex-unvalidated".
    all_claims = await _validate_claims_with_llm(all_claims, req.url, chunks)
    all_entities = _assign_cite_ids_to_entities(all_entities, chunks, chunk_cite_ids)
    all_claims = _assign_cite_ids_to_claims(all_claims, chunk_cite_ids)
    mentions = _build_mentions(all_entities, all_claims)

    model_used = (
        EMBED_MODEL if EMBED_KEY else "hash-fallback"
    )

    return IngestResponse(
        scan_id=req.scan_id,
        chunks=chunks,
        entities=all_entities,
        claims=all_claims,
        mentions=mentions,
        model_used=model_used,
        total_chunks=len(chunks),
        total_entities=len(all_entities),
        total_claims=len(all_claims),
    )

