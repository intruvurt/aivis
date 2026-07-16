#!/usr/bin/env python3
"""AiVIS lightweight container healthcheck script.

Checks differ by `WORKER` env:

- api: HTTP GET /health on localhost:${PORT:-3002}, optional Redis ping.
- worker: verify python package imports and Redis connectivity (required).

Exit codes:
  0 = healthy
  1 = unhealthy
"""
from __future__ import annotations

import json
import os
import sys
import socket
import time
from typing import Any

DEFAULT_PORT = int(os.getenv("PORT", os.getenv("PYTHON_PORT", "3002")))
WORKER = os.getenv("WORKER", "api")
REDIS_URL = os.getenv("REDIS_URL", os.getenv("REDIS_PRIVATE_URL", ""))


def out(title: str, msg: str) -> None:
    print(f"{title}: {msg}")


def http_get_health(port: int) -> tuple[bool, dict[str, Any] | None]:
    try:
        # use urllib to avoid extra deps
        import urllib.request
        import urllib.error

        url = f"http://127.0.0.1:{port}/health"
        with urllib.request.urlopen(url, timeout=5) as resp:
            if resp.status != 200:
                return False, None
            raw = resp.read().decode("utf-8")
            try:
                data = json.loads(raw)
            except Exception:
                data = {"raw": raw}
            return True, data
    except Exception as e:
        return False, {"error": str(e)}


def check_redis(url: str) -> bool:
    try:
        import redis

        client = redis.from_url(url, socket_connect_timeout=2)
        return client.ping()
    except Exception:
        return False


def check_internal_imports() -> tuple[bool, list[str]]:
    ok = True
    details: list[str] = []
    # Import a small set of internal modules that should be present and import-clean
    internal_tests = (
        "python.evidence_ledger",
        "python.document_parser",
        "python.brag_validator",
    )
    for mod in internal_tests:
        try:
            __import__(mod)
            details.append(f"import {mod}: OK")
        except Exception as e:
            ok = False
            details.append(f"import {mod}: FAIL ({e})")
    return ok, details


def main() -> int:
    healthy = True
    print("AiVIS Healthcheck\n-----------------")
    print(f"Mode: {WORKER}")
    print(f"Port: {DEFAULT_PORT}")

    # Basic runtime check
    print("Runtime: checking Python executable")
    try:
        print(f"Python: {sys.version.splitlines()[0]}")
    except Exception:
        print("Python: unknown")

    if WORKER == "api":
        ok, data = http_get_health(DEFAULT_PORT)
        if ok:
            out("HTTP /health", "OK")
            print("Health payload:")
            try:
                print(json.dumps(data, indent=2))
            except Exception:
                print(str(data))
        else:
            healthy = False
            out("HTTP /health", f"FAIL — {data}")

        # Optional environment requirements: only enforced if HEALTH_REQUIRED_ENVS set
        required = os.getenv("HEALTH_REQUIRED_ENVS", "").split(",")
        required = [r.strip() for r in required if r.strip()]
        env_ok = True
        for name in required:
            if not os.getenv(name):
                env_ok = False
                print(f"Missing required env: {name}")
        if not env_ok:
            healthy = False
            out("Environment", "FAIL")
        else:
            out("Environment", "OK")

        # Optional Redis
        if REDIS_URL:
            print("Redis: testing connectivity")
            if check_redis(REDIS_URL):
                out("Redis", "OK")
            else:
                healthy = False
                out("Redis", "UNREACHABLE")
        else:
            print("Redis: not configured (optional)")

    else:
        # Worker mode: verify internal imports and Redis presence
        print("Worker mode checks: imports + redis")
        imports_ok, import_details = check_internal_imports()
        for d in import_details:
            print(d)
        if not imports_ok:
            healthy = False

        if not REDIS_URL:
            print("Redis: required for worker but REDIS_URL not set")
            healthy = False
        else:
            print("Redis: testing connectivity")
            if check_redis(REDIS_URL):
                out("Redis", "OK")
            else:
                healthy = False
                out("Redis", "UNREACHABLE")

    print("\nStatus:")
    if healthy:
        print("HEALTHY")
        return 0
    else:
        print("UNHEALTHY")
        return 1


if __name__ == "__main__":
    sys.exit(main())
