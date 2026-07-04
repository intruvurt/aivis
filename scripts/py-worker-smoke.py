#!/usr/bin/env python3
"""py-worker-smoke.py

Emit a SCAN_DONE event into the configured Redis stream and poll the stream
for a worker-produced response (e.g. CITATION_READINESS_SCORED) with the
same job_id. Use this to validate that Python workers consume and emit events.

Usage:
  python scripts/py-worker-smoke.py --stream ai:events:global --redis redis://localhost:6379 --timeout 20
"""

import argparse
import asyncio
import json
import logging
import os
import sys
from datetime import datetime, timezone
from uuid import uuid4

import redis.asyncio as aioredis

logging.basicConfig(level=logging.INFO, format="[smoke] %(levelname)s %(message)s")
logger = logging.getLogger("py-worker-smoke")


def make_event(job_id: str, url: str = "https://example.com") -> dict:
    return {
        "id": str(uuid4()),
        "job_id": job_id,
        "type": "SCAN_DONE",
        "payload": {
            "url": url,
            "userId": "smoke-user",
            "scanId": f"smoke-{job_id}",
        },
        "ts": int(datetime.now(timezone.utc).timestamp() * 1000),
    }


async def main(args: argparse.Namespace) -> int:
    redis_url = args.redis or os.environ.get("REDIS_URL", "redis://redis:6379")
    stream = args.stream or os.environ.get("STREAM_KEY", "ai:events:global")
    timeout = int(args.timeout or 20)
    mode = (args.mode or os.environ.get("SMOKE_MODE", "smoke")).lower()

    logger.info("connecting to Redis %s", redis_url)
    try:
        r = await aioredis.from_url(redis_url, decode_responses=True)
    except Exception as e:
        logger.critical("failed to create redis client: %s", e)
        raise

    # Failure contract: strict—require reachable Redis for non-dry modes
    if mode != "dry-run":
        try:
            pong = await r.ping()
        except Exception as e:
            logger.critical("redis ping failed: %s", e)
            await r.close()
            raise RuntimeError("Redis not available - smoke test cannot proceed")
        if not pong:
            await r.close()
            raise RuntimeError("Redis did not respond to PING - smoke test cannot proceed")

    job_id = f"smoke-{uuid4().hex[:8]}"
    event = make_event(job_id)

    if mode == "dry-run":
        print(json.dumps({"mode": "dry-run", "event": event, "stream": stream}, indent=2))
        await r.close()
        return 0

    if mode == "validate":
        logger.info("validate mode: redis reachable, streams=%s", stream)
        await r.close()
        return 0

    # mode == 'smoke' (default): publish and wait for response
    logger.info("publishing SCAN_DONE job_id=%s to %s", job_id, stream)
    try:
        await r.xadd(stream, {"data": json.dumps(event)})
    except Exception as e:
        logger.critical("xadd failed: %s", e)
        await r.close()
        raise RuntimeError("xadd failed")

    # Poll for worker-emitted response
    deadline = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < deadline:
        try:
            # Read recent messages (last 200) and search for matching job_id/type
            msgs = await r.xrange(stream, min="-", max="+", count=200)
            for msg_id, fields in msgs:
                raw = fields.get("data") or fields.get(b"data")
                if not raw:
                    continue
                try:
                    payload = json.loads(raw)
                except Exception:
                    continue
                t = (payload.get("type") or "").upper()
                jid = payload.get("job_id") or (payload.get("payload") or {}).get("job_id")
                if jid == job_id and t == "CITATION_READINESS_SCORED":
                    print(json.dumps(payload, indent=2))
                    logger.info("found response msg=%s", msg_id)
                    await r.close()
                    return 0
        except Exception as e:
            logger.warning("read error: %s", e)
        await asyncio.sleep(1)

    logger.error("no response found within %s seconds", timeout)
    await r.close()
    return 2


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Emit SCAN_DONE and wait for worker response")
    parser.add_argument("--stream", help="Redis stream key to use (comma-separated allowed)")
    parser.add_argument("--redis", help="Redis URL (redis://host:6379)")
    parser.add_argument("--timeout", help="Seconds to wait for response", default=20)
    parser.add_argument("--verbose", action="store_true", help="Enable verbose/debug logging")
    args = parser.parse_args()

    if args.verbose:
        logger.setLevel(logging.DEBUG)

    try:
        rc = asyncio.run(main(args))
        sys.exit(rc)
    except KeyboardInterrupt:
        logger.info("interrupted")
        sys.exit(1)
