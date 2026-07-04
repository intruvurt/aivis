"""
interpretation_verifier.py, AiVIS Cite Ledger Python Worker: Machine Interpretation Verification

Subscribes to GAPS_DETECTED events from aivis_stream.
Verifies machine interpretation: does each AI model correctly identify the entity
when presented with the page's content snippets?

Process per gap query:
  1. Extract a 300-word content snippet about the entity
  2. Ask AI: "Given this content, what company/product/service is described?"
  3. Check if AI correctly names the entity → "correctly interpreted"
  4. If not correctly named → "misinterpreted" (schema/content is unclear)
  5. Track: cited vs paraphrased vs ignored vs misinterpreted

Emits INTERPRETATION_VERIFIED event to aivis_stream.

Security:
  - OPENROUTER_API_KEY from env only
  - userId + scanId enforced
  - Content snippets capped at 400 chars each in prompts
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
from uuid import uuid4

import httpx
import redis.asyncio as aioredis

# ── Config ─────────────────────────────────────────────────────────────────────
REDIS_URL = os.environ.get("REDIS_URL", "redis://redis:6379")
STREAM_KEY = os.environ.get("STREAM_KEY", "ai:events:global")
STREAM_KEYS = [s.strip() for s in STREAM_KEY.split(",") if s.strip()]
PRIMARY_STREAM = STREAM_KEYS[0]
CONSUMER_GROUP = "workers-interpretation-verifier"
CONSUMER_ID = f"interp-verify-{socket.gethostname()}-{os.getpid()}"

OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY", os.environ.get("OPENROUTER_API_KEY", ""))
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
VERIFY_MODEL = "openai/gpt-4o-mini"  # lightweight verification model

logging.basicConfig(level=logging.INFO, format="[%(name)s] %(levelname)s %(message)s")
logger = logging.getLogger("interpretation-verifier")


@dataclass
class InterpretationResult:
    query: str
    entity_name: str
    ai_response: str          # truncated to 200 chars
    cited: bool               # entity explicitly named
    paraphrased: bool         # entity described but not named
    ignored: bool             # entity not mentioned at all
    misinterpreted: bool      # AI described wrong entity or gave wrong name
    confidence: str           # "high" | "medium" | "low"
    model: str


async def verify_interpretation(
    query: str,
    entity_name: str,
    html_snippet: str,
    client: httpx.AsyncClient,
) -> InterpretationResult:
    if not OPENROUTER_API_KEY:
        return InterpretationResult(
            query=query, entity_name=entity_name, ai_response="",
            cited=False, paraphrased=False, ignored=True, misinterpreted=False,
            confidence="low", model=VERIFY_MODEL,
        )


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

    # Use a content probe: show the AI a snippet and ask what entity it's about
    content_excerpt = re.sub(r'<[^>]+>', ' ', html_snippet)[:400].strip()

    prompt = (
        f"Read this content excerpt:\n\n"
        f'"{content_excerpt}"\n\n'
        f"Now answer: {query}\n\n"
        f"Be specific. Name any relevant product, service, or organization."
    )

    try:
        resp = await client.post(
            OPENROUTER_URL,
            headers={
                "Authorization": f"Bearer {OPENROUTER_API_KEY}",
                "Content-Type": "application/json",
                "HTTP-Referer": "https://aivis.biz",
                "X-Title": "AiVIS Cite Ledger Interpretation Verifier",
            },
            json={
                "model": VERIFY_MODEL,
                "messages": [{"role": "user", "content": prompt}],
                "max_tokens": 200,
                "temperature": 0.1,
            },
            timeout=15.0,
        )
        resp.raise_for_status()
        data = resp.json()
        # OpenRouter may return HTTP 200 with an error envelope
        if data.get("error"):
            raise ValueError(f"OpenRouter error envelope: {data['error']}")
        choice = data.get("choices", [{}])[0]
        if choice.get("finish_reason") is None:
            raise ValueError("OpenRouter: generation interrupted (finish_reason=null)")
        content = str(choice.get("message", {}).get("content", ""))
    except Exception as e:
        logger.warning("API call failed: %s", e)
        return InterpretationResult(
            query=query, entity_name=entity_name, ai_response="",
            cited=False, paraphrased=False, ignored=True, misinterpreted=False,
            confidence="low", model=VERIFY_MODEL,
        )

    content_lower = content.lower()
    entity_lower = entity_name.lower()
    entity_words = entity_lower.split()

    # Cited: entity explicitly named (exact name match)
    cited = entity_lower in content_lower

    # Paraphrased: most entity words present but not exact name
    partial_match = sum(1 for w in entity_words if w in content_lower)
    paraphrased = not cited and partial_match >= max(len(entity_words) - 1, 1)

    ignored = not cited and not paraphrased

    # Misinterpreted: response is confident but about something else
    # Simple heuristic: confident-looking response that doesn't mention entity
    misinterpreted = ignored and len(content) > 50 and not any(
        w in content_lower for w in ["i don't", "i cannot", "not sure", "unclear", "no information"]
    )

    confidence = "high" if cited else ("medium" if paraphrased else "low")

    return InterpretationResult(
        query=query,
        entity_name=entity_name,
        ai_response=content[:200],
        cited=cited,
        paraphrased=paraphrased,
        ignored=ignored,
        misinterpreted=misinterpreted,
        confidence=confidence,
        model=VERIFY_MODEL,
    )


async def process_event(event: dict, r: aioredis.Redis, client: httpx.AsyncClient) -> None:
    payload = event.get("payload", {})
    user_id = str(payload.get("userId", ""))
    scan_id = str(payload.get("scanId", ""))
    url = str(payload.get("url", ""))
    entity = str(payload.get("entity", ""))
    gaps = payload.get("gaps", [])
    html_snippet = str(payload.get("htmlSnippet", ""))

    if not user_id or not scan_id:
        logger.warning("missing userId/scanId, dropping")
        return

    if not entity:
        logger.info("no entity in event, skipping scanId=%s", scan_id)
        return

    # Verify top 5 gap queries
    top_gaps = [g for g in gaps if g.get("priority") in ("critical", "high")][:5]

    results: list[InterpretationResult] = []
    for gap in top_gaps:
        query = str(gap.get("query", ""))
        if query:
            result = await verify_interpretation(query, entity, html_snippet, client)
            results.append(result)

    cited_count = sum(1 for r in results if r.cited)
    paraphrased_count = sum(1 for r in results if r.paraphrased)
    ignored_count = sum(1 for r in results if r.ignored)
    misinterpreted_count = sum(1 for r in results if r.misinterpreted)
    total = len(results)

    interpretation_rate = cited_count / total if total > 0 else 0.0

    # Generate insight
    insights: list[str] = []
    if misinterpreted_count > 0:
        insights.append(
            f"AI misidentified the entity in {misinterpreted_count}/{total} queries, "
            "add explicit name + brand schema to disambiguate"
        )
    if ignored_count > 0:
        insights.append(
            f"Entity not mentioned in {ignored_count}/{total} AI responses, "
            "content may not be surfacing the brand clearly enough"
        )
    if paraphrased_count > 0:
        insights.append(
            f"{paraphrased_count}/{total} responses paraphrase but don't cite by name, "
            "add exact product name to FAQ answers and DefinedTerm schema"
        )

    out_payload = {
        "url": url,
        "userId": user_id,
        "scanId": scan_id,
        "entity": entity,
        "results": [asdict(r) for r in results],
        "interpretation_rate": round(interpretation_rate, 3),
        "cited_count": cited_count,
        "paraphrased_count": paraphrased_count,
        "ignored_count": ignored_count,
        "misinterpreted_count": misinterpreted_count,
        "total_queries_verified": total,
        "insights": insights,
        "verifiedAt": datetime.now(timezone.utc).isoformat(),
    }

    await r.xadd(PRIMARY_STREAM, {
        "data": json.dumps({
            "id": str(uuid4()),
            "job_id": event.get("job_id"),
            "type": "INTERPRETATION_VERIFIED",
            "payload": out_payload,
            "ts": int(datetime.now(timezone.utc).timestamp() * 1000),
        })
    })

    logger.info(
        "INTERPRETATION_VERIFIED scanId=%s rate=%.2f cited=%d misinterpreted=%d",
        scan_id, interpretation_rate, cited_count, misinterpreted_count
    )


async def ensure_group(r: aioredis.Redis) -> None:
    try:
        for sk in STREAM_KEYS:
            await r.xgroup_create(sk, CONSUMER_GROUP, id="0", mkstream=True)
    except Exception as e:
        if "BUSYGROUP" not in str(e):
            raise


async def handle_message(stream_name: str, msg_id: bytes, fields: dict, r: aioredis.Redis, client: httpx.AsyncClient) -> None:
    event = _parse_event_from_fields(fields)
    if not event:
        await r.xack(stream_name, CONSUMER_GROUP, msg_id)
        return

    event_type = (event.get("type") or event.get("event") or "").upper()
    if event_type != "GAPS_DETECTED":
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
        logger.info("[BOOT] interpretation-verifier online; redis_ping=%s; streams=%s openrouter=%s", pong, STREAM_KEYS, bool(OPENROUTER_API_KEY))
    except Exception as e:
        logger.critical("[BOOT] redis unreachable: %s", e)
        sys.exit(2)

    await ensure_group(r)
    logger.info("consumer=%s openrouterAvailable=%s", CONSUMER_ID, bool(OPENROUTER_API_KEY))

    pending = await r.xreadgroup(CONSUMER_GROUP, CONSUMER_ID, {sk: "0" for sk in STREAM_KEYS}, count=50)
    if pending:
        for stream_name, messages in pending:
            for msg_id, fields in messages:
                await handle_message(stream_name, msg_id, fields, r, None)  # type: ignore

    async with httpx.AsyncClient() as client:
        while True:
            try:
                results = await r.xreadgroup(
                    CONSUMER_GROUP, CONSUMER_ID, {sk: ">" for sk in STREAM_KEYS}, count=1, block=5000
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
        sys.exit(0)

