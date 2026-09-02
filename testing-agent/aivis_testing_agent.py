"""
AiVIS Dynamic Real-User Testing Agent
=====================================

Simulates real user interactions on the AiVIS platform with Playwright and
(optionally) lets a Mistral model drive the session via tool calling.

Two modes:
  --mode deterministic   Run the scripted ScanResultScreen scenarios (CI-safe,
                         no API key needed). Exit code 1 on any hard failure.
  --mode agent           Mistral tool-calling loop: the model decides which
                         tools to call. Requires MISTRAL_API_KEY.

Every tool call is logged to an evidence chain compatible with the platform's
BRAG/CITE LEDGER convention: deterministic EV-{sha256} ids, screenshots,
console errors, and failed network requests, written to runs/<run_id>/.

Environment:
  AIVIS_BASE_URL        Target origin (default http://localhost:3000 — Vite dev).
  AIVIS_STORAGE_STATE   Optional path to a Playwright storage-state JSON for
                        authenticated /app/* routes.
  AIVIS_HEADED          Set to "1" to watch the browser.
  MISTRAL_API_KEY       Required for --mode agent only.

Usage:
  pip install -r requirements.txt && playwright install chromium
  python aivis_testing_agent.py --mode deterministic
  python aivis_testing_agent.py --mode agent --task "Test the re-scan button"
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout

BASE_URL = os.getenv("AIVIS_BASE_URL", "http://localhost:3000")
RUNS_DIR = Path(__file__).parent / "runs"
DEFAULT_TIMEOUT_MS = 15_000


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _evidence_id(payload: dict) -> str:
    digest = hashlib.sha256(
        json.dumps(payload, sort_keys=True, default=str).encode()
    ).hexdigest()
    return f"EV-{digest[:16]}"


def _decode_jwt_payload(token: str) -> dict | None:
    """Decode JWT payload without verification. Returns None if invalid."""
    try:
        _, payload_b64, _ = token.split(".")
        padding = "=" * (4 - len(payload_b64) % 4)
        decoded = base64.urlsafe_b64decode(payload_b64 + padding)
        return json.loads(decoded)
    except Exception:
        return None


def _is_token_expired(token: str) -> bool:
    """Check if a JWT access token is expired."""
    payload = _decode_jwt_payload(token)
    if not payload:
        return True
    exp = payload.get("exp", 0)
    now = time.time()
    is_expired = now > exp
    print(f"[token debug] exp={exp} now={now} diff={exp-now:.0f}s is_expired={is_expired}")
    return is_expired


def _is_refresh_token_expired(refresh_cookie_value: str | None) -> bool:
    """Check if the refresh token itself is expired.

    The ONE-TIME refresh token (aivis_refresh) is valid for 30 days.
    If it is expired, no amount of retry will produce a new session.
    """
    if not refresh_cookie_value:
        return True
    return _is_token_expired(refresh_cookie_value)


# ── Browser session with evidence capture ────────────────────────────────────

class BrowserSession:
    """Owns the Playwright browser plus the evidence chain for one run."""

    def __init__(self, base_url: str = BASE_URL, headed: bool = False):
        self.base_url = base_url.rstrip("/")
        self.headed = headed
        self.run_id = datetime.now().strftime("%Y%m%d-%H%M%S")
        self.run_dir = RUNS_DIR / self.run_id
        self.run_dir.mkdir(parents=True, exist_ok=True)
        self.console_errors: list[dict] = []
        self.failed_requests: list[dict] = []
        self.evidence: list[dict] = []
        self._pw = None
        self._browser = None
        self.page = None

    def start(self):
        self._pw = sync_playwright().start()
        self._browser = self._pw.chromium.launch(headless=not self.headed)
        context_args = {
            "viewport": {"width": 1440, "height": 900},
            # Expired SSL cert on api.aivis.biz — ignore so Chromium doesn't block on cert error
            "ignore_https_errors": True,
        }
        storage_state_path = os.getenv("AIVIS_STORAGE_STATE")
        # Default storage_state.json lives next to the agent script (testing-agent/),
        # NOT inside RUNS_DIR which is used only for per-run artifacts.
        default_storage = str(Path(__file__).parent / "storage_state.json")
        storage_state_file = storage_state_path or default_storage

        if storage_state_path and Path(storage_state_path).exists():
            context_args["storage_state"] = storage_state_path
        context = self._browser.new_context(**context_args)
        self.context = context  # stored for diagnostics and re-use
        self.page = context.new_page()
        self.page.set_default_timeout(DEFAULT_TIMEOUT_MS)

        self.page.on("console", self._on_console)
        self.page.on("requestfailed", self._on_request_failed)
        self.page.on("response", self._on_response)

        # ── Cookie loading verification ─────────────────────────────────────────
        # Playwright's storage_state=path can silently fail to load cookies when
        # cookie-attribute constraints (sameSite=None, secure=True) conflict with
        # the browser context's capabilities. Fall back to explicit add_cookies()
        # if no auth cookies appear after context creation.
        if Path(storage_state_file).exists():
            with open(storage_state_file) as f:
                stored_state = json.load(f)
            stored_cookies = stored_state.get("cookies", [])
            auth_cookies = [c for c in stored_cookies if c["name"] in (
                "aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"
            )]
            # Verify cookies actually landed in the context
            context_cookies = context.cookies()
            context_cookie_names = {c["name"] for c in context_cookies}
            missing = [c["name"] for c in auth_cookies if c["name"] not in context_cookie_names]
            if missing:
                print(f"[BrowserSession] Warning: storage_state loaded but {missing} not in "
                      "browser context — falling back to explicit add_cookies()...")
                # Strip problematic attributes that cause Playwright rejection
                for c in auth_cookies:
                    c_copy = dict(c)
                    c_copy.pop("sameParty", None)
                    c_copy.pop("priority", None)
                    try:
                        context.add_cookies([c_copy])
                    except Exception as e:
                        print(f"[BrowserSession]   add_cookies({c['name']}) failed: {e}")
                print(f"[BrowserSession]   Explicit cookie injection complete.")
                # Verify
                context_cookies_after = context.cookies()
                context_cookie_names_after = {c["name"] for c in context_cookies_after}
                still_missing = [c["name"] for c in auth_cookies if c["name"] not in context_cookie_names_after]
                if still_missing:
                    print(f"[BrowserSession]   Still missing after add_cookies: {still_missing}")
                else:
                    print(f"[BrowserSession]   All auth cookies now present in context.")
            else:
                print(f"[BrowserSession] storage_state loaded — all {len(auth_cookies)} auth cookies present.")

        # ── Inject localStorage from storage_state.json ────────────────────────
        # localStorage carries the client-side auth session token. It MUST be set on
        # the REAL origin (https://aivis.biz), NOT on about:blank (origin "null").
        # localStorage is origin-scoped, so about:blank localStorage is invisible to
        # the real site.
        #
        # Strategy: navigate to the real site using _safe_goto (domcontentloaded),
        # which waits for the Cloudflare challenge to complete. Only after confirmed
        # landing on the real page, inject localStorage there. Then proceed to the
        # target URL.
        if Path(storage_state_file).exists():
            with open(storage_state_file) as f:
                stored_state = json.load(f)
            origin_data = next(
                (o for o in stored_state.get("origins", []) if o["origin"] == "https://aivis.biz"),
                None,
            )
            if origin_data and origin_data.get("localStorage"):
                # Navigate to the real site and wait for CF challenge to clear.
                # Use a generous timeout (30s) so we don't bail out too early
                # while Cloudflare is still presenting its JavaScript challenge.
                real_nav_success = False
                for _ in range(3):  # up to 3 attempts to land on the real page
                    try:
                        self._safe_goto(f"{self.base_url}/", timeout=30_000,
                                        wait_until="domcontentloaded")
                        real_nav_success = True
                        break
                    except PlaywrightTimeout:
                        print("[BrowserSession] CF challenge still blocking — "
                              "waiting 10s before retry...")
                        import time; time.sleep(10)
                        continue
                if not real_nav_success:
                    # Last resort: cookies (already injected) drive auth on next nav.
                    # localStorage will be re-injected after the real nav in start().
                    print("[BrowserSession] WARNING: could not clear CF challenge — "
                          "localStorage injection deferred")
                else:
                    # Now on the real https://aivis.biz origin — safe to inject.
                    for item in origin_data["localStorage"]:
                        self.page.evaluate(
                            f"localStorage.setItem({json.dumps(item['name'])}, "
                            f"{json.dumps(item['value'])})"
                        )
                    print(f"[BrowserSession] Injected {len(origin_data['localStorage'])} "
                          f"localStorage items on real origin "
                          f"({[i['name'] for i in origin_data['localStorage']]})")
                    # Verify injection worked — read back the token
                    injected_token = self.page.evaluate(
                        "localStorage.getItem('aivis_auth_session_token')"
                    )
                    print(f"[BrowserSession]   localStorage token verified: "
                          f"{injected_token[:20] + '...' if injected_token else 'NONE'}")
                    # Brief pause so SPA can initialise before we navigate away
                    self.page.wait_for_timeout(300)
                    # ── Prime the SPA route before returning ───────────────────────
                    # Even with a valid token, navigating to /app/scan NOW (while the
                    # browser is already on the correct origin) gives the React Router
                    # auth gate a head start on its client-side redirect. Without this,
                    # assert_authenticated_scan_flow() must wait through many wasted polls
                    # while the SPA slowly transitions from the public homepage to the
                    # protected scan route.
                    self._safe_goto(
                        f"{self.base_url}/app/scan",
                        timeout=15_000,
                        wait_until="domcontentloaded",
                    )
                    print("[BrowserSession]   Primed SPA route to /app/scan")

        # ── Token expiry check + auto-refresh ─────────────────────────────────
        # If the stored session cookie is expired, refresh it before running.
        # This avoids spurious auth failures when the session expires between runs.
        storage_state_file = storage_state_path or default_storage
        if Path(storage_state_file).exists():
            with open(storage_state_file) as f:
                stored_state = json.load(f)
            session_cookie = next(
                (c for c in stored_state.get("cookies", []) if c["name"] == "aivis_session"),
                None,
            )
            refresh_cookie = next(
                (c for c in stored_state.get("cookies", []) if c["name"] == "aivis_refresh"),
                None,
            )
            refresh_cookie_value = refresh_cookie["value"] if refresh_cookie else None
            # ── Live auth verification (source of truth) ────────────────────────
            # The storage_state.json file can be stale after a failed refresh attempt.
            # Rather than trust file timestamps, ask the API directly whether the current
            # browser context has a valid session. This avoids the stale-token false-alarm
            # that was causing spurious refresh attempts that consumed the one-time token.
            me_check = self.page.evaluate("""async () => {
                try {
                    const res = await fetch("https://api.aivis.biz/api/user/me", {
                        credentials: "include"
                    });
                    const text = await res.text();
                    if (!text) return { ok: false, error: "empty_response" };
                    return { ok: res.ok, status: res.status, body: JSON.parse(text) };
                } catch(e) {
                    return { ok: false, error: e.message };
                }
            }""")
            print(f"[BrowserSession]   /api/user/me check: {me_check}")
            if me_check.get("ok") and me_check.get("body", {}).get("authenticated"):
                print("[BrowserSession]   Session is live-valid — proceeding.")
            else:
                # Session is invalid or API unreachable. Attempt refresh to get a new session.
                print("[BrowserSession]   Session invalid — attempting refresh...")
                if _is_refresh_token_expired(refresh_cookie_value):
                    raise RuntimeError(
                        "REFRESH_TOKEN_EXPIRED — cannot acquire new session. "
                        "Export a fresh storage_state.json from an active browser session."
                    )
                refresh_js = """async () => {
                    try {
                        const res = await fetch("https://api.aivis.biz/api/user/refresh", {
                            method: "POST",
                            credentials: "include"
                        });
                        const text = await res.text();
                        if (!text) return { error: "empty_response" };
                        return JSON.parse(text);
                    } catch(e) {
                        return { error: e.message };
                    }
                }"""
                refresh_result = self.page.evaluate(refresh_js)
                print(f"[BrowserSession]   Refresh result: {refresh_result}")
                body = refresh_result if isinstance(refresh_result, dict) else {}
                code = body.get("code") or (body.get("body", {}).get("code") if isinstance(body.get("body"), dict) else None)
                if code == "REFRESH_REPLAY_BLOCKED":
                    raise RuntimeError(
                        "REFRESH_REPLAY_BLOCKED — one-time refresh token already used. "
                        "Export a fresh storage_state.json from an active browser session."
                    )
                if refresh_result and not refresh_result.get("error") and refresh_result.get("authenticated"):
                    print("[BrowserSession]   Refresh OK — new session acquired")
                    updated_state = context.storage_state()
                    with open(storage_state_file, "w", encoding="utf-8") as f:
                        json.dump(updated_state, f, indent=2)
                    print("[BrowserSession]   Updated storage_state.json with fresh tokens")
                else:
                    # Refresh failed. The SPA is primed and cookies are intact.
                    # Continue — let the test reveal whether auth is sufficient.
                    print(f"[BrowserSession]   Refresh failed — continuing with current auth state...")
        return self

    def stop(self):
        if self._browser:
            self._browser.close()
        if self._pw:
            self._pw.stop()

    def _on_console(self, msg):
        if msg.type in ("error", "warning"):
            self.console_errors.append(
                {"type": msg.type, "text": msg.text, "at": _now()}
            )

    def _on_request_failed(self, request):
        self.failed_requests.append(
            {"url": request.url, "failure": str(request.failure), "at": _now()}
        )

    def _on_response(self, response):
        if response.status >= 500:
            self.failed_requests.append(
                {"url": response.url, "status": response.status, "at": _now()}
            )

    def _record(self, tool: str, args: dict, result: dict) -> dict:
        entry = {"tool": tool, "args": args, "result": result, "at": _now()}
        entry["evidence_id"] = _evidence_id(entry)
        self.evidence.append(entry)
        return {**result, "evidence_id": entry["evidence_id"]}

    # ── Tools (each returns a JSON-serialisable dict) ─────────────────────

    def _check_cf_challenge(self) -> bool:
        """Return True if the current page is a Cloudflare challenge page."""
        try:
            page_state = self.page.evaluate("""() => {
                const title = document.title || '';
                const body = document.body ? document.body.innerText.slice(0, 500) : '';
                const url = window.location.href;
                return { title, body, url };
            }""")
            return (
                "cloudflare" in page_state["title"].lower()
                or "just a moment" in page_state["body"].lower()
                or "cf-please-wait" in page_state["body"].lower()
                or page_state["url"].startswith("https://www.google.com/search?q=cloudflare")
            )
        except Exception:
            return False

    def _safe_goto(self, url: str, timeout: int = 15_000,
                   wait_until: str = "domcontentloaded", max_retries: int = 3):
        """Navigate with Cloudflare challenge detection and retry.

        Cloudflare challenges can block both 'load' and 'domcontentloaded' events.
        When a timeout occurs, we detect the challenge page and wait for it to
        complete before retrying the navigation. Also checks after a seemingly
        successful navigation because a challenge can render at any point.

        Returns the response object from the final successful navigation.
        """
        for attempt in range(1, max_retries + 1):
            try:
                resp = self.page.goto(url, timeout=timeout, wait_until=wait_until)
                # Even a successful goto can land on a CF challenge page.
                # Check immediately so we can retry without burning time on a
                # visible-but-blocked page.
                if self._check_cf_challenge():
                    if attempt < max_retries:
                        print(f"  [Cloudflare challenge detected after goto "
                              f"(attempt {attempt}/{max_retries}) — waiting 5s...]")
                        import time; time.sleep(5)
                        continue
                    raise PlaywrightTimeout(f"Cloudflare challenge blocked {url} after {max_retries} attempts")
                return resp  # Success — return response for status capture
            except PlaywrightTimeout:
                if self._check_cf_challenge() and attempt < max_retries:
                    print(f"  [Cloudflare challenge detected on timeout "
                          f"(attempt {attempt}/{max_retries}) — waiting 5s for challenge to complete...]")
                    import time; time.sleep(5)
                    continue
                else:
                    raise  # No more retries or not a CF challenge

    def navigate_to(self, url: str) -> dict:
        target = url if url.startswith("http") else f"{self.base_url}{url}"
        try:
            resp = self._safe_goto(target, timeout=15_000, wait_until="domcontentloaded")
            result = {"status": "navigated", "url": target,
                      "http_status": resp.status if resp else None}
        except PlaywrightTimeout:
            result = {"status": "timeout", "url": target}
        return self._record("navigate_to", {"url": url}, result)

    def interact_click(self, selector: str | None = None, text: str | None = None) -> dict:
        locator = (self.page.locator(selector) if selector
                   else self.page.get_by_text(text, exact=False))
        try:
            locator.first.click()
            result = {"status": "clicked", "target": selector or text}
        except PlaywrightTimeout:
            result = {"status": "not_found", "target": selector or text}
        return self._record("interact_click", {"selector": selector, "text": text}, result)

    def fill_input(self, selector: str, value: str) -> dict:
        try:
            self.page.locator(selector).first.fill(value)
            result = {"status": "filled", "field": selector}
        except PlaywrightTimeout:
            result = {"status": "not_found", "field": selector}
        return self._record("fill_input", {"selector": selector, "value": value}, result)

    def press_key(self, key: str) -> dict:
        self.page.keyboard.press(key)
        return self._record("press_key", {"key": key}, {"status": "pressed", "key": key})

    def _session_diagnostics(self) -> dict:
        """Capture full auth-state / URL / route visibility snapshot for forensic diagnosis."""
        cookies = self.context.cookies() if hasattr(self, 'context') and self.context else []
        session_cookie = next((c for c in cookies if c["name"] == "aivis_session"), None)
        refresh_cookie = next((c for c in cookies if c["name"] == "aivis_refresh"), None)
        now = time.time()
        diag = {
            "auth_state": {
                "session_cookie_present": bool(session_cookie),
                "refresh_cookie_present": bool(refresh_cookie),
                "session_exp": session_cookie.get("expires", -1) if session_cookie else None,
                "refresh_exp": refresh_cookie.get("expires", -1) if refresh_cookie else None,
                "session_seconds_remaining": (
                    session_cookie["expires"] - now if session_cookie and session_cookie.get("expires", -1) > 0 else None
                ),
                "refresh_seconds_remaining": (
                    refresh_cookie["expires"] - now if refresh_cookie and refresh_cookie.get("expires", -1) > 0 else None
                ),
            },
            "navigation": {
                "current_url": self.page.url,
                "auth_gate_visible": self.page.get_by_text("Sign in to continue").is_visible(timeout=2_000) if self.page else False,
                "public_shell_visible": self.page.locator(".public-route-shell").is_visible(timeout=2_000) if self.page else False,
            },
            "audit": {
                "status": "not_started",
            },
        }
        return diag

    def _dismiss_consent_banner(self) -> None:
        """Dismiss the GDPR consent banner if present — it blocks UI interaction."""
        try:
            reject = self.page.get_by_text("Reject non-essential", exact=False)
            if reject.is_visible(timeout=2_000):
                reject.click()
                self.page.wait_for_timeout(500)
                return
        except PlaywrightTimeout:
            pass
        try:
            close_btn = self.page.get_by_label("Close consent dialog", exact=False)
            if close_btn.is_visible(timeout=2_000):
                close_btn.click()
                self.page.wait_for_timeout(500)
                return
        except PlaywrightTimeout:
            pass
        try:
            accept = self.page.get_by_text("Accept", exact=False)
            if accept.is_visible(timeout=2_000):
                accept.click()
                self.page.wait_for_timeout(500)
        except PlaywrightTimeout:
            pass

    def assert_authenticated_scan_flow(self) -> dict:
        """Fail fast: verify /app/scan renders the scan UI, not the auth gate.
        Returns auth status + whether the paste-url input is present.

        Uses a 20-second polling loop to handle the SPA's brief public-route-shell
        render before ProtectedRoute redirects to the authenticated scan page.
        """
        nav = self.navigate_to("/app/scan")
        if nav.get("http_status") != 200:
            diag = self._session_diagnostics()
            return self._record("assert_authenticated_scan_flow", {}, {
                "status": "fail",
                "reason": f"/app/scan returned HTTP {nav.get('http_status')}, expected 200",
                "session_diagnostics": diag,
            })
        # Dismiss consent banner if present
        self._dismiss_consent_banner()
        # Poll for the scan UI. React Router performs CLIENT-SIDE navigation only
        # (window.location pathname change via JS) — no network request fires, so
        # wait_for_url() (which subscribes to frameNavigated events) would always
        # time out. Instead, poll window.location.pathname directly until it
        # reaches /app/scan or we give up after 20 seconds.
        #
        # First, capture what auth state the SPA sees right now (before polling).
        sp_auth = self.page.evaluate("""() => {
            const token = localStorage.getItem('aivis_auth_session_token');
            const refreshHint = localStorage.getItem('aivis_auth_refresh_hint');
            const cookie = document.cookie.includes('aivis_session');
            return { token: token ? token.slice(0, 20) + '...' : null,
                     refreshHint, cookie };
        }""")
        print(f"  [SPA auth state] token={sp_auth['token']} "
              f"refreshHint={sp_auth['refreshHint']} cookie={sp_auth['cookie']}")
        scan_url_reached = False
        for i in range(20):
            pathname = self.page.evaluate("window.location.pathname")
            print(f"  [URL poll {i+1}/20] pathname={pathname} url={self.page.url}")
            if pathname == "/app/scan":
                scan_url_reached = True
                break
            self.page.wait_for_timeout(1_000)
        # Fell out of loop without reaching /app/scan — capture evidence of what IS showing
        if not scan_url_reached:
            diag_shot = self.run_dir / "auth_state_diagnostic.png"
            diag_html = self.run_dir / "auth_state_diagnostic.html"
            try:
                self.page.screenshot(path=str(diag_shot), full_page=False, timeout=8_000)
                print(f"  [auth state] Screenshot saved: {diag_shot}")
            except Exception as e:
                print(f"  [auth state] Screenshot failed: {e}")
            try:
                diag_html.write_text(self.page.content(), encoding="utf-8")
                print(f"  [auth state] HTML saved: {diag_html}")
            except Exception as e:
                print(f"  [auth state] HTML capture failed: {e}")
        if not scan_url_reached:
            diag = self._session_diagnostics()
            current_url = self.page.url
            return self._record("assert_authenticated_scan_flow", {}, {
                "status": "auth_required",
                "reason": (
                    f"React Router never reached /app/scan in 20s. "
                    f"Current URL: {current_url}. "
                    "AIVIS_STORAGE_STATE may be invalid/expired."
                ),
                "session_diagnostics": diag,
            })
        # Poll for scan UI for up to 20 seconds — the SPA's ProtectedRoute briefly
        # renders the public shell (with "Sign in to continue") for 1-2 s before the
        # client-side redirect lands on the authenticated scan page. We continue
        # polling through any auth-gate flashes so a brief gate sighting does not
        # cause a false auth_required failure.
        input_locator = self.page.locator('input[placeholder="paste url"]')
        auth_gate_locator = self.page.get_by_text("Sign in to continue")
        found_paste_input = False
        for _ in range(20):  # 20 polls × 1 second each = 20 seconds total
            if input_locator.is_visible(timeout=500):
                found_paste_input = True
                break  # Authenticated scan UI confirmed
            self.page.wait_for_timeout(1_000)
        # Fell out of poll loop without seeing the paste-url input
        diag = self._session_diagnostics()
        if found_paste_input:
            return self._record("assert_authenticated_scan_flow", {}, {
                "status": "authenticated",
                "reason": "Auth precondition passed — scan UI rendered, paste-url input present.",
            })
        # Never saw the paste-url input after 20 s — determine why
        if auth_gate_locator.is_visible(timeout=500):
            return self._record("assert_authenticated_scan_flow", {}, {
                "status": "auth_required",
                "reason": (
                    "AUTHENTICATION PRECONDITION FAILED — "
                    "AIVIS_STORAGE_STATE was absent/invalid/expired. "
                    "Expected authenticated /app/scan. "
                    "Received ProtectedRoute sign-in state after 20s. "
                    "Export a valid storage_state.json from an authenticated browser session "
                    "and set AIVIS_STORAGE_STATE to its path."
                ),
                "session_diagnostics": diag,
            })
        # Auth gate never appeared but input also never appeared — capture debug evidence
        debug_shot = self.run_dir / "debug_input_missing.png"
        debug_html = self.run_dir / "debug_input_missing.html"
        try:
            self.page.screenshot(path=str(debug_shot), full_page=False, timeout=8_000)
        except Exception:
            pass
        try:
            debug_html.write_text(self.page.content(), encoding="utf-8")
        except Exception:
            pass
        return self._record("assert_authenticated_scan_flow", {}, {
            "status": "input_missing",
            "reason": (
                "Authenticated /app/scan reached but "
                "input[placeholder='paste url'] not found after 20s poll. "
                f"Debug screenshot: {debug_shot} | "
                f"Debug HTML: {debug_html}"
            ),
            "session_diagnostics": diag,
        })

    def wait_for(self, selector: str | None = None, text: str | None = None,
                 timeout_ms: int = DEFAULT_TIMEOUT_MS) -> dict:
        locator = (self.page.locator(selector) if selector
                   else self.page.get_by_text(text, exact=False))
        try:
            locator.first.wait_for(state="visible", timeout=timeout_ms)
            result = {"status": "visible", "target": selector or text}
        except PlaywrightTimeout:
            result = {"status": "timeout", "target": selector or text}
        return self._record("wait_for", {"selector": selector, "text": text}, result)

    def read_text(self, selector: str) -> dict:
        try:
            value = self.page.locator(selector).first.inner_text(timeout=5_000)
            result = {"status": "ok", "text": value[:500]}
        except PlaywrightTimeout:
            result = {"status": "not_found", "selector": selector}
        return self._record("read_text", {"selector": selector}, result)

    def assert_visible(self, selector: str | None = None, text: str | None = None) -> dict:
        out = self.wait_for(selector=selector, text=text, timeout_ms=8_000)
        out["assertion"] = "pass" if out["status"] == "visible" else "fail"
        return out

    def run_audit_flow(self, test_url: str, scan_route: str = "/app/scan") -> dict:
        """End-to-end: verify auth, open scan page, paste URL, submit, wait for result."""
        # Fail fast on auth — do not proceed without a real authenticated session
        auth = self.assert_authenticated_scan_flow()
        if auth["status"] not in ("authenticated",):
            return self._record("run_audit_flow", {"test_url": test_url}, {
                "status": "failed",
                "reason": auth.get("reason", f"auth precondition: {auth.get('status')}"),
                "auth_check": auth,
            })
        fill = self.fill_input('input[placeholder="paste url"]', test_url)
        if fill["status"] != "filled":
            return self._record("run_audit_flow", {"test_url": test_url},
                                {"status": "failed", "reason": "url input not found"})
        self.press_key("Enter")
        # Result screen hero label — audits can take a while.
        landed = self.wait_for(text="CITATION READINESS", timeout_ms=240_000)
        result = {"status": "completed" if landed["status"] == "visible" else "failed",
                  "test_url": test_url}
        return self._record("run_audit_flow", {"test_url": test_url}, result)

    def capture_evidence(self, step: str) -> dict:
        safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in step)[:60]
        shot = self.run_dir / f"{safe}.png"
        self.page.screenshot(path=str(shot), full_page=False, timeout=10_000)
        result = {
            "status": "captured",
            "screenshot": str(shot),
            "console_errors": self.console_errors[-10:],
            "failed_requests": self.failed_requests[-10:],
        }
        return self._record("capture_evidence", {"step": step}, result)

    def get_console_errors(self) -> dict:
        return self._record("get_console_errors", {}, {
            "status": "ok",
            "count": len(self.console_errors),
            "errors": self.console_errors[-25:],
        })

    def write_report(self, extra: dict | None = None) -> Path:
        report = {
            "run_id": self.run_id,
            "base_url": self.base_url,
            "finished_at": _now(),
            "console_error_count": len(self.console_errors),
            "failed_request_count": len(self.failed_requests),
            "evidence_chain": self.evidence,
            **(extra or {}),
        }
        path = self.run_dir / "report.json"
        path.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
        return path


# ── Mistral tool-calling mode ────────────────────────────────────────────────

MISTRAL_TOOLS = [
    {"type": "function", "function": {
        "name": "navigate_to",
        "description": "Navigate to an AiVIS page. Accepts a path like /app/scan or a full URL.",
        "parameters": {"type": "object", "properties": {
            "url": {"type": "string"}}, "required": ["url"]}}},
    {"type": "function", "function": {
        "name": "interact_click",
        "description": "Click a button, link, or element by CSS selector or visible text.",
        "parameters": {"type": "object", "properties": {
            "selector": {"type": "string"}, "text": {"type": "string"}}}}},
    {"type": "function", "function": {
        "name": "fill_input",
        "description": "Fill a form input identified by CSS selector.",
        "parameters": {"type": "object", "properties": {
            "selector": {"type": "string"}, "value": {"type": "string"}},
            "required": ["selector", "value"]}}},
    {"type": "function", "function": {
        "name": "press_key",
        "description": "Press a keyboard key (e.g. Enter, Tab, Escape).",
        "parameters": {"type": "object", "properties": {
            "key": {"type": "string"}}, "required": ["key"]}}},
    {"type": "function", "function": {
        "name": "wait_for",
        "description": "Wait for an element (CSS selector) or visible text to appear.",
        "parameters": {"type": "object", "properties": {
            "selector": {"type": "string"}, "text": {"type": "string"},
            "timeout_ms": {"type": "integer"}}}}},
    {"type": "function", "function": {
        "name": "read_text",
        "description": "Read the inner text of an element by CSS selector.",
        "parameters": {"type": "object", "properties": {
            "selector": {"type": "string"}}, "required": ["selector"]}}},
    {"type": "function", "function": {
        "name": "run_audit_flow",
        "description": "End-to-end: open the scan page, enter a URL, run the scan, wait for the result screen.",
        "parameters": {"type": "object", "properties": {
            "test_url": {"type": "string"}}, "required": ["test_url"]}}},
    {"type": "function", "function": {
        "name": "capture_evidence",
        "description": "Take a screenshot plus console/network log snapshot for the BRAG evidence chain.",
        "parameters": {"type": "object", "properties": {
            "step": {"type": "string"}}, "required": ["step"]}}},
    {"type": "function", "function": {
        "name": "get_console_errors",
        "description": "Return browser console errors and warnings collected so far.",
        "parameters": {"type": "object", "properties": {}}}},
]

SYSTEM_PROMPT = (
    "You are the AiVIS Real-User Testing Agent. You validate UI wiring, inputs, "
    "buttons, and flows on the AiVIS platform by driving a real browser through "
    "tools. Ground rules: (1) capture_evidence after every meaningful interaction; "
    "(2) when an element is missing, report it as a wiring gap with the selector "
    "you tried — do not silently move on; (3) check get_console_errors before "
    "finishing; (4) finish with a concise pass/fail summary listing every gap found. "
    "Known platform facts: scan page is /app/scan (auth) with input "
    "placeholder 'paste url', submitted with Enter. The result screen shows "
    "'CITATION READINESS', a 'Re-scan Page' button, and a LIVE/CACHED indicator."
)


def run_agent_mode(session: BrowserSession, task: str, model: str) -> str:
    from mistralai import Mistral

    api_key = os.getenv("MISTRAL_API_KEY")
    if not api_key:
        sys.exit("MISTRAL_API_KEY is required for --mode agent")
    client = Mistral(api_key=api_key)

    tools_map = {
        "navigate_to": session.navigate_to,
        "interact_click": session.interact_click,
        "fill_input": session.fill_input,
        "press_key": session.press_key,
        "wait_for": session.wait_for,
        "read_text": session.read_text,
        "run_audit_flow": session.run_audit_flow,
        "capture_evidence": session.capture_evidence,
        "get_console_errors": session.get_console_errors,
    }

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": task},
    ]

    for _ in range(40):  # hard cap on iterations
        response = client.chat.complete(
            model=model, messages=messages, tools=MISTRAL_TOOLS, tool_choice="auto"
        )
        msg = response.choices[0].message
        if not msg.tool_calls:
            return msg.content or "(no summary returned)"

        messages.append(msg)
        for tool_call in msg.tool_calls:
            func_name = tool_call.function.name
            args = json.loads(tool_call.function.arguments or "{}")
            print(f"[AGENT] {func_name}({args})")
            try:
                result = tools_map[func_name](**args)
            except Exception as exc:  # surface tool crashes to the model
                result = {"status": "tool_error", "error": str(exc)}
            messages.append({
                "role": "tool",
                "name": func_name,
                "content": json.dumps(result, default=str),
                "tool_call_id": tool_call.id,
            })
    return "Iteration cap reached without a final summary."


# ── Entry point ──────────────────────────────────────────────────────────────

def main():
    import datetime as _dt

    parser = argparse.ArgumentParser(description="AiVIS real-user testing agent")
    parser.add_argument("--mode", choices=["deterministic", "agent"],
                        default="deterministic")
    parser.add_argument("--base-url", default=os.getenv("AIVIS_BASE_URL", "https://aivis.biz"),
                        help="AiVIS frontend base URL (default: https://aivis.biz)")
    parser.add_argument("--task", default=(
        "Test the ScanResultScreen: run an audit on https://example.com, verify "
        "the score ring and engine chips render, click Re-scan Page, and capture "
        "evidence for every interaction."))
    parser.add_argument("--model", default="mistral-medium-latest")
    parser.add_argument("--test-url", default="https://example.com",
                        help="URL to audit in deterministic scenarios")
    args = parser.parse_args()

    # Tee stdout+stderr to a timestamped log file so we always have output
    _run_timestamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    _log_path = Path(RUNS_DIR) / f"suite_log_{_run_timestamp}.txt"

    class _Tee:
        def __init__(self, path: Path):
            self._file = open(path, "w", encoding="utf-8")
        def write(self, s: str):
            if s.strip():
                self._file.write(s)
                self._file.flush()
            sys.__stdout__.write(s)
            sys.__stdout__.flush()
        def flush(self):
            self._file.flush()
            sys.__stdout__.flush()

    _original_stdout = sys.stdout
    sys.stdout = _Tee(_log_path)
    sys.stderr = sys.stdout  # alias stderr to same tee

    try:
        session = BrowserSession(base_url=args.base_url,
                                headed=os.getenv("AIVIS_HEADED") == "1").start()
        exit_code = 0
        try:
            if args.mode == "agent":
                summary = run_agent_mode(session, args.task, args.model)
                print("\n=== AGENT SUMMARY ===\n" + summary)
                session.write_report({"mode": "agent", "summary": summary})
            else:
                from scenarios import run_all_scenarios
                results = run_all_scenarios(session, test_url=args.test_url)
                report_path = session.write_report(
                    {"mode": "deterministic", "scenarios": results})
                failures = [r for r in results if r["status"] == "fail"]
                print(f"\nReport: {report_path}")
                for r in results:
                    print(f"  [{r['status'].upper():12}] {r['name']} — {r.get('detail', '')}")
                if failures:
                    exit_code = 1
        finally:
            session.stop()
    finally:
        sys.stdout = _original_stdout
        print(f"[Suite log: {_log_path}]")

    sys.exit(exit_code)


if __name__ == "__main__":
    main()
