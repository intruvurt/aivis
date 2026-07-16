#!/usr/bin/env python3
"""AiVIS startup contract verification.

Run during staging deploy to verify the service can perform its mission.

Checks (best-effort):
- required envs present
- TCP connectivity to DB host:port (if DATABASE_URL present)
- Redis ping (if REDIS_URL present)
- key internal Python modules import-clean
- AI provider env presence (OPENAI_API_KEY or OPENROUTER_KEY)

This script is intended for staging validation and may be run manually
or as part of a deployment job. It must NOT mutate application state.
"""
from __future__ import annotations

import os
import sys
import json
import socket
from typing import List, Tuple
from urllib.parse import urlparse


def info(msg: str) -> None:
    print(msg)


def check_envs(required: List[str]) -> Tuple[bool, List[str]]:
    missing = [k for k in required if not os.getenv(k)]
    return (len(missing) == 0, missing)


def tcp_connect(host: str, port: int, timeout: float = 3.0) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except Exception:
        return False


def parse_db_host_port(db_url: str) -> Tuple[str, int] | None:
    try:
        p = urlparse(db_url)
        host = p.hostname
        port = p.port or (5432 if p.scheme.startswith("postgres") else 0)
        if host and port:
            return host, int(port)
    except Exception:
        pass
    return None


def check_redis(url: str) -> bool:
    try:
        import redis
        c = redis.from_url(url, socket_connect_timeout=2)
        return c.ping()
    except Exception:
        return False


def import_checks(mods: List[str]) -> Tuple[bool, List[str]]:
    ok = True
    details: List[str] = []
    for m in mods:
        try:
            __import__(m)
            details.append(f"{m}: OK")
        except Exception as e:
            ok = False
            details.append(f"{m}: FAIL ({e})")
    return ok, details


def main() -> int:
    info("AiVIS Startup Contract Check\n---------------------------")

    # Basic env checks
    required_envs = os.getenv("STARTUP_REQUIRED_ENVS")
    if required_envs:
        required = [e.strip() for e in required_envs.split(",") if e.strip()]
    else:
        required = ["DATABASE_URL", "REDIS_URL", "INTERNAL_KEY"]

    info(f"Required envs: {required}")
    env_ok, missing = check_envs(required)
    if env_ok:
        info("Environment: OK")
    else:
        info(f"Environment: MISSING {missing}")

    # DB connectivity (best-effort)
    db_ok = True
    db_url = os.getenv("DATABASE_URL")
    if db_url:
        info("Database: checking TCP connectivity to host:port")
        hp = parse_db_host_port(db_url)
        if hp:
            host, port = hp
            if tcp_connect(host, port):
                info(f"Database TCP: OK {host}:{port}")
            else:
                info(f"Database TCP: FAIL {host}:{port}")
                db_ok = False
        else:
            info("Database: could not parse host/port")
            db_ok = False
    else:
        info("Database: not configured (skipping)")

    # Redis connectivity
    redis_ok = True
    redis_url = os.getenv("REDIS_URL") or os.getenv("REDIS_PRIVATE_URL")
    if redis_url:
        info("Redis: attempting ping")
        if check_redis(redis_url):
            info("Redis: OK")
        else:
            info("Redis: FAIL")
            redis_ok = False
    else:
        info("Redis: not configured (skipping)")

    # Import checks for core python modules (non-destructive)
    imports = [
        "python.app",
        "python.evidence_ledger",
        "python.document_parser",
        "python.brag_validator",
    ]
    info("Imports: testing core modules (best-effort)")
    imports_ok, import_details = import_checks(imports)
    for d in import_details:
        info(d)

    # AI provider config
    ai_keys = ["OPENAI_API_KEY", "OPENROUTER_KEY", "AI_PROVIDER_KEY"]
    ai_present = any(os.getenv(k) for k in ai_keys)
    if ai_present:
        info("AI provider config: found (non-empty key present)")
    else:
        info("AI provider config: no provider key present (will operate in degraded mode)")

    all_ok = env_ok and db_ok and redis_ok and imports_ok

    info("\nStartup Contract Result:")
    if all_ok:
        info("READY")
        return 0
    else:
        info("NOT READY")
        return 1


if __name__ == "__main__":
    sys.exit(main())
