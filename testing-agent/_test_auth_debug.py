"""Debug auth_precondition - check what's visible at /app/scan after 4s"""
import sys, os, time
sys.path.insert(0, os.path.dirname(__file__))

from aivis_testing_agent import BrowserSession

os.environ["AIVIS_BASE_URL"] = "https://aivis.biz"

session = BrowserSession(base_url="https://aivis.biz", headed=False).start()
try:
    # Run auth flow until URL poll confirms /app/scan
    page = session.page

    # Inject token
    session._inject_auth_token()

    # Navigate to /app/scan via window.location.assign
    page.goto("https://aivis.biz/", timeout=15_000, wait_until="domcontentloaded")
    page.evaluate("window.location.assign('/app/scan')")

    # Poll URL
    from urllib.parse import urlparse
    for i in range(20):
        pathname = urlparse(page.url).path
        print(f"[poll {i+1}/20] pathname={pathname}", flush=True)
        if pathname == "/app/scan":
            break
        page.wait_for_timeout(1_000)

    # Wait 4s for React Router
    print("URL confirmed /app/scan — waiting 4s...", flush=True)
    page.wait_for_timeout(4_000)
    print(f"URL after 4s: {page.url}", flush=True)

    # Check what's visible
    input_locator = page.locator('input[placeholder="paste url"]')
    auth_gate = page.get_by_text("Sign in to continue")

    print(f"Input visible: {input_locator.is_visible(timeout=500)}", flush=True)
    print(f"Auth gate visible: {auth_gate.is_visible(timeout=500)}", flush=True)

    # Get page text
    body = page.locator('body')
    try:
        text = body.inner_text(timeout=3000)
        print(f"Body text (300 chars): {text[:300]}", flush=True)
    except Exception as e:
        print(f"Body text error: {e}", flush=True)

    # List inputs
    inputs = page.locator('input').all()
    print(f"Input count: {len(inputs)}", flush=True)
    for i, inp in enumerate(inputs[:5]):
        try:
            ph = inp.get_attribute('placeholder') or ''
            tp = inp.get_attribute('type') or 'text'
            vis = inp.is_visible()
            print(f"  Input {i}: type={tp}, placeholder={ph!r}, visible={vis}", flush=True)
        except Exception as e:
            print(f"  Input {i}: error: {e}", flush=True)

finally:
    session.stop()
