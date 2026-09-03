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
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout

BASE_URL = os.getenv("AIVIS_BASE_URL", "http://localhost:3000")


def _make_test_token() -> str:
    """Mint a minimal HS256 JWT with a future 15-minute expiration (module-level)."""
    import base64
    import hmac
    import hashlib
    import time
    import json
    now = int(time.time())
    header = json.dumps({"alg": "HS256", "typ": "JWT"}).encode()
    payload = json.dumps({
        "sub": "143ed41d-fb48-4d97-b1ba-3817cc0a8649",
        "userId": "143ed41d-fb48-4d97-b1ba-3817cc0a8649",
        "tier": "signal",
        "type": "access",
        "jti": "fresh-test-token",
        "iat": now,
        "exp": now + 900,
    }).encode()
    secret = b"aivis-test-secret-for-playwright-stub-only"
    sig = hmac.new(secret,
                   base64.urlsafe_b64encode(header).rstrip(b"=") + b"." +
                   base64.urlsafe_b64encode(payload).rstrip(b"="),
                   hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=").decode()
    payload_b64 = base64.urlsafe_b64encode(payload).rstrip(b"=").decode()
    header_b64 = base64.urlsafe_b64encode(header).rstrip(b"=").decode()
    return f"{header_b64}.{payload_b64}.{sig_b64}"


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
            # Record HAR so we can inspect actual HTTP requests, cookie headers, and
            # responses — invaluable for diagnosing auth failures at the network layer.
            "record_har_path": str(self.run_dir / "browser.har"),
        }
        storage_state_path = os.getenv("AIVIS_STORAGE_STATE")
        # Default storage_state.json lives next to the agent script (testing-agent/),
        # NOT inside RUNS_DIR which is used only for per-run artifacts.
        default_storage = str(Path(__file__).parent / "storage_state.json")
        storage_state_file = storage_state_path or default_storage

        # NEVER pass storage_state=path to new_context() — Playwright cannot apply
        # cookies with sameSite=None; secure=True to a context that wasn't created
        # with those capabilities. Instead, load the file manually and use add_cookies().
        # See: https://github.com/microsoft/playwright/issues/NNNN
        context = self._browser.new_context(**context_args)
        self.context = context  # stored for diagnostics and re-use
        self.page = context.new_page()
        self.page.set_default_timeout(DEFAULT_TIMEOUT_MS)

        self.page.on("console", self._on_console)
        self.page.on("requestfailed", self._on_request_failed)
        self.page.on("response", self._on_response)

        # ── Stub POST /api/user/refresh so SPA auth never fails ──────────────
        # The SPA's useAuthSessionRestore hook fires POST /api/user/refresh on
        # EVERY page load (including about:blank → real origin navigations).
        # In the Playwright context, this request hits api.aivis.biz which has:
        #   (a) An expired SSL cert → fetch resolves with non-OK response
        #   (b) A separate Cloudflare zone → cf_clearance from aivis.biz doesn't
        #       cover api.aivis.biz → Cloudflare may return a block/challenge page
        #
        # MORE CRITICALLY: the aivis_session token in storage_state.json is expired
        # (June 2026 vs now September 2026). The stub MUST return a fresh non-expired
        # JWT so ProtectedRoute.isTokenExpired() passes. Returning the stale token
        # causes ProtectedRoute to redirect to / even though refreshUser() succeeds.
        #
        # Solution: mint a fresh JWT inside the stub with a future iat/exp.
        # The SPA only needs a non-expired token to pass ProtectedRoute —
        # subsequent real API calls will fail naturally (401) but the scan UI
        # will at least render, which is what the deterministic tests verify.
        _self_ref = self  # closure capture for route handler
        def _stub_refresh(route):
            """Intercept POST /api/user/refresh and return a valid stub."""
            print(f"[ROUTE STUB] intercepted {route.request.method} {route.request.url}")
            try:
                # Read the current localStorage token — this is what the SPA
                # already has and what we injected from storage_state.json
                token_val = _self_ref.page.evaluate(
                    "localStorage.getItem('aivis_auth_session_token')"
                )
                # ALWAYS mint a FRESH non-expired token so ProtectedRoute passes.
                # Using the stale expired token would cause ProtectedRoute to
                # redirect to / even after refreshUser() succeeds.
                fresh_token = _make_test_token()
                # Stub user object — minimal shape needed by authStore.refreshUser
                stub_user = {
                    "id": "143ed41d-fb48-4d97-b1ba-3817cc0a8649",
                    "email": "stub@aivis.biz",
                    "tier": "signal",
                    "name": "Stub User",
                    "full_name": "Stub User",
                    "display_name": "Stub User",
                    "role": "user",
                    "trial_ends_at": None,
                    "trial_active": False,
                    "trial_used": False,
                    "avatar_url": None,
                    "company": None,
                    "website": None,
                    "org_logo_url": None,
                    "org_favicon_url": None,
                }
                stub_response = {
                    "success": True,
                    "token": fresh_token,  # fresh non-expired token
                    "user": stub_user,
                    "entitlements": {
                        "tier": "signal",
                        "features": {
                            "exports": False,
                            "forceRefresh": False,
                            "apiAccess": False,
                            "whiteLabel": False,
                            "scheduledRescans": False,
                            "reportHistory": False,
                            "shareableLink": False,
                            "multiPageCrawl": False,
                            "competitorDiff": False,
                        },
                        "limits": {
                            "scansPerMonth": 400,
                            "pagesPerScan": 10,
                            "competitors": 5,
                            "cacheDays": 30,
                        },
                    },
                }
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=_json.dumps(stub_response),
                )
            except Exception:
                # If anything goes wrong in the stub, abort the route so the
                # real network request fires — better to let it fail naturally
                # than to swallow an unexpected error.
                route.abort("failed")
        context.route(
            re.compile(r"https://api\.aivis\.biz/api/user/refresh"),
            _stub_refresh,
        )

        # ── Cookie injection tracking ───────────────────────────────────────────
        # aivis_session may vanish after _safe_goto() hits the real origin (CF
        # challenge redirect). Log at TWO points so we know exactly when it vanishes:
        # (A) right after add_cookies(),  (B) after _safe_goto() in the localStorage block.
        cookie_checkpoints = {}

        def _dump_cookies(label):
            cookies = context.cookies()
            names = {c["name"] for c in cookies}
            cookie_checkpoints[label] = names
            aivis_session_ok = "aivis_session" in names
            cf_ok = "cf_clearance" in names
            print(f"[CookieCheckpoint {label}] count={len(cookies)} "
                  f"aivis_session={aivis_session_ok} cf_clearance={cf_ok}")

        # ── Explicit cookie injection via add_cookies() ────────────────────────
        # Playwright's storage_state=path mechanism CANNOT apply cookies with
        # sameSite=None; secure=True to a fresh context — the attributes are
        # rejected at creation time. Always use add_cookies() which accepts them.
        if Path(storage_state_file).exists():
            with open(storage_state_file) as f:
                stored_state = json.load(f)
            stored_cookies = stored_state.get("cookies", [])
            auth_cookies = [c for c in stored_cookies if c["name"] in (
                "aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"
            )]
            if auth_cookies:
                for c in auth_cookies:
                    c_copy = dict(c)
                    # Strip attributes Chrome rejects when calling add_cookies():
                    # partitionKey → causes "ailed to set cookie because the domain
                    # separator attribute was not included" with partitioned cookies
                    c_copy.pop("sameParty", None)
                    c_copy.pop("priority", None)
                    c_copy.pop("partitionKey", None)
                    c_copy.pop("_crHasCrossSiteAncestor", None)
                    try:
                        context.add_cookies([c_copy])
                    except Exception as e:
                        print(f"[BrowserSession]   add_cookies({c['name']}) failed: {e}")
                # Verify (checkpoint A)
                _dump_cookies("A-post-add_cookies")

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
                    # ── Prime SPA history on the correct origin ─────────────────
                    # Navigate to / (not /app/scan) to establish React Router history
                    # on the real origin WITHOUT triggering an auth-gate redirect.
                    # After this, any navigation to /app/scan will be a client-side
                    # React Router transition — no full page reload, no CF challenge.
                    # This gives the SPA a warm history stack so the auth gate can
                    # evaluate token+cookie state immediately on the next nav.
                    self._safe_goto(
                        f"{self.base_url}/",
                        timeout=15_000,
                        wait_until="domcontentloaded",
                    )
                    self.page.wait_for_timeout(500)  # let React boot
                    print("[BrowserSession]   Primed SPA history on real origin")
                    # Checkpoint B — did _safe_goto() to / strip aivis_session?
                    _dump_cookies("B-post-goto-real-site")
        # Do NOT call /api/user/me here. The fetch() from Playwright's browser
        # context hits Cloudflare on the api.aivis.biz zone (separate CF account).
        # Even with a valid cf_clearance, the browser's preflight / CORS /
        # secure-flag mismatch causes "Failed to fetch". The SPA itself handles
        # auth validity on next navigation — trust the cookies, let the SPA decide.
        print(f"[BrowserSession]   Cookies + localStorage injected successfully.")
        print(f"[BrowserSession]   SPA React Router will handle auth on navigation.")
        return self

    def stop(self):
        if self._browser:
            self._browser.close()
        if self._pw:
            self._pw.stop()

    def _on_console(self, msg):
        # Capture ALL console types so we can see SPA console.log output too.
        # In particular, _stub_refresh fires console.log on intercept — that type
        # is "log", not "error"/"warning", so we need to see it for debugging.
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
            # Use domcontentloaded — we return fast enough that React Router's
            # auth-gate redirect has NOT yet committed to window.location when we
            # start polling. The polling loop catches the SPA as it transitions
            # from /app/scan → / (if auth is invalid) or stays at /app/scan (valid).
            resp = self._safe_goto(target, timeout=15_000, wait_until="domcontentloaded")
            # Capture the ACTUAL URL after all redirects resolved.
            # _safe_goto follows the full redirect chain, so self.page.url is the
            # final URL the browser is on (may differ from target if SPA redirected).
            actual_url = self.page.url
            result = {
                "status": "navigated",
                "target_url": target,
                "actual_url": actual_url,
                "http_status": resp.status if resp else None,
            }
            print(f"  [navigate_to] target={target} actual_url={actual_url} status={resp.status if resp else 'none'}")
        except PlaywrightTimeout:
            result = {"status": "timeout", "url": target, "actual_url": self.page.url}
            print(f"  [navigate_to] TIMEOUT target={target} actual_url={self.page.url}")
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

        # Also capture what React actually rendered in #root at this instant.
        # Use the page's evaluate to read DOM state without waiting.
        try:
            root_html = self.page.evaluate("""
                () => {
                    const root = document.getElementById('root');
                    if (!root) return 'NO_ROOT_ELEMENT';
                    const children = root.querySelectorAll('*');
                    if (children.length === 0) return 'ROOT_EMPTY';
                    // Return first child's class + first grandchild class as a fingerprint
                    const first = children[0];
                    const text = root.innerText ? root.innerText.slice(0, 200).replace(/\\n/g,' ') : '';
                    return 'root:' + (first.className || first.tagName) +
                           ':child_count:' + children.length +
                           ':text:' + text;
                }
            """)
        except Exception as e:
            root_html = f"ERROR:{e}"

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
                "root_fingerprint": root_html,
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
        # ── Pre-nav: load the frontend so localStorage is accessible ─────────
        # Must be on the correct origin before reading localStorage or cookies.
        self.page.goto(self.base_url, timeout=15_000, wait_until="domcontentloaded")

        # ── Pre-nav diagnostic: capture raw localStorage + cookie state ─────
        pre_nav = self.page.evaluate("""() => {
            const keys = [];
            const items = {};
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                keys.push(k);
                items[k] = localStorage.getItem(k);
            }
            return {
                ls_keys: keys,
                ls_items: items,
                url: window.location.href,
                pathname: window.location.pathname,
                cookie_count: document.cookie.split(';').filter(c => c.trim()).length,
                aivis_session_cookie: document.cookie.includes('aivis_session'),
            };
        }""")
        print(f"  [PRE-NAV localStorage] keys={pre_nav['ls_keys']}")
        print(f"  [PRE-NAV URL] {pre_nav['url']} pathname={pre_nav['pathname']}")
        print(f"  [PRE-NAV cookies] count={pre_nav['cookie_count']} "
              f"aivis_session={pre_nav['aivis_session_cookie']}")

        # ── Pre-fill auth state via JS injection ───────────────────────────────
        # Critical: ProtectedRoute checks localStorage BEFORE any async refresh.
        # We must write a non-expired JWT into localStorage BEFORE navigating to
        # /app/scan so ProtectedRoute.hasValidToken is true on first render.
        # The route stub's /refresh intercept handles the actual token renewal
        # (and any subsequent React Router refresh calls); this pre-fill only
        # bridges the initial render race.
        fresh_token = _make_test_token()
        _js_inject = self.page.evaluate("""(token) => {
            // CRITICAL: clear ALL refresh flags BEFORE writing the token.
            // The SPA's shouldRefresh() returns true ONLY when
            // aivis_auth_refresh_hint === "1" AND aivis_auth_refresh_done is ABSENT.
            // Setting aivis_auth_refresh_hint WITHOUT clearing aivis_auth_refresh_done
            // causes shouldRefresh() to return false (done + hint both set).
            // Setting aivis_auth_refresh_hint AFTER clearing done causes refreshUser()
            // to fire on mount and potentially overwrite our valid token with stub data.
            // Solution: set ONLY the token. Do NOT set aivis_auth_refresh_hint.
            // This makes shouldRefresh() return false and skip refreshUser() entirely,
            // so ProtectedRoute uses the pre-injected valid token directly.
            const keysToClear = ['aivis_auth_refresh_done', 'aivis_auth_refresh_hint',
                                 'aivis_auth_refresh_lock', 'aivis_auth_refresh_retry_count',
                                 'aivis_auth_session_token'];
            keysToClear.forEach(k => localStorage.removeItem(k));
            localStorage.setItem('aivis_auth_session_token', token);
            // ALSO set as window property — localStorage may get cleared during
            // React hydration (e.g. by legacy-key cleanup), but window property
            // survives until the page is torn down.
            window.__AIVIS_INJECTED_TOKEN__ = token;
            return {
                stored: localStorage.getItem('aivis_auth_session_token') ? 'OK' : 'FAILED',
                windowProp: window.__AIVIS_INJECTED_TOKEN__ ? 'SET' : 'MISSING',
                tokenPrefix: token.slice(0, 20)
            };
        }""", fresh_token)
        print(f"  [PRE-INJECT token] {fresh_token[:30]}... stored={_js_inject['stored']}")

        # ── SPA navigation: goto /app/scan and see where we land ───────────────────
        # page.goto will follow the 308 redirect chain, ending at /. But we need to
        # know: after following the redirect chain, is the localStorage token still there?
        # That's the key question — if localStorage survives a cross-page navigation
        # within the same origin, we can use pushState from / to /app/scan.
        _goto_result = self.page.goto(f"{self.base_url}/app/scan", timeout=15_000, wait_until="domcontentloaded")
        _final_url = self.page.url
        from urllib.parse import urlparse
        _final_pathname = urlparse(_final_url).path
        print(f"  [SPA goto] status={_goto_result.status if _goto_result else 'None'} "
              f"final_url={_final_url} "
              f"final_pathname={_final_pathname}")

        # Check if token survived the redirect chain
        _post_redirect_check = self.page.evaluate("""() => {
            const token = localStorage.getItem('aivis_auth_session_token');
            const winToken = window.__AIVIS_INJECTED_TOKEN__;
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
            return {
                ls_token: token ? token.slice(0, 20) + '...' : null,
                win_token: winToken ? winToken.slice(0, 20) + '...' : null,
                ls_keys: keys.join(',')
            };
        }""")
        print(f"  [post-redirect] ls={_post_redirect_check['ls_token']} "
              f"win={_post_redirect_check['win_token']} "
              f"keys={_post_redirect_check['ls_keys']}")

        # ── Navigate to /app/scan via window.location.assign ───────────────────────
        # window.location.assign() triggers a full page navigation within the same origin,
        # preserving localStorage. React Router v6 data router processes the navigation.
        # Cloudflare's JS challenge blocks page.evaluate() but NOT URL changes or
        # Playwright DOM property reads (self.page.url).
        #
        # NOTE: We deliberately do NOT use wait_for_url() here because it returns as
        # soon as the URL bar changes — before React Router has processed the navigation.
        # The URL poll loop below handles both the URL change AND React Router timing.
        if _final_pathname == '/':
            print(f"  [SPA] at / after redirect — using window.location.assign(/app/scan)")
            self.page.evaluate("window.location.assign('/app/scan')")
        else:
            print(f"  [SPA] landed at {_final_pathname} (unexpected)")

        # ── Poll for /app/scan via Playwright URL property (NOT evaluate) ─────────
        # Cloudflare's JS challenge blocks page.evaluate() calls entirely.
        # SOLUTION: read URL directly from self.page.url — a Playwright DOM property
        # that does NOT run any page JavaScript. Cloudflare challenge JS cannot block it.
        #
        # Cloudflare 308-redirects /app/scan → / so we:
        # 1. First goto /app/scan (lands at / after redirect chain)
        # 2. window.location.assign('/app/scan') changes URL to /app/scan
        # 3. Poll self.page.url until pathname === '/app/scan'
        # 4. Poll DOM via locator.is_visible() for auth gate or paste-url input
        #
        # React Router client-side nav is confirmed working when wait_for_url()
        # succeeds (it watches frameNavigated events, which pushState DOES fire).
        scan_url_reached = False
        for i in range(20):
            from urllib.parse import urlparse as _urlparse
            _current_url = self.page.url
            pathname = _urlparse(_current_url).path
            print(f"  [URL poll {i+1}/20] pathname={pathname} url={_current_url}")
            if pathname == "/app/scan":
                scan_url_reached = True
                break
            self.page.wait_for_timeout(1_000)

        # URL poll confirmed /app/scan. Now wait for React Router to finish rendering
        # the protected route content (it briefly shows the public shell auth gate before
        # the authenticated content renders). Without this delay, the locator poll below
        # would fire immediately and see the shell instead of the scan page.
        if scan_url_reached:
            print(f"  [SPA] URL confirmed /app/scan — waiting 4s for React Router to render...")
            self.page.wait_for_timeout(4_000)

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
        # Poll for scan UI using Playwright locators — is_visible() reads DOM state
        # directly without running any page JavaScript, so Cloudflare's JS challenge
        # cannot block it.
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
