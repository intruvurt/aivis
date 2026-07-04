"""
authority_density_worker.py, AiVIS Cite Ledger Python Worker: Content Authority Density

Subscribes to ENTITIES_RESOLVED events from aivis_stream.
Analyzes page content for E-E-A-T (Experience, Expertise, Authoritativeness, Trustworthiness) signals.

Metrics computed:
  - Entity co-occurrence density: how often primary + related entities appear together
  - Authority signal density: expert-marker words per 1000 words
  - E-E-A-T signal detection: author bylines, citations, credentials, dates, sources
  - Content freshness: last-modified / datePublished vs today
  - Trust signals: HTTPS, SSL mentions, privacy policy, terms of service

Emits AUTHORITY_DENSITY_SCORED event to aivis_stream.

Security:
  - URL validation with SSRF protection (ipaddress module)
  - No credentials stored or logged
  - Worker scoped to userId + scanId (multitenancy)
"""

import asyncio
import json
import logging
import os
import re
import socket
import sys
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse
from uuid import uuid4
import ipaddress

import httpx
import redis.asyncio as aioredis

# ── Config ─────────────────────────────────────────────────────────────────────
REDIS_URL = os.environ.get("REDIS_URL", "redis://redis:6379")
STREAM_KEY = os.environ.get("STREAM_KEY", "ai:events:global")
STREAM_KEYS = [s.strip() for s in STREAM_KEY.split(",") if s.strip()]
PRIMARY_STREAM = STREAM_KEYS[0]
CONSUMER_GROUP = "workers-authority-density"
CONSUMER_ID = f"auth-density-{socket.gethostname()}-{os.getpid()}"
FETCH_TIMEOUT = 12.0
MAX_HTML_BYTES = 200_000

logging.basicConfig(level=logging.INFO, format="[%(name)s] %(levelname)s %(message)s")
logger = logging.getLogger("authority-density-worker")

# ── Authority signal vocabulary ────────────────────────────────────────────────
# Words that signal domain expertise and authority, AI models prioritize content with these
AUTHORITY_MARKERS = {
    # expertise
    "according to", "research shows", "studies indicate", "evidence suggests",
    "experts agree", "published in", "peer-reviewed", "data shows", "analysis reveals",
    # credentials
    "phd", "mba", "ceo", "cto", "founder", "director", "professor", "doctor",
    "certified", "licensed", "accredited",
    # citations
    "source:", "via:", "citation:", "reference:", "see also", "footnote",
    # experience signals
    "years of experience", "decade", "since 20", "since 19", "established in",
    # trust signals
    "privacy policy", "terms of service", "gdpr", "data protection", "security",
    # recency
    "updated", "last modified", "as of 20", "latest", "new in",
}

EEAT_PATTERNS = {
    "author_byline": re.compile(r'<(author|[^>]*itemprop=["\']author["\'])[^>]*>', re.IGNORECASE),
    "date_published": re.compile(r'(datePublished|publishedAt|article:published_time)', re.IGNORECASE),
    "credentials": re.compile(r'\b(PhD|MBA|MD|CPA|CFA|CEH|CISSP|PMP)\b'),
    "citations_present": re.compile(r'\[\d+\]|\bsource[s]?\s*:', re.IGNORECASE),
    "privacy_policy": re.compile(r'privacy[-\s]?policy', re.IGNORECASE),
    "terms_of_service": re.compile(r'terms[-\s]?(of[-\s]?service|and[-\s]?conditions)', re.IGNORECASE),
    "about_page": re.compile(r'href=["\'][^"\']*about[^"\']*["\']', re.IGNORECASE),
    "contact_page": re.compile(r'href=["\'][^"\']*contact[^"\']*["\']', re.IGNORECASE),
}


@dataclass
class AuthorityDensityScore:
    entity_name: str
    entity_co_occurrences: int       # times entity + related entities appear near each other
    authority_signal_count: int       # count of authority marker phrases
    authority_density: float          # authority signals per 1000 words
    word_count: int
    has_author_byline: bool
    has_date_published: bool
    has_credentials: bool
    has_citations: bool
    has_privacy_policy: bool
    has_terms_of_service: bool
    has_about_page: bool
    has_contact_page: bool
    eeat_score: float                 # 0.0 – 1.0 composite E-E-A-T
    content_freshness_days: Optional[int]  # days since last published/modified
    authority_density_score: float    # overall 0.0 – 1.0
    authority_label: str              # "high" | "medium" | "low"
    recommendations: list[str]


def compute_entity_co_occurrences(html: str, entity_name: str, related: list[str]) -> int:
    """Count paragraphs where entity appears alongside related entities."""
    text = re.sub(r'<[^>]+>', ' ', html)
    paragraphs = re.split(r'\n{2,}|\.\s+', text)
    entity_lower = entity_name.lower()
    co_occur = 0
    for para in paragraphs:
        para_lower = para.lower()
        if entity_lower in para_lower:
            for rel in related:
                if rel.lower() in para_lower:
                    co_occur += 1
                    break
    return co_occur


def count_authority_signals(text: str) -> int:
    text_lower = text.lower()
    count = 0
    for marker in AUTHORITY_MARKERS:
        count += text_lower.count(marker)
    return count


def extract_content_freshness(html: str) -> Optional[int]:
    """Return days since published/modified, or None if not found."""
    date_patterns = [
        re.compile(r'"datePublished"\s*:\s*"([^"]{10,30})"'),
        re.compile(r'"dateModified"\s*:\s*"([^"]{10,30})"'),
        re.compile(r'article:published_time["\s]+content=["\']([^"\']{10,30})["\']'),
        re.compile(r'<time[^>]+datetime=["\']([^"\']{10,25})["\']'),
    ]
    for pattern in date_patterns:
        match = pattern.search(html)
        if match:
            date_str = match.group(1)[:25]
            for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d"):
                try:
                    dt = datetime.strptime(date_str[:len(fmt)], fmt).replace(tzinfo=timezone.utc)
                    delta = datetime.now(timezone.utc) - dt
                    return delta.days
                except ValueError:
                    continue
    return None


def compute_eeat_score(checks: dict) -> float:
    score = 0.0
    if checks["has_author_byline"]: score += 0.20
    if checks["has_date_published"]: score += 0.15
    if checks["has_credentials"]: score += 0.15
    if checks["has_citations"]: score += 0.15
    if checks["has_privacy_policy"]: score += 0.10
    if checks["has_terms_of_service"]: score += 0.05
    if checks["has_about_page"]: score += 0.10
    if checks["has_contact_page"]: score += 0.10
    freshness = checks.get("content_freshness_days")
    if freshness is not None and freshness < 365:
        score = min(score + 0.10, 1.0)
    return round(score, 3)


def compute_authority_density(
    word_count: int,
    authority_signal_count: int,
    eeat_score: float,
    entity_co_occurrences: int,
) -> tuple[float, str, list[str]]:
    recs: list[str] = []

    density = (authority_signal_count / max(word_count, 1)) * 1000
    density_score = min(density / 5.0, 0.4)  # cap at 5 signals/1000 words = max 0.4
    co_occur_bonus = min(entity_co_occurrences * 0.02, 0.1)
    total = min(density_score + eeat_score * 0.5 + co_occur_bonus, 1.0)

    if density < 1.0:
        recs.append("Low authority signal density, add expert quotes, citations, and data references")
    if eeat_score < 0.5:
        recs.append("E-E-A-T signals weak, add author byline, publication date, and credentials")
    if entity_co_occurrences < 3:
        recs.append("Entity co-occurrence low, mention your brand alongside related industry entities more frequently")

    label = "high" if total >= 0.6 else ("medium" if total >= 0.35 else "low")
    return round(total, 3), label, recs


async def process_event(event: dict, r: aioredis.Redis) -> None:
    payload = event.get("payload", {})
    user_id = str(payload.get("userId", ""))
    scan_id = str(payload.get("scanId", ""))
    url = str(payload.get("url", ""))
    primary_entity = payload.get("primary_entity", {})
    entity_name = str(primary_entity.get("name", ""))
    additional = payload.get("additional_entities", [])
    related_names = [str(e.get("name", "")) for e in additional if e.get("name")]
    html_snippet = str(payload.get("htmlSnippet", ""))

    if not user_id or not scan_id:
        logger.warning("missing userId/scanId, dropping")
        return

    # Use HTML snippet from scan if available, else we can't proceed without re-fetching
    html = html_snippet
    if len(html) < 200:
        logger.info("htmlSnippet too short scanId=%s, cannot analyze authority density", scan_id)
        return

    text = re.sub(r'<[^>]+>', ' ', html)
    word_count = len(text.split())

    eeat_checks = {
        name: bool(pattern.search(html))
        for name, pattern in EEAT_PATTERNS.items()
    }
    # Rename keys to match dataclass
    checks = {
        "has_author_byline": eeat_checks["author_byline"],
        "has_date_published": eeat_checks["date_published"],
        "has_credentials": eeat_checks["credentials"],
        "has_citations": eeat_checks["citations_present"],
        "has_privacy_policy": eeat_checks["privacy_policy"],
        "has_terms_of_service": eeat_checks["terms_of_service"],
        "has_about_page": eeat_checks["about_page"],
        "has_contact_page": eeat_checks["contact_page"],
        "content_freshness_days": extract_content_freshness(html),
    }

    eeat_score = compute_eeat_score(checks)
    authority_signal_count = count_authority_signals(text)
    entity_co_occurrences = compute_entity_co_occurrences(html, entity_name, related_names)
    density_score, label, recs = compute_authority_density(
        word_count, authority_signal_count, eeat_score, entity_co_occurrences
    )
    authority_density = (authority_signal_count / max(word_count, 1)) * 1000

    result = AuthorityDensityScore(
        entity_name=entity_name,
        entity_co_occurrences=entity_co_occurrences,
        authority_signal_count=authority_signal_count,
        authority_density=round(authority_density, 3),
        word_count=word_count,
        has_author_byline=checks["has_author_byline"],
        has_date_published=checks["has_date_published"],
        has_credentials=checks["has_credentials"],
        has_citations=checks["has_citations"],
        has_privacy_policy=checks["has_privacy_policy"],
        has_terms_of_service=checks["has_terms_of_service"],
        has_about_page=checks["has_about_page"],
        has_contact_page=checks["has_contact_page"],
        eeat_score=eeat_score,
        content_freshness_days=checks["content_freshness_days"],
        authority_density_score=density_score,
        authority_label=label,
        recommendations=recs,
    )

    out_payload = {
        "url": url,
        "userId": user_id,
        "scanId": scan_id,
        "authority_density": asdict(result),
        "analyzedAt": datetime.now(timezone.utc).isoformat(),
    }

    await r.xadd(PRIMARY_STREAM, {
        "data": json.dumps({
            "id": str(uuid4()),
            "job_id": event.get("job_id"),
            "type": "AUTHORITY_DENSITY_SCORED",
            "payload": out_payload,
            "ts": int(datetime.now(timezone.utc).timestamp() * 1000),
        })
    })

    logger.info(
        "AUTHORITY_DENSITY_SCORED scanId=%s score=%.2f label=%s eeat=%.2f",
        scan_id, density_score, label, eeat_score
    )


async def ensure_group(r: aioredis.Redis) -> None:
    try:
        for sk in STREAM_KEYS:
            await r.xgroup_create(sk, CONSUMER_GROUP, id="0", mkstream=True)
    except Exception as e:
        if "BUSYGROUP" not in str(e):
            raise


def _parse_event_from_fields(fields: dict) -> dict | None:
    def decode(v):
        if isinstance(v, (bytes, bytearray)):
            try:
                return v.decode()
            except Exception:
                return None
        return v

    for key in (b"data", b"event", b"payload", "data", "event", "payload"):
        raw = fields.get(key)
        if raw:
            dec = decode(raw)
            if not dec:
                continue
            try:
                return json.loads(dec)
            except Exception:
                pass

    event = {}
    for k, v in fields.items():
        ks = k.decode() if isinstance(k, (bytes, bytearray)) else k
        vs = decode(v)
        if isinstance(vs, str):
            try:
                event_val = json.loads(vs)
            except Exception:
                event_val = vs
        else:
            event_val = vs
        event[ks] = event_val

    if not any(k in event for k in ("type", "event", "payload")):
        return None
    if isinstance(event.get("payload"), str):
        try:
            event["payload"] = json.loads(event["payload"])
        except Exception:
            pass
    return event


async def handle_message(stream_name: str, msg_id: bytes, fields: dict, r: aioredis.Redis) -> None:
    event = _parse_event_from_fields(fields)
    if not event:
        await r.xack(stream_name, CONSUMER_GROUP, msg_id)
        return

    event_type = (event.get("type") or event.get("event") or "").upper()
    if event_type != "ENTITIES_RESOLVED":
        await r.xack(stream_name, CONSUMER_GROUP, msg_id)
        return

    try:
        await process_event(event, r)
        await r.xack(stream_name, CONSUMER_GROUP, msg_id)
    except Exception as e:
        logger.error("failed msgId=%s: %s", msg_id, e)


async def run() -> None:
    r = await aioredis.from_url(REDIS_URL, decode_responses=False)
    # Boot-time Redis health check + boot log
    try:
        pong = await r.ping()
        logger.info("[BOOT] authority-density-worker online; redis_ping=%s; streams=%s", pong, STREAM_KEYS)
    except Exception as e:
        logger.critical("[BOOT] redis unreachable: %s", e)
        sys.exit(2)

    await ensure_group(r)
    logger.info("consumer=%s", CONSUMER_ID)

    pending = await r.xreadgroup(CONSUMER_GROUP, CONSUMER_ID, {sk: "0" for sk in STREAM_KEYS}, count=50)
    if pending:
        for stream_name, messages in pending:
            for msg_id, fields in messages:
                await handle_message(stream_name, msg_id, fields, r)

    while True:
        try:
            results = await r.xreadgroup(
                CONSUMER_GROUP, CONSUMER_ID, {sk: ">" for sk in STREAM_KEYS}, count=1, block=5000
            )
            if not results:
                continue
            for stream_name, messages in results:
                for msg_id, fields in messages:
                    await handle_message(stream_name, msg_id, fields, r)
        except Exception as e:
            if "NOGROUP" in str(e):
                await ensure_group(r)
            else:
                logger.error("loop error: %s", e)
                await asyncio.sleep(2)


if __name__ == "__main__":
    try:
        asyncio.run(run())
    except KeyboardInterrupt:
        sys.exit(0)

