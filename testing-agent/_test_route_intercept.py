"""Test: navigate to /, inject auth, use React Router pushState to reach /app/scan"""
from playwright.sync_api import sync_playwright
import sys

TARGET_URL = "https://aivis.biz"

print("Starting test...", flush=True)

with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context()
    page = context.new_page()

    # Step 1: Navigate to / (no 308, serves index.html)
    print("Step 1: Navigate to / ...", flush=True)
    page.goto(f"{TARGET_URL}/", timeout=15_000, wait_until="domcontentloaded")
    page.wait_for_timeout(3000)
    print(f"  URL: {page.url}", flush=True)

    # Step 2: Inject auth token
    print("Step 2: Inject auth token...", flush=True)
    # HS256 JWT for test user
    import time
    import jwt
    payload = {
        "sub": "test-user-id-123",
        "email": "test@aivis.biz",
        "iat": int(time.time()),
        "exp": int(time.time()) + 3600
    }
    token = jwt.encode(payload, "aivis-test-secret-for-playwright-stub-only", algorithm="HS256")
    page.evaluate(f"""
        localStorage.setItem('aivis_auth_session_token', '{token}');
        window.__AIVIS_INJECTED_TOKEN__ = '{token}';
    """)
    page.evaluate("window.dispatchEvent(new StorageEvent('storage', {key: 'aivis_auth_session_token'}))")
    print("  Token injected", flush=True)

    # Step 3: React Router client-side nav to /app/scan
    print("Step 3: React Router pushState to /app/scan...", flush=True)
    # Use history.pushState then trigger a custom event React Router listens to
    page.evaluate("""
        window.history.pushState({}, '', '/app/scan');
        window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    """)
    page.wait_for_timeout(4000)
    print(f"  URL: {page.url}", flush=True)

    # Step 4: Check for input
    print("Step 4: Check for scan input...", flush=True)
    locator = page.locator('input[placeholder="paste url"]')
    try:
        result = locator.is_visible(timeout=3000)
        print(f"  Input visible: {result}", flush=True)
    except Exception as e:
        print(f"  Input error: {type(e).__name__}: {e}", flush=True)

    browser.close()
    print("TEST COMPLETE", flush=True)
