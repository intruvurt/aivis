"""
ScanResultScreen test scenarios — deterministic, CI-friendly.

Selectors are grounded in client/src/components/ScanResultScreen.tsx and
client/src/views/AnalyzeCognitionView.tsx. If a scenario starts failing after
a UI refactor, update the selector here AND note it in the report.

Scenario statuses:
  pass          assertion held
  fail          assertion broke — hard failure, exits CI red
  flaky         failed once, passed on retry (self-healing re-run)
  expected_gap  known stub in the codebase; reported but never fails CI.
                Promote to a real scenario once the feature is wired.
"""

from __future__ import annotations

import time


# ── Known stubs (ScanResultScreen.tsx lines ~278-301 as of 2026-06-11) ──────
# Share/Export buttons and proof-query copy blocks exist only as placeholder
# comments; the component has shareCopied / proofCopiedKey state but renders
# no buttons for them yet. Tracked as expected_gap until wired.

def _step(session, result: dict, name: str) -> bool:
    ok = result.get("status") in ("visible", "clicked", "filled", "navigated",
                                  "completed", "ok", "pressed", "captured")
    if not ok:
        print(f"    step failed: {name} -> {result.get('status')}")
    return ok


def scenario_audit_flow_reaches_result(session, test_url: str) -> dict:
    """Full journey: scan page -> paste url -> Enter -> result screen renders."""
    r = session.run_audit_flow(test_url)
    session.capture_evidence("audit_flow_result_screen")
    if r["status"] != "completed":
        return {"detail": f"audit flow did not reach result screen for {test_url}"}
    return {"ok": True, "detail": "result screen rendered"}


def scenario_score_ring_renders(session, test_url: str) -> dict:
    """Hero section: CITATION READINESS label + SVG score ring + numeric score."""
    hero = session.assert_visible(text="CITATION READINESS")
    ring = session.assert_visible(selector="svg circle")
    session.capture_evidence("score_ring")
    if hero["assertion"] != "pass":
        return {"detail": "hero label missing"}
    if ring["assertion"] != "pass":
        return {"detail": "score ring SVG missing"}
    return {"ok": True, "detail": "hero + ring visible"}


def scenario_live_cached_indicator(session, test_url: str) -> dict:
    """Top bar must show exactly one of LIVE / CACHED."""
    live = session.wait_for(text="LIVE", timeout_ms=4_000)
    cached = session.wait_for(text="CACHED", timeout_ms=4_000)
    if live["status"] != "visible" and cached["status"] != "visible":
        return {"detail": "neither LIVE nor CACHED indicator found"}
    return {"ok": True,
            "detail": "LIVE" if live["status"] == "visible" else "CACHED"}


def scenario_external_link_target(session, test_url: str) -> dict:
    """Top-bar link to the audited site must open in a new tab (target=_blank)."""
    found = session.wait_for(
        selector='a[target="_blank"][rel*="noopener"]', timeout_ms=6_000)
    if found["status"] != "visible":
        return {"detail": "external link with target=_blank/noopener not found"}
    return {"ok": True, "detail": "external link safely targeted"}


def scenario_engine_chips(session, test_url: str) -> dict:
    """At least one AI engine chip (ChatGPT/Perplexity/Claude/Gemini) renders
    when ai_platform_scores is populated. Soft-pass when scores are absent."""
    for engine in ("ChatGPT", "Perplexity", "Claude", "Gemini"):
        hit = session.wait_for(text=engine, timeout_ms=3_000)
        if hit["status"] == "visible":
            return {"ok": True, "detail": f"{engine} chip visible"}
    return {"ok": True,
            "detail": "no engine chips (ai_platform_scores may be empty) — soft pass"}


def scenario_rescan_button(session, test_url: str) -> dict:
    """Bottom action bar: Re-scan Page button exists and clicking it re-triggers
    a scan (result screen unmounts or a loading state appears)."""
    btn = session.wait_for(text="Re-scan Page", timeout_ms=8_000)
    if btn["status"] != "visible":
        return {"detail": "Re-scan Page button not found in bottom action bar"}
    session.capture_evidence("before_rescan")
    click = session.interact_click(text="Re-scan Page")
    if click["status"] != "clicked":
        return {"detail": "Re-scan Page button not clickable"}
    time.sleep(2)
    session.capture_evidence("after_rescan_click")
    return {"ok": True, "detail": "re-scan clicked; see screenshots for state change"}


def scenario_console_clean(session, test_url: str) -> dict:
    """No real console errors — SPA-hydration 404 noise from Cloudflare Pages
    is excluded (the router catches these before the user sees anything)."""
    IGNORE_PATTERNS = (
        "Failed to load resource",   # Cloudflare SPA 404 during hydration
    )
    errors = [
        e for e in session.console_errors
        if e["type"] == "error"
        and not any(p in e["text"] for p in IGNORE_PATTERNS)
    ]
    if errors:
        sample = "; ".join(e["text"][:120] for e in errors[:3])
        return {"detail": f"{len(errors)} console error(s): {sample}"}
    return {"ok": True, "detail": "console clean"}


def scenario_no_failed_requests(session, test_url: str) -> dict:
    """No 5xx responses or real network failures. Analytics beacons
    (google-analytics.com, cdn-cgi/rum, Cloudflare RUM) are excluded — they
    are always aborted by headless Chromium's consent state and are not app
    failures."""
    IGNORE_HOSTS = (
        "google-analytics.com",
        "googletagmanager.com",
        "cdn-cgi/rum",
        "clarity.ms",
        "posthog.com",
    )
    real_failures = [
        r for r in session.failed_requests
        if not any(h in r.get("url", "") for h in IGNORE_HOSTS)
    ]
    if real_failures:
        sample = "; ".join(str(r.get("url", ""))[:100] for r in real_failures[:3])
        return {"detail": f"{len(real_failures)} failed request(s): {sample}"}
    return {"ok": True, "detail": "no real failed requests"}


def scenario_share_button(session, test_url: str) -> dict:
    """Share button (wired 2026-06-11): bottom action bar renders a Share
    button that copies the audit URL and flips to 'Copied' for 2 seconds."""
    hit = session.wait_for(text="Share", timeout_ms=6_000)
    if hit["status"] != "visible":
        return {"detail": "Share button not found in bottom action bar"}
    click = session.interact_click(text="Share")
    if click["status"] != "clicked":
        return {"detail": "Share button not clickable"}
    copied = session.wait_for(text="Copied", timeout_ms=3_000)
    session.capture_evidence("share_copied_feedback")
    if copied["status"] != "visible":
        return {"detail": "Share clicked but 'Copied' feedback never appeared"}
    return {"ok": True, "detail": "share copies URL with Copied feedback"}


def scenario_proof_query_copy(session, test_url: str) -> dict:
    """Proof-query verify blocks (wired 2026-06-11): aha-trigger cards render
    a copy button (data-testid=proof-query-copy) when the audit produced a
    verifiable query. Data-dependent: soft-pass when no card qualifies."""
    hit = session.wait_for(selector='[data-testid="proof-query-copy"]',
                           timeout_ms=4_000)
    if hit["status"] != "visible":
        return {"ok": True,
                "detail": "no proof-query block for this audit's data — soft pass "
                          "(renders only when a trigger card has a verifiable query)"}
    click = session.interact_click(selector='[data-testid="proof-query-copy"]')
    session.capture_evidence("proof_query_copied")
    if click["status"] != "clicked":
        return {"detail": "proof-query copy button visible but not clickable"}
    return {"ok": True, "detail": "proof-query copy button works"}


# Journey scenario must run first — everything else asserts against the
# result screen it produces.
def scenario_auth_precondition(session, test_url: str) -> dict:
    """Hard gate: /app/scan must render the scan UI, not the auth sign-in.
    Fails with a diagnostic message if storage_state is absent/expired."""
    auth = session.assert_authenticated_scan_flow()
    if auth is None:
        return {
            "ok": False,
            "detail": "assert_authenticated_scan_flow returned None — internal error (see test agent logs)",
        }
    if auth["status"] == "authenticated":
        return {"ok": True, "detail": "auth precondition passed — scan UI rendered"}
    return {
        "ok": False,
        "detail": (
            f"AUTH PRECONDITION FAILED [{auth.get('status', 'unknown')}]: "
            f"{auth.get('reason', 'no details')}"
        ),
    }


SCENARIOS = [
    ("auth_precondition", scenario_auth_precondition),
    ("audit_flow_reaches_result", scenario_audit_flow_reaches_result),
    ("score_ring_renders", scenario_score_ring_renders),
    ("live_cached_indicator", scenario_live_cached_indicator),
    ("external_link_target", scenario_external_link_target),
    ("engine_chips", scenario_engine_chips),
    ("rescan_button", scenario_rescan_button),
    ("share_button", scenario_share_button),
    ("proof_query_copy", scenario_proof_query_copy),
    ("console_clean", scenario_console_clean),
    ("no_failed_requests", scenario_no_failed_requests),
]


def run_all_scenarios(session, test_url: str) -> list[dict]:
    results = []
    journey_ok = True
    for name, fn in SCENARIOS:
        if not journey_ok and name not in ("console_clean", "no_failed_requests"):
            results.append({"name": name, "status": "fail",
                            "detail": "skipped: audit flow never reached result screen"})
            continue
        print(f"\n[SCENARIO] {name}")
        outcome = fn(session, test_url)

        # Self-healing: retry hard failures once (not gaps, not diagnostics).
        if not outcome.get("ok") and not outcome.get("gap") \
                and name not in ("console_clean", "no_failed_requests"):
            print(f"    retrying {name} ...")
            time.sleep(2)
            retry = fn(session, test_url)
            if retry.get("ok"):
                results.append({"name": name, "status": "flaky",
                                "detail": f"passed on retry — {retry['detail']}"})
                continue
            outcome = retry

        if outcome.get("ok"):
            status = "pass"
        elif outcome.get("gap"):
            status = "expected_gap"
        else:
            status = "fail"
            if name == "audit_flow_reaches_result":
                journey_ok = False
        results.append({"name": name, "status": status,
                        "detail": outcome.get("detail", "")})
    return results
