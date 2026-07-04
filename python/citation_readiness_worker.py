"""
citation_readiness_worker.py, AiVIS Cite Ledger Python Worker: Citation Readiness Analysis

Subscribes to Redis Stream SCAN_DONE events.
Performs deep citation readiness analysis on page HTML:
  - JSON-LD schema validation (FAQPage, DefinedTerm, Organization, SoftwareApplication)
  - llms.txt presence and directive parsing
  - robots.txt AI crawler access (GPTBot, ClaudeBot, PerplexityBot, Google-Extended)
  - Article markup presence (<article>, <main>, structured headings)
  - AI-extractability check (no JS-gate-only content)
  - Citation signal density (schema types per 1000 words)

Emits CITATION_READINESS_SCORED event back to aivis_stream.

Security:
  - URL validated via urllib.parse + ipaddress module (SSRF prevention)
  - No API keys embedded in code, all from environment
  - HTML content capped at 200KB for processing
  - Redis consumer group for reliable delivery
"""

import asyncio
import hashlib
import ipaddress
import json
import logging
import os
import re
import socket
import sys
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse, urljoin
from uuid import uuid4

import httpx
import redis.asyncio as aioredis

# ── Config ─────────────────────────────────────────────────────────────────────
REDIS_URL = os.environ.get("REDIS_URL", "redis://redis:6379")
STREAM_KEY = os.environ.get("STREAM_KEY", "ai:events:global")
STREAM_KEYS = [s.strip() for s in STREAM_KEY.split(",") if s.strip()]
PRIMARY_STREAM = STREAM_KEYS[0]
CONSUMER_GROUP = "workers-citation-readiness"
CONSUMER_ID = f"cit-ready-{socket.gethostname()}-{os.getpid()}"
FETCH_TIMEOUT = 12.0
MAX_HTML_BYTES = 200_000
LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO")

logging.basicConfig(
    level=getattr(logging, LOG_LEVEL, logging.INFO),
    format="[%(name)s] %(levelname)s %(message)s",
)
logger = logging.getLogger("citation-readiness-worker")

# ── URL Security ───────────────────────────────────────────────────────────────
PRIVATE_NETWORKS = [
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
    ipaddress.ip_network("100.64.0.0/10"),  # CGNAT
]


def validate_url(url: str) -> tuple[bool, str]:
    """Validate URL is HTTPS and resolves to a public IP. Returns (is_safe, reason)."""
    if not url or len(url) > 2048:
        return False, "url_too_long_or_empty"

    try:
        parsed = urlparse(url)
    except Exception:
        return False, "parse_error"

    if parsed.scheme != "https":
        return False, "non_https"

    hostname = parsed.hostname or ""
    if not hostname:
        return False, "no_hostname"

    if hostname in ("localhost", "host.docker.internal"):
        return False, "private_host"

    # Check if it looks like a raw IP
    try:
        addr = ipaddress.ip_address(hostname)
        for network in PRIVATE_NETWORKS:
            if addr in network:
                return False, "private_ip"
    except ValueError:
        pass  # Not a raw IP, need DNS check

    # DNS resolution check
    try:
        infos = socket.getaddrinfo(hostname, None)
        for info in infos:
            addr_str = info[4][0]
            try:
                addr = ipaddress.ip_address(addr_str)
                for network in PRIVATE_NETWORKS:
                    if addr in network:
                        return False, "dns_resolves_private"
            except ValueError:
                pass
    except socket.gaierror:
        return False, "dns_resolution_failed"

    return True, "ok"


# ── Citation readiness checks ──────────────────────────────────────────────────
@dataclass
class CitationReadinessScore:
    has_faq_schema: bool
    has_defined_term_schema: bool
    has_organization_schema: bool
    has_software_app_schema: bool
    has_article_markup: bool
    has_main_element: bool
    heading_structure_ok: bool
    json_ld_count: int
    word_count: int
    schema_density: float  # schema types per 1000 words
    llms_txt_found: bool
    llms_txt_allows_ai: bool
    robots_allows_gptbot: bool
    robots_allows_claudebot: bool
    robots_allows_perplexitybot: bool
    robots_allows_google_extended: bool
    ai_extractable: bool  # content accessible without JS execution
    citation_readiness_score: float  # 0.0 – 1.0
    readiness_label: str  # "ready" | "needs_work" | "not_ready"
    gaps: list[str]  # specific things to fix


def extract_json_ld_types(html: str) -> list[str]:
    """Extract all @type values from JSON-LD script blocks."""
    types: list[str] = []
    pattern = re.compile(
        r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>([\s\S]*?)</script>',
        re.IGNORECASE
    )
    for match in pattern.finditer(html):
        try:
            data = json.loads(match.group(1).strip())
            if isinstance(data, dict):
                t = data.get("@type", "")
                if isinstance(t, list):
                    types.extend(t)
                elif t:
                    types.append(t)
            elif isinstance(data, list):
                for item in data:
                    if isinstance(item, dict):
                        t = item.get("@type", "")
                        if isinstance(t, list):
                            types.extend(t)
                        elif t:
                            types.append(t)
        except (json.JSONDecodeError, AttributeError):
            pass
    return types


def count_words(html: str) -> int:
    text = re.sub(r'<[^>]+>', ' ', html)
    return len(text.split())


def check_heading_structure(html: str) -> bool:
    h1_count = len(re.findall(r'<h1[^>]*>', html, re.IGNORECASE))
    h2_count = len(re.findall(r'<h2[^>]*>', html, re.IGNORECASE))
    return h1_count == 1 and h2_count >= 2


def check_ai_extractable(html: str) -> bool:
    """Content is AI-extractable if key text is present in raw HTML (not JS-only)."""
    # Check for substantial text content in raw HTML
    text = re.sub(r'<[^>]+>', ' ', html)
    text = re.sub(r'\s+', ' ', text).strip()
    return len(text) > 500  # at least 500 chars of text without JS execution


async def check_llms_txt(client: httpx.AsyncClient, base_url: str) -> tuple[bool, bool]:
    """Check if llms.txt exists and allows AI access. Returns (found, allows_ai)."""
    try:
        parsed = urlparse(base_url)
        llms_url = f"{parsed.scheme}://{parsed.netloc}/llms.txt"
        resp = await client.get(llms_url, timeout=6.0, follow_redirects=True)
        if resp.status_code == 200:
            content = resp.text
            # Check for disallow directives for AI
            disallowed = "disallow" in content.lower() and "llm" in content.lower()
            return True, not disallowed
        return False, True  # not found = no explicit denial = allows
    except Exception:
        return False, True


async def check_robots_txt(client: httpx.AsyncClient, base_url: str) -> dict[str, bool]:
    """Check robots.txt for AI crawler access. Returns dict of bot: allowed."""
    bots = {
        "gptbot": True,
        "claudebot": True,
        "perplexitybot": True,
        "google-extended": True,
    }
    try:
        parsed = urlparse(base_url)
        robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
        resp = await client.get(robots_url, timeout=6.0, follow_redirects=True)
        if resp.status_code != 200:
            return bots

        content = resp.text.lower()
        lines = content.splitlines()

        current_agents: list[str] = []
        for line in lines:
            line = line.strip()
            if line.startswith("user-agent:"):
                agent = line.split(":", 1)[1].strip()
                current_agents = [agent]
            elif line.startswith("disallow:") and current_agents:
                path = line.split(":", 1)[1].strip()
                if path == "/":
                    for agent in current_agents:
                        for bot in bots:
                            if bot in agent or agent == "*":
                                bots[bot] = False
    except Exception:
        pass
    return bots


def compute_readiness_score(checks: dict) -> tuple[float, str, list[str]]:
    """Compute citation readiness score from individual checks."""
    gaps: list[str] = []
    score = 0.0

    # Schema (40% weight)
    if checks["has_faq_schema"]:
        score += 0.15
    else:
        gaps.append("Add FAQPage JSON-LD schema with common questions about your entity")

    if checks["has_defined_term_schema"]:
        score += 0.10
    else:
        gaps.append("Add DefinedTerm schema.org markup to define your brand/product")

    if checks["has_organization_schema"] or checks["has_software_app_schema"]:
        score += 0.15
    else:
        gaps.append("Add Organization or SoftwareApplication schema.org markup")

    # Content structure (30% weight)
    if checks["has_article_markup"]:
        score += 0.10
    else:
        gaps.append("Wrap main content in <article> or <main> semantic HTML")

    if checks["heading_structure_ok"]:
        score += 0.10
    else:
        gaps.append("Fix heading structure: use exactly 1 H1 and at least 2 H2s")

    if checks["ai_extractable"]:
        score += 0.10
    else:
        gaps.append("Content appears JS-gated, AI crawlers cannot extract text without JS execution")

    # AI access (20% weight)
    all_bots_allowed = all([
        checks["robots_allows_gptbot"],
        checks["robots_allows_claudebot"],
        checks["robots_allows_perplexitybot"],
        checks["robots_allows_google_extended"],
    ])
    if all_bots_allowed:
        score += 0.15
    else:
        blocked = [b for b in ["gptbot", "claudebot", "perplexitybot", "google-extended"]
                   if not checks.get(f"robots_allows_{b.replace('-', '_')}", True)]
        gaps.append(f"robots.txt blocks AI crawlers: {', '.join(blocked)}")

    if checks["llms_txt_allows_ai"]:
        score += 0.05
    elif checks["llms_txt_found"]:
        gaps.append("llms.txt found but appears to restrict AI access, review directives")

    # Content density bonus
    if checks["schema_density"] > 1.0:
        score = min(score + 0.05, 1.0)

    label = "ready" if score >= 0.7 else ("needs_work" if score >= 0.4 else "not_ready")
    return round(score, 3), label, gaps


async def analyze_citation_readiness(url: str, html: str, client: httpx.AsyncClient) -> CitationReadinessScore:
    schema_types = extract_json_ld_types(html)
    word_count = count_words(html)

    schema_type_set = set(schema_types)
    json_ld_count = len(schema_types)
    schema_density = (json_ld_count / max(word_count, 1)) * 1000

    robots_bots = await check_robots_txt(client, url)
    llms_found, llms_allows = await check_llms_txt(client, url)

    checks = {
        "has_faq_schema": "FAQPage" in schema_type_set,
        "has_defined_term_schema": "DefinedTerm" in schema_type_set,
        "has_organization_schema": "Organization" in schema_type_set or "Corporation" in schema_type_set,
        "has_software_app_schema": "SoftwareApplication" in schema_type_set,
        "has_article_markup": bool(re.search(r'<article[^>]*>', html, re.IGNORECASE)),
        "has_main_element": bool(re.search(r'<main[^>]*>', html, re.IGNORECASE)),
        "heading_structure_ok": check_heading_structure(html),
        "json_ld_count": json_ld_count,
        "word_count": word_count,
        "schema_density": schema_density,
        "llms_txt_found": llms_found,
        "llms_txt_allows_ai": llms_allows,
        "robots_allows_gptbot": robots_bots.get("gptbot", True),
        "robots_allows_claudebot": robots_bots.get("claudebot", True),
        "robots_allows_perplexitybot": robots_bots.get("perplexitybot", True),
        "robots_allows_google_extended": robots_bots.get("google-extended", True),
        "ai_extractable": check_ai_extractable(html),
    }

    score, label, gaps = compute_readiness_score(checks)
    return CitationReadinessScore(
        **{k: v for k, v in checks.items() if k not in ("json_ld_count", "word_count", "schema_density")},
        json_ld_count=json_ld_count,
        word_count=word_count,
        schema_density=round(schema_density, 3),
        citation_readiness_score=score,
        readiness_label=label,
        gaps=gaps,
    )


# ── Fetcher ────────────────────────────────────────────────────────────────────
async def fetch_html(url: str, client: httpx.AsyncClient) -> str:
    resp = await client.get(
        url,
        timeout=FETCH_TIMEOUT,
        follow_redirects=True,
        headers={
            "User-Agent": "AivisBot/1.0 (+https://aivis.biz/bot)",
            "Accept": "text/html,application/xhtml+xml",
        },
    )
    resp.raise_for_status()
    return resp.text[:MAX_HTML_BYTES]


# ── Consumer group ─────────────────────────────────────────────────────────────
async def ensure_group(r: aioredis.Redis) -> None:
    try:
        for sk in STREAM_KEYS:
            await r.xgroup_create(sk, CONSUMER_GROUP, id="0", mkstream=True)
    except Exception as e:
        if "BUSYGROUP" not in str(e):
            raise


def _parse_event_from_fields(fields: dict) -> dict | None:
    """Parse Redis stream message fields into an event dict.
    Accepts messages where the payload is under 'data'|'event'|'payload' or
    where individual map entries (type, payload, job_id, etc.) exist as separate fields.
    """
    # fields keys/values may be bytes
    def decode(v):
        if isinstance(v, (bytes, bytearray)):
            try:
                return v.decode()
            except Exception:
                return None
        return v

    # Try common single-field envelopes first
    for key in (b"data", b"event", b"payload", "data", "event", "payload"):
        raw = fields.get(key)
        if raw:
            dec = decode(raw)
            if not dec:
                continue
            try:
                return json.loads(dec)
            except Exception:
                # not JSON, ignore
                pass

    # Fallback: reconstruct event from individual fields
    event = {}
    for k, v in fields.items():
        ks = k.decode() if isinstance(k, (bytes, bytearray)) else k
        vs = decode(v)
        # try to JSON-decode each value
        if isinstance(vs, str):
            try:
                event_val = json.loads(vs)
            except Exception:
                event_val = vs
        else:
            event_val = vs
        event[ks] = event_val

    # If nothing resembling an event
    if not any(k in event for k in ("type", "event", "payload")):
        return None
    # If payload is a stringified JSON inside 'payload', decode it
    if isinstance(event.get("payload"), str):
        try:
            event["payload"] = json.loads(event["payload"])
        except Exception:
            pass
    return event


async def process_event(event: dict, r: aioredis.Redis, client: httpx.AsyncClient) -> None:
    payload = event.get("payload", {})
    url = str(payload.get("url", ""))
    user_id = str(payload.get("userId", ""))
    scan_id = str(payload.get("scanId", ""))
    html_snippet = str(payload.get("htmlSnippet", ""))

    if not user_id or not scan_id:
        logger.warning("missing userId/scanId, dropping")
        return

    is_safe, reason = validate_url(url)
    if not is_safe:
        logger.warning("URL blocked reason=%s userId=%s", reason, user_id)
        return

    # Use HTML from scan worker if available (already fetched), else re-fetch
    html = html_snippet if len(html_snippet) > 200 else ""
    if not html:
        try:
            html = await fetch_html(url, client)
        except Exception as e:
            logger.error("fetch failed url=%s: %s", url[:80], e)
            return

    readiness = await analyze_citation_readiness(url, html, client)
    readiness_dict = asdict(readiness)

    out_payload = {
        "url": url,
        "userId": user_id,
        "scanId": scan_id,
        "citation_readiness": readiness_dict,
        "analyzedAt": datetime.now(timezone.utc).isoformat(),
    }

    await r.xadd(
        PRIMARY_STREAM,
        {
            "data": json.dumps({
                "id": str(uuid4()),
                "job_id": event.get("job_id"),
                "type": "CITATION_READINESS_SCORED",
                "payload": out_payload,
                "ts": int(datetime.now(timezone.utc).timestamp() * 1000),
            })
        },
    )

    logger.info(
        "CITATION_READINESS_SCORED scanId=%s score=%.2f label=%s gaps=%d",
        scan_id, readiness.citation_readiness_score, readiness.readiness_label, len(readiness.gaps)
    )


async def handle_message(stream_name: str, msg_id: bytes, fields: dict, r: aioredis.Redis, client: httpx.AsyncClient) -> None:
    event = _parse_event_from_fields(fields)
    if not event:
        await r.xack(stream_name, CONSUMER_GROUP, msg_id)
        return

    event_type = (event.get("type") or event.get("event") or "").upper()
    # Accept SCAN_DONE, SCAN_COMPLETED, or any event starting with 'SCAN'
    if not (event_type == "SCAN_DONE" or event_type == "SCAN_COMPLETED" or event_type.startswith("SCAN")):
        await r.xack(stream_name, CONSUMER_GROUP, msg_id)
        return

    try:
        await process_event(event, r, client)
        await r.xack(stream_name, CONSUMER_GROUP, msg_id)
    except Exception as e:
        logger.error("failed msgId=%s: %s", msg_id, e)


async def run() -> None:
    r = await aioredis.from_url(REDIS_URL, decode_responses=False)
    # Boot-time Redis health check + boot log
    try:
        pong = await r.ping()
        logger.info("[BOOT] citation-readiness-worker online; redis_ping=%s; streams=%s", pong, STREAM_KEYS)
    except Exception as e:
        logger.critical("[BOOT] redis unreachable: %s", e)
        sys.exit(2)

    await ensure_group(r)

    logger.info("consumer=%s stream=%s", CONSUMER_ID, STREAM_KEY)

    async with httpx.AsyncClient() as client:
        # Recover pending across configured streams
        pending = await r.xreadgroup(
            CONSUMER_GROUP, CONSUMER_ID, {sk: "0" for sk in STREAM_KEYS}, count=50
        )
        if pending:
            for stream_name, messages in pending:
                for msg_id, fields in messages:
                    await handle_message(stream_name, msg_id, fields, r, client)

        while True:
            try:
                results = await r.xreadgroup(
                    CONSUMER_GROUP, CONSUMER_ID,
                    {sk: ">" for sk in STREAM_KEYS},
                    count=1, block=5000
                )
                if not results:
                    continue
                for stream_name, messages in results:
                    for msg_id, fields in messages:
                        await handle_message(stream_name, msg_id, fields, r, client)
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
        logger.info("shutting down")
        sys.exit(0)

