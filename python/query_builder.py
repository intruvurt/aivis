"""
query_builder.py, AiVIS Cite Ledger Python Worker: Semantic Query Builder

Standalone utility + stream worker (handles ENTITIES_RESOLVED events).
Builds semantically rich, citation-optimized query sets for AI model probing.

Query types generated:
  1. Intent queries    , "what is [entity]?", "how does [entity] work?"
  2. Comparative       , "[entity] vs alternatives", "best [category] like [entity]"
  3. Definition        , "define [concept]", "[entity] explained"
  4. Problem-solution  , "how to [solve problem] with [entity]"
  5. Use-case          , "[entity] for [use case]"
  6. Feature-specific  , "[entity] [feature] review"
  7. Credibility       , "is [entity] trustworthy?", "[entity] reviews"

Queries are ranked by citation potential score:
  - Higher score = more likely an AI answer engine will cite the entity
  - Based on: query intent type, entity type, KG prominence

Emits QUERIES_BUILT event to aivis_stream.

Can also be run directly:
  python query_builder.py --url https://example.com --entity "Acme Corp"
"""

import argparse
import asyncio
import json
import logging
import os
import socket
import sys
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from uuid import uuid4

import redis.asyncio as aioredis

# ── Config ─────────────────────────────────────────────────────────────────────
REDIS_URL = os.environ.get("REDIS_URL", "redis://redis:6379")
STREAM_KEY = os.environ.get("STREAM_KEY", "ai:events:global")
STREAM_KEYS = [s.strip() for s in STREAM_KEY.split(",") if s.strip()]
PRIMARY_STREAM = STREAM_KEYS[0]
CONSUMER_GROUP = "workers-query-builder"
CONSUMER_ID = f"query-builder-{socket.gethostname()}-{os.getpid()}"

logging.basicConfig(level=logging.INFO, format="[%(name)s] %(levelname)s %(message)s")
logger = logging.getLogger("query-builder")

# ── Intent taxonomy ────────────────────────────────────────────────────────────
# Maps KG @type to category label for query generation
KG_TYPE_TO_CATEGORY: dict[str, str] = {
    "SoftwareApplication": "software tool",
    "WebSite": "platform",
    "Organization": "company",
    "Corporation": "company",
    "LocalBusiness": "business",
    "Product": "product",
    "Service": "service",
    "Brand": "brand",
    "Person": "professional",
    "Place": "location",
    "Event": "event",
    "Article": "content",
    "Book": "book",
}

GENERIC_CATEGORY = "tool"

# Citation-potential weights by query type (0.0 – 1.0)
QUERY_TYPE_WEIGHTS: dict[str, float] = {
    "what_is": 0.95,
    "definition": 0.90,
    "how_to": 0.85,
    "comparison": 0.80,
    "best_for": 0.80,
    "feature_specific": 0.70,
    "credibility": 0.65,
    "use_case": 0.75,
    "problem_solution": 0.85,
    "alternative": 0.72,
}


@dataclass
class BuiltQuery:
    query: str
    intent_type: str           # one of the types from QUERY_TYPE_WEIGHTS keys
    citation_potential: float  # 0.0 – 1.0
    rationale: str             # why this query has this citation potential


def build_queries(
    entity_name: str,
    kg_types: list[str],
    description: str = "",
    related_entities: list[str] = None,
) -> list[BuiltQuery]:
    """Build semantically rich query set for an entity."""
    if related_entities is None:
        related_entities = []

    # Determine category from KG types
    category = GENERIC_CATEGORY
    for t in kg_types:
        if t in KG_TYPE_TO_CATEGORY:
            category = KG_TYPE_TO_CATEGORY[t]
            break

    queries: list[BuiltQuery] = []

    # ── 1. What is / Definition queries ──
    queries.append(BuiltQuery(
        query=f"what is {entity_name}?",
        intent_type="what_is",
        citation_potential=QUERY_TYPE_WEIGHTS["what_is"],
        rationale="Direct entity definition, highest citation probability in AI answer engines",
    ))
    queries.append(BuiltQuery(
        query=f"{entity_name} explained",
        intent_type="definition",
        citation_potential=QUERY_TYPE_WEIGHTS["definition"],
        rationale="Explanation queries pull top-cited reference content",
    ))
    if description:
        # Extract key concept from description for a definition query
        words = description.split()[:8]
        if len(words) >= 4:
            concept = " ".join(words[:6]).rstrip(",.")
            queries.append(BuiltQuery(
                query=f"what is {concept}",
                intent_type="definition",
                citation_potential=QUERY_TYPE_WEIGHTS["definition"] - 0.05,
                rationale="Concept definition query extracted from entity description",
            ))

    # ── 2. How does it work ──
    queries.append(BuiltQuery(
        query=f"how does {entity_name} work?",
        intent_type="how_to",
        citation_potential=QUERY_TYPE_WEIGHTS["how_to"],
        rationale="Process queries trigger answer engine citations of authoritative sources",
    ))
    queries.append(BuiltQuery(
        query=f"how to use {entity_name}",
        intent_type="how_to",
        citation_potential=QUERY_TYPE_WEIGHTS["how_to"] - 0.05,
        rationale="Usage guide queries have high citation potential for official docs",
    ))

    # ── 3. Comparison queries ──
    queries.append(BuiltQuery(
        query=f"{entity_name} vs competitors",
        intent_type="comparison",
        citation_potential=QUERY_TYPE_WEIGHTS["comparison"],
        rationale="Comparison queries are highly cited when entity appears in review lists",
    ))
    if related_entities:
        for rel in related_entities[:2]:
            if rel and rel != entity_name:
                queries.append(BuiltQuery(
                    query=f"{entity_name} vs {rel}",
                    intent_type="comparison",
                    citation_potential=QUERY_TYPE_WEIGHTS["comparison"] + 0.03,
                    rationale=f"Direct comparison with known related entity {rel}",
                ))

    # ── 4. Best-for queries ──
    queries.append(BuiltQuery(
        query=f"best {category} for teams",
        intent_type="best_for",
        citation_potential=QUERY_TYPE_WEIGHTS["best_for"],
        rationale="List-style queries often include top-cited tools by category",
    ))
    queries.append(BuiltQuery(
        query=f"top {category}s 2025",
        intent_type="best_for",
        citation_potential=QUERY_TYPE_WEIGHTS["best_for"] - 0.05,
        rationale="Temporal list queries have strong AI citation patterns",
    ))

    # ── 5. Problem-solution queries ──
    problem_templates = [
        f"how to improve {category} visibility",
        f"best way to measure {category} performance",
        f"how to track {category} effectiveness",
    ]
    for tmpl in problem_templates[:2]:
        queries.append(BuiltQuery(
            query=tmpl,
            intent_type="problem_solution",
            citation_potential=QUERY_TYPE_WEIGHTS["problem_solution"],
            rationale="Problem-solution queries cite authoritative guides and tools",
        ))

    # ── 6. Feature-specific queries ──
    queries.append(BuiltQuery(
        query=f"{entity_name} features",
        intent_type="feature_specific",
        citation_potential=QUERY_TYPE_WEIGHTS["feature_specific"],
        rationale="Feature queries are cited when official docs have structured content",
    ))
    queries.append(BuiltQuery(
        query=f"{entity_name} pricing",
        intent_type="feature_specific",
        citation_potential=QUERY_TYPE_WEIGHTS["feature_specific"] - 0.05,
        rationale="Pricing queries cite official pages, good schema boosts citation",
    ))

    # ── 7. Credibility queries ──
    queries.append(BuiltQuery(
        query=f"is {entity_name} legit?",
        intent_type="credibility",
        citation_potential=QUERY_TYPE_WEIGHTS["credibility"],
        rationale="Trust queries cite reviews, About pages, and schema Organization markup",
    ))
    queries.append(BuiltQuery(
        query=f"{entity_name} reviews",
        intent_type="credibility",
        citation_potential=QUERY_TYPE_WEIGHTS["credibility"] - 0.05,
        rationale="Review queries trigger citation of aggregator and testimonial content",
    ))

    # ── 8. Use-case queries ──
    queries.append(BuiltQuery(
        query=f"{entity_name} for enterprise",
        intent_type="use_case",
        citation_potential=QUERY_TYPE_WEIGHTS["use_case"],
        rationale="Enterprise use-case queries cite official case studies and documentation",
    ))
    queries.append(BuiltQuery(
        query=f"{entity_name} for startups",
        intent_type="use_case",
        citation_potential=QUERY_TYPE_WEIGHTS["use_case"] - 0.05,
        rationale="Startup use-case queries have growing citation demand",
    ))

    # ── 9. Alternative queries ──
    queries.append(BuiltQuery(
        query=f"{entity_name} alternatives",
        intent_type="alternative",
        citation_potential=QUERY_TYPE_WEIGHTS["alternative"],
        rationale="Alternative queries typically include the target entity as comparison anchor",
    ))
    queries.append(BuiltQuery(
        query=f"free {category} tools like {entity_name}",
        intent_type="alternative",
        citation_potential=QUERY_TYPE_WEIGHTS["alternative"] - 0.05,
        rationale="Free alternative queries cite comparison articles that include target",
    ))

    # Sort by citation potential descending
    queries.sort(key=lambda q: q.citation_potential, reverse=True)

    # Return top 25 (cap to avoid overwhelming gap-worker)
    return queries[:25]


async def process_event(event: dict, r: aioredis.Redis) -> None:
    payload = event.get("payload", {})
    user_id = str(payload.get("userId", ""))
    scan_id = str(payload.get("scanId", ""))
    url = str(payload.get("url", ""))
    primary_entity = payload.get("primary_entity", {})
    entity_name = str(primary_entity.get("name", ""))
    kg_types = primary_entity.get("types", [])
    description = str(primary_entity.get("description", ""))
    additional = payload.get("additional_entities", [])
    related = [str(e.get("name", "")) for e in additional if e.get("name")]

    if not user_id or not scan_id:
        logger.warning("missing userId/scanId, dropping")
        return

    if not entity_name:
        logger.info("no entity name, skipping scanId=%s", scan_id)
        return

    queries = build_queries(entity_name, kg_types, description, related)

    out_payload = {
        "url": url,
        "userId": user_id,
        "scanId": scan_id,
        "entity": entity_name,
        "queries": [asdict(q) for q in queries],
        "query_count": len(queries),
        "builtAt": datetime.now(timezone.utc).isoformat(),
    }

    await r.xadd(PRIMARY_STREAM, {
        "data": json.dumps({
            "id": str(uuid4()),
            "job_id": event.get("job_id"),
            "type": "QUERIES_BUILT",
            "payload": out_payload,
            "ts": int(datetime.now(timezone.utc).timestamp() * 1000),
        })
    })

    logger.info("QUERIES_BUILT scanId=%s entity=%s count=%d", scan_id, entity_name, len(queries))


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


async def run_stream() -> None:
    r = await aioredis.from_url(REDIS_URL, decode_responses=False)
    # Boot-time Redis health check + boot log
    try:
        pong = await r.ping()
        logger.info("[BOOT] query-builder online; redis_ping=%s; streams=%s", pong, STREAM_KEYS)
    except Exception as e:
        logger.critical("[BOOT] redis unreachable: %s", e)
        sys.exit(2)

    await ensure_group(r)
    logger.info("consumer=%s (stream mode)", CONSUMER_ID)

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


def run_cli() -> None:
    """Standalone CLI mode: print query set for a given entity."""
    parser = argparse.ArgumentParser(description="AiVIS Cite Ledger Query Builder CLI")
    parser.add_argument("--entity", required=True, help="Entity/brand name")
    parser.add_argument("--kg-types", nargs="*", default=[], help="KG @type values")
    parser.add_argument("--description", default="", help="Entity description")
    parser.add_argument("--related", nargs="*", default=[], help="Related entity names")
    args = parser.parse_args()

    queries = build_queries(args.entity, args.kg_types, args.description, args.related)
    print(f"\n=== Query Set for '{args.entity}' ===\n")
    for i, q in enumerate(queries, 1):
        print(f"{i:2}. [{q.citation_potential:.2f}] [{q.intent_type}] {q.query}")
        print(f"      → {q.rationale}")
    print(f"\nTotal: {len(queries)} queries")


if __name__ == "__main__":
    if "--entity" in sys.argv:
        run_cli()
    else:
        try:
            asyncio.run(run_stream())
        except KeyboardInterrupt:
            sys.exit(0)

