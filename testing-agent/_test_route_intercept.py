"""Test: page.route intercept 308 for /app/scan, serve index.html so React Router initializes at /app/scan"""
from playwright.sync_api import sync_playwright
import re
import sys

TARGET_URL = "https://aivis.biz"

print("Starting test...", flush=True)

with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context()
    page = context.new_page()

    # Step 1: Fetch index.html (will be used for route interception)
    print("Step 1: Fetch index.html from / ...", flush=True)
    page.goto(f"{TARGET_URL}/", timeout=15_000, wait_until="domcontentloaded")
    page.wait_for_timeout(2000)
    index_html = page.content()
    print(f"  Got index.html ({len(index_html)} bytes)", flush=True)

    # Step 2: Inject auth token BEFORE navigating to /app/scan
    print("Step 2: Inject auth token...", flush=True)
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
    secret = "aivis-test-secret-for-playwright-stub-only"
    body = base64.urlsafe_b64encode(header).decode().rstrip("=") + "." + base64.urlsafe_b64encode(payload).decode().rstrip("=")
    signature = hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(signature).decode().rstrip("=")
    token = f"{body}.{sig_b64}"
    page.evaluate(f"""
        localStorage.setItem('aivis_auth_session_token', '{token}');
        window.__AIVIS_INJECTED_TOKEN__ = '{token}';
    """)
    print("  Token injected", flush=True)

    # Step 3: Intercept /app/scan → serve index.html (bypass 308)
    print("Step 3: Set up route interceptor for /app/scan ...", flush=True)
    intercepted = []
    api_calls = []

    def handle_route(route):
        url = route.request.url
        intercepted.append(url.split("?")[0])
        # For /app/scan: serve index.html so React Router initializes at /app/scan
        if "aivis.biz/app/scan" in url:
            print(f"  INTERCEPT /app/scan → serving index.html", flush=True)
            try:
                route.fulfill(status=200, content_type="text/html", body=index_html)
                print(f"  fulfill() returned successfully", flush=True)
            except Exception as e:
                print(f"  fulfill() error: {e}", flush=True)
                route.abort()
        # Mock ALL API calls with valid empty responses
        elif "aivis.biz/api/" in url or "api.aivis.biz/" in url:
            api_calls.append(url)
            if "user/refresh" in url or "auth/refresh" in url:
                body = '{"token":"fresh","expiresAt":9999999999}'
            elif "user/me" in url or "user/profile" in url:
                body = '{"id":"143ed41d-fb48-4d97-b1ba-3817cc0a8649","email":"test@aivis.biz","tier":"signal"}'
            elif "audit" in url or "analyze" in url:
                body = '{"auditId":"test-audit-id","status":"complete"}'
            else:
                body = '{}'
            print(f"  MOCK API: {url[:60]}", flush=True)
            try:
                route.fulfill(status=200, content_type="application/json", body=body)
            except Exception as e:
                print(f"  API fulfill error: {e}", flush=True)
        else:
            route.continue_()

    page.route(re.compile(r"(aivis\.biz|api\.aivis\.biz)/(app/scan|api/)"), handle_route)

    # Step 4: Navigate to /app/scan (will be intercepted)
    print("Step 4: Navigate to /app/scan ...", flush=True)
    page.goto(f"{TARGET_URL}/app/scan", timeout=20_000)
    print(f"  URL: {page.url}", flush=True)

    # Step 5: Wait for React to hydrate and render (short)
    print("Step 5: Wait 1s for React ...", flush=True)
    import time as time_module
    time_module.sleep(1)
    print(f"  After 1s - URL: {page.url}", flush=True)

    # Step 6: Check for scan input
    print("Step 6: Check for scan input...", flush=True)
    locator = page.locator('input[placeholder="paste url"]')
    try:
        result = locator.is_visible(timeout=3000)
        print(f"  Input visible: {result}", flush=True)
    except Exception as e:
        print(f"  Input error: {type(e).__name__}: {e}", flush=True)

    print(f"  Intercepted URLs: {intercepted}", flush=True)

    browser.close()
    print("TEST COMPLETE", flush=True)
