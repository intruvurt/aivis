"""Debug auth_precondition - write output to file"""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))

from aivis_testing_agent import BrowserSession, _make_test_token
from urllib.parse import urlparse

OUTPUT_FILE = os.path.join(os.path.dirname(__file__), '_test_auth_debug3.out')
open(OUTPUT_FILE, 'w').close()  # clear

def log(msg):
    with open(OUTPUT_FILE, 'a', encoding='utf-8') as f:
        f.write(msg + '\n')
    print(msg, flush=True)

os.environ["AIVIS_BASE_URL"] = "https://aivis.biz"

log("[START]")
session = BrowserSession(base_url="https://aivis.biz", headed=False).start()
page = session.page

try:
    page.goto("https://aivis.biz/", timeout=15_000, wait_until="domcontentloaded")
    log("[loaded base page]")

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
    log(f"[PRE-INJECT] stored={_js_inject['stored']} win={_js_inject['windowProp']}")

    _goto_result = page.goto("https://aivis.biz/app/scan", timeout=15_000, wait_until="domcontentloaded")
    log(f"[SPA goto] status={_goto_result.status if _goto_result else 'None'} url={page.url}")

    log("[SPA] using window.location.assign(/app/scan)")
    page.evaluate("window.location.assign('/app/scan')")

    scan_url_reached = False
    for i in range(20):
        pathname = urlparse(page.url).path
        log(f"[URL poll {i+1}/20] pathname={pathname}")
        if pathname == "/app/scan":
            scan_url_reached = True
            break
        page.wait_for_timeout(1_000)

    if scan_url_reached:
        log(f"[SPA] URL confirmed /app/scan -- waiting 4s for React Router...")
        page.wait_for_timeout(4_000)
        log(f"[after 4s] url={page.url}")

        input_locator = page.locator('input[placeholder="paste url"]')
        auth_gate_locator = page.get_by_text("Sign in to continue")
        found_paste_input = False
        for j in range(20):
            try:
                vis = input_locator.is_visible(timeout=500)
                log(f"[input poll {j+1}/20] is_visible={vis}")
                if vis:
                    found_paste_input = True
                    log(f"[input poll {j+1}/20] INPUT FOUND!")
                    break
            except Exception as ex:
                log(f"[input poll {j+1}/20] error: {ex}")
            page.wait_for_timeout(1_000)

        if found_paste_input:
            log("[RESULT] AUTHENTICATED -- paste-url input found!")
        else:
            try:
                auth_vis = auth_gate_locator.is_visible(timeout=500)
                log(f"[RESULT] auth gate visible: {auth_vis}")
            except Exception as ex:
                log(f"[RESULT] auth gate check error: {ex}")
            try:
                text = page.locator('body').inner_text(timeout=3000)
                log(f"Body text (500): {text[:500]}")
            except Exception as ex:
                log(f"Body text error: {ex}")
    else:
        log(f"[RESULT] URL never reached /app/scan -- final URL={page.url}")

finally:
    try:
        session.stop()
    except:
        pass
    log("[DONE]")
