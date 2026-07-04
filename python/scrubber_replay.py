"""
scrubber_replay.py, AiVIS Cite Ledger Python Worker: Historical Scan Replay & Regression Detection

Offline utility for replaying historical scan sessions and detecting citation regressions.

Usage:
  python scrubber_replay.py --userId <id> [--url <url>] [--days 30]

Modes:
  1. Regression check: compare current vs prior scan for same URL + user
  2. Replay: fetch historical scan data from Redis and re-emit events through pipeline
  3. Delta report: summarize citation score changes across time window

Data sources:
  - Redis: `aivis:scan_history:{userId}:{url_hash}` → list of scan summaries
  - Redis: `aivis:citation_velocity:{hash}` → velocity tracking (from feedback-loop-worker)
  - Redis: `gap:rate:{scanId}` → citation rate per scan

Security:
  - userId scoped, workers cannot access other users' data
  - No external HTTP requests from this utility
  - No API keys required for offline mode
"""

import argparse
import asyncio
import hashlib
import json
import logging
import os
import sys
from dataclasses import dataclass, asdict
from datetime import datetime, timezone, timedelta
from typing import Optional
from uuid import uuid4

import redis.asyncio as aioredis

# ── Config ─────────────────────────────────────────────────────────────────────
REDIS_URL = os.environ.get("REDIS_URL", "redis://redis:6379")
STREAM_KEY = os.environ.get("STREAM_KEY", "ai:events:global")
STREAM_KEYS = [s.strip() for s in STREAM_KEY.split(",") if s.strip()]
PRIMARY_STREAM = STREAM_KEYS[0]
CONSUMER_GROUP = "workers-scrubber-replay"

logging.basicConfig(level=logging.INFO, format="[%(name)s] %(levelname)s %(message)s")
logger = logging.getLogger("scrubber-replay")


# ── Data structures ────────────────────────────────────────────────────────────
@dataclass
class ScanSummary:
    scan_id: str
    url: str
    user_id: str
    citation_rate: float
    timestamp: str
    entity: str
    gap_count: int
    score: float


@dataclass
class RegressionEntry:
    url: str
    scan_id_old: str
    scan_id_new: str
    old_citation_rate: float
    new_citation_rate: float
    delta: float
    delta_pct: float
    status: str  # "regression" | "improvement" | "stable"
    severity: str  # "critical" | "moderate" | "minor" | "none"
    message: str


@dataclass
class ReplayReport:
    user_id: str
    urls_analyzed: int
    regressions: list[RegressionEntry]
    improvements: list[RegressionEntry]
    stable: list[RegressionEntry]
    total_regression_delta: float
    worst_regression_url: Optional[str]
    best_improvement_url: Optional[str]
    generatedAt: str


def url_hash(url: str) -> str:
    return hashlib.sha256(url.encode()).hexdigest()[:16]


def classify_delta(old_rate: float, new_rate: float) -> tuple[str, str, str]:
    """Returns (status, severity, message)."""
    delta = new_rate - old_rate
    delta_pct = (delta / max(old_rate, 0.001)) * 100

    if delta < -0.10:
        status = "regression"
        severity = "critical" if delta < -0.25 else "moderate"
        message = f"Citation rate dropped {abs(delta_pct):.1f}%, check for removed schema, blocked crawlers, or content changes"
    elif delta > 0.10:
        status = "improvement"
        severity = "none"
        message = f"Citation rate improved {delta_pct:.1f}%, schema or content changes are working"
    elif abs(delta) < 0.05:
        status = "stable"
        severity = "none"
        message = "Citation rate stable, no significant changes detected"
    else:
        status = "regression" if delta < 0 else "improvement"
        severity = "minor"
        message = f"Minor {'drop' if delta < 0 else 'improvement'} of {abs(delta_pct):.1f}%"

    return status, severity, message


async def fetch_scan_history(
    r: aioredis.Redis,
    user_id: str,
    url: Optional[str] = None,
    days: int = 30,
) -> list[ScanSummary]:
    """Fetch historical scan summaries from Redis."""
    summaries: list[ScanSummary] = []

    cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    if url:
        # Single URL lookup
        key = f"aivis:scan_history:{user_id}:{url_hash(url)}"
        entries_raw = await r.lrange(key, 0, -1)
        for entry_raw in entries_raw:
            try:
                entry = json.loads(entry_raw)
                ts_str = entry.get("timestamp", "")
                if ts_str:
                    ts = datetime.fromisoformat(ts_str.rstrip("Z"))
                    if ts.replace(tzinfo=timezone.utc) < cutoff:
                        continue
                summaries.append(ScanSummary(
                    scan_id=str(entry.get("scan_id", "")),
                    url=str(entry.get("url", url)),
                    user_id=user_id,
                    citation_rate=float(entry.get("citation_rate", 0.0)),
                    timestamp=ts_str,
                    entity=str(entry.get("entity", "")),
                    gap_count=int(entry.get("gap_count", 0)),
                    score=float(entry.get("score", 0.0)),
                ))
            except (json.JSONDecodeError, ValueError, KeyError) as e:
                logger.warning("failed to parse history entry: %s", e)
    else:
        # All URLs for user, scan keys matching pattern
        pattern = f"aivis:scan_history:{user_id}:*"
        cursor = 0
        seen_keys: list[str] = []
        while True:
            cursor, keys = await r.scan(cursor, match=pattern, count=100)
            seen_keys.extend([k.decode() if isinstance(k, bytes) else k for k in keys])
            if cursor == 0:
                break

        for key in seen_keys:
            entries_raw = await r.lrange(key, 0, -1)
            for entry_raw in entries_raw:
                try:
                    entry = json.loads(entry_raw)
                    ts_str = entry.get("timestamp", "")
                    if ts_str:
                        ts = datetime.fromisoformat(ts_str.rstrip("Z"))
                        if ts.replace(tzinfo=timezone.utc) < cutoff:
                            continue
                    summaries.append(ScanSummary(
                        scan_id=str(entry.get("scan_id", "")),
                        url=str(entry.get("url", "")),
                        user_id=user_id,
                        citation_rate=float(entry.get("citation_rate", 0.0)),
                        timestamp=ts_str,
                        entity=str(entry.get("entity", "")),
                        gap_count=int(entry.get("gap_count", 0)),
                        score=float(entry.get("score", 0.0)),
                    ))
                except (json.JSONDecodeError, ValueError, KeyError) as e:
                    logger.warning("failed to parse history entry: %s", e)

    # Also try to load gap:rate:{scanId} for any scan_ids missing rates
    for s in summaries:
        if s.citation_rate == 0.0 and s.scan_id:
            raw_rate = await r.get(f"gap:rate:{s.scan_id}")
            if raw_rate:
                try:
                    s.citation_rate = float(raw_rate)
                except ValueError:
                    pass

    return summaries


def group_by_url(summaries: list[ScanSummary]) -> dict[str, list[ScanSummary]]:
    groups: dict[str, list[ScanSummary]] = {}
    for s in summaries:
        if s.url not in groups:
            groups[s.url] = []
        groups[s.url].append(s)
    return groups


def compute_regression_report(user_id: str, url_groups: dict[str, list[ScanSummary]]) -> ReplayReport:
    regressions: list[RegressionEntry] = []
    improvements: list[RegressionEntry] = []
    stable: list[RegressionEntry] = []

    for url, scans in url_groups.items():
        if len(scans) < 2:
            continue  # Need at least 2 scans to compare

        # Sort by timestamp
        sorted_scans = sorted(scans, key=lambda s: s.timestamp or "")
        old = sorted_scans[-2]
        new = sorted_scans[-1]

        status, severity, message = classify_delta(old.citation_rate, new.citation_rate)
        delta = new.citation_rate - old.citation_rate

        entry = RegressionEntry(
            url=url,
            scan_id_old=old.scan_id,
            scan_id_new=new.scan_id,
            old_citation_rate=round(old.citation_rate, 3),
            new_citation_rate=round(new.citation_rate, 3),
            delta=round(delta, 3),
            delta_pct=round((delta / max(old.citation_rate, 0.001)) * 100, 1),
            status=status,
            severity=severity,
            message=message,
        )

        if status == "regression":
            regressions.append(entry)
        elif status == "improvement":
            improvements.append(entry)
        else:
            stable.append(entry)

    total_regression_delta = sum(e.delta for e in regressions)
    worst_regression = min(regressions, key=lambda e: e.delta, default=None)
    best_improvement = max(improvements, key=lambda e: e.delta, default=None)

    return ReplayReport(
        user_id=user_id,
        urls_analyzed=len(url_groups),
        regressions=regressions,
        improvements=improvements,
        stable=stable,
        total_regression_delta=round(total_regression_delta, 3),
        worst_regression_url=worst_regression.url if worst_regression else None,
        best_improvement_url=best_improvement.url if best_improvement else None,
        generatedAt=datetime.now(timezone.utc).isoformat(),
    )


def print_report(report: ReplayReport) -> None:
    print(f"\n{'='*60}")
    print(f"  AiVIS Cite Ledger Scrubber Replay Report")
    print(f"  User: {report.user_id}")
    print(f"  Generated: {report.generatedAt}")
    print(f"{'='*60}\n")

    print(f"URLs analyzed: {report.urls_analyzed}")
    print(f"Regressions: {len(report.regressions)}")
    print(f"Improvements: {len(report.improvements)}")
    print(f"Stable: {len(report.stable)}")
    print(f"Total regression delta: {report.total_regression_delta:+.3f}\n")

    if report.regressions:
        print("── REGRESSIONS ──────────────────────────────────────")
        for r in sorted(report.regressions, key=lambda e: e.delta):
            print(f"  [{r.severity.upper()}] {r.url}")
            print(f"    {r.old_citation_rate:.2f} → {r.new_citation_rate:.2f} ({r.delta:+.3f} / {r.delta_pct:+.1f}%)")
            print(f"    → {r.message}\n")

    if report.improvements:
        print("── IMPROVEMENTS ─────────────────────────────────────")
        for r in sorted(report.improvements, key=lambda e: e.delta, reverse=True):
            print(f"  {r.url}")
            print(f"    {r.old_citation_rate:.2f} → {r.new_citation_rate:.2f} ({r.delta:+.3f} / {r.delta_pct:+.1f}%)")
            print(f"    → {r.message}\n")

    if not report.regressions and not report.improvements:
        print("✓ No significant citation changes detected.\n")


async def replay_scan(r: aioredis.Redis, scan: ScanSummary) -> None:
    """Re-emit a SCAN_DONE event for a historical scan to re-run it through the pipeline."""
    event = {
        "id": str(uuid4()),
        "job_id": f"replay-{scan.scan_id}",
        "type": "SCAN_DONE",
        "payload": {
            "url": scan.url,
            "userId": scan.user_id,
            "scanId": scan.scan_id,
            "replay": True,
            "originalTimestamp": scan.timestamp,
        },
        "ts": int(datetime.now(timezone.utc).timestamp() * 1000),
    }
    await r.xadd(PRIMARY_STREAM, {"data": json.dumps(event)})
    logger.info("replayed scan_id=%s url=%s", scan.scan_id, scan.url[:60])


async def main_async(args: argparse.Namespace) -> None:
    r = await aioredis.from_url(REDIS_URL, decode_responses=False)
    # Boot-time Redis health check + boot log for offline/replay utility
    try:
        pong = await r.ping()
        logger.info("[BOOT] scrubber-replay connected; redis_ping=%s; streams=%s", pong, STREAM_KEYS)
    except Exception as e:
        logger.critical("[BOOT] redis unreachable: %s", e)
        sys.exit(2)

    summaries = await fetch_scan_history(r, args.user_id, args.url, args.days)

    if not summaries:
        print(f"\nNo scan history found for userId={args.user_id} in last {args.days} days.")
        await r.aclose()
        return

    logger.info("Loaded %d historical scan entries", len(summaries))

    if args.replay:
        # Re-emit last scan per URL
        url_groups = group_by_url(summaries)
        for url, scans in url_groups.items():
            latest = sorted(scans, key=lambda s: s.timestamp or "")[-1]
            await replay_scan(r, latest)
        print(f"\nReplayed {len(url_groups)} scans into pipeline.")
    else:
        url_groups = group_by_url(summaries)
        report = compute_regression_report(args.user_id, url_groups)

        if args.json:
            print(json.dumps(asdict(report), indent=2))
        else:
            print_report(report)

    await r.aclose()


def main() -> None:
    parser = argparse.ArgumentParser(description="AiVIS Cite Ledger Scrubber Replay, citation regression detector")
    parser.add_argument("--user-id", "--userId", dest="user_id", required=True, help="User ID to scope analysis")
    parser.add_argument("--url", help="Specific URL to analyze (omit for all user URLs)")
    parser.add_argument("--days", type=int, default=30, help="Look-back window in days (default: 30)")
    parser.add_argument("--replay", action="store_true", help="Re-emit latest scan per URL into pipeline")
    parser.add_argument("--json", action="store_true", help="Output JSON instead of human-readable report")

    args = parser.parse_args()

    try:
        asyncio.run(main_async(args))
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()

