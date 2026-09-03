"""Debug auth_precondition - capture complete output"""
import sys, os, time
sys.path.insert(0, os.path.dirname(__file__))

from aivis_testing_agent import BrowserSession, _make_test_token

os.environ["AIVIS_BASE_URL"] = "https://aivis.biz"

session = BrowserSession(base_url="https://aivis.biz", headed=False).start()
page = session.page

# Load base page
page.goto("https://aivis.biz/", timeout=15_000, wait_until="domcontentloaded")

# Inject token
fresh_token = _make_test_token()
_js_inject = page.evaluate("""(token) => {
    const keysToClear = ['aivis_auth_refresh_done', 'aivis_auth_refresh_hint',
                         'aivis_auth_refresh_lock', 'aivis_auth_refresh_retry_count',
                         'aivis_auth_session_token'];
    keysToClear.forEach(k => localStorage.removeItem(k));
    localStorage.setItem('aivis_auth_session_token', token);
    window.__AIVIS_INJECTED_TOKEN__ = token;
    return {
        stored: localStorage.getItem('aivis_auth_session_token') ? 'OK' : 'FAILED',
        windowProp: window.__AIVIS_INJECTED_TOKEN__ ? 'SET' : 'MISSING',
    };
}""", fresh_token)
print(f"[PRE-INJECT] stored={_js_inject['stored']} win={_js_inject['windowProp']}")

# SPA navigation
_goto_result = page.goto("https://aivis.biz/app/scan", timeout=15_000, wait_until="domcontentloaded")
print(f"[SPA goto] status={_goto_result.status if _goto_result else 'None'} url={page.url}")

# window.location.assign
print("[SPA] using window.location.assign(/app/scan)")
page.evaluate("window.location.assign('/app/scan')")

# Poll URL
from urllib.parse import urlparse
for i in range(20):
    pathname = urlparse(page.url).path
    print(f"[URL poll {i+1}/20] pathname={pathname}", flush=True)
    if pathname == "/app/scan":
        break
    page.wait_for_timeout(1_000)

if pathname == "/app/scan":
    print(f"[SPA] URL confirmed /app/scan — waiting 4s for React Router...")
    page.wait_for_timeout(4_000)
    print(f"[after 4s] url={page.url}", flush=True)

    # Poll for scan UI
    input_locator = page.locator('input[placeholder="paste url"]')
    auth_gate_locator = page.get_by_text("Sign in to continue")
    found_paste_input = False
    for j in range(20):
        if input_locator.is_visible(timeout=500):
            found_paste_input = True
            print(f"[input poll {j+1}/20] INPUT FOUND!", flush=True)
            break
        if j < 3:
            print(f"[input poll {j+1}/20] not visible yet", flush=True)
        page.wait_for_timeout(1_000)

    if found_paste_input:
        print("[RESULT] AUTHENTICATED — paste-url input found!")
    elif auth_gate_locator.is_visible(timeout=500):
        print("[RESULT] AUTH REQUIRED — auth gate visible")
    else:
        print(f"[RESULT] UNKNOWN — input not found, auth gate not found. URL={page.url}")
        # Show what IS visible
        try:
            text = page.locator('body').inner_text(timeout=3000)
            print(f"Body text (500): {text[:500]}", flush=True)
        except Exception as e:
            print(f"Body text error: {e}", flush=True)
else:
    print(f"[RESULT] URL never reached /app/scan — final URL={page.url}")

session.stop()
print("[DONE]")
