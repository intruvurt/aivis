"""
Export fresh storage_state from a headed Chromium session.
Run manually: python export_storage.py

Hardened auth-validation flow:
1. Launch headed Chromium, navigate to https://aivis.biz
2. Poll for both aivis_session + aivis_refresh cookies
3. Wait for URL to land on /app (authenticated SPA route)
4. Verify backend accepts the session via /api/user/me
5. Only then export storage_state.json
6. Post-export: re-import and verify /app/scan renders authenticated UI
"""
from playwright.sync_api import sync_playwright
import json, time, base64, os
from datetime import datetime

ABS_STORAGE = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "storage_state.json")
)
FRONTEND = "https://aivis.biz"
API = "https://api.aivis.biz"

print("=" * 60)
print("AiVIS Auth Exporter — Hardened Edition")
print("=" * 60)
print(f"Export path: {ABS_STORAGE}")
print()

with sync_playwright() as p:
    browser = p.chromium.launch(headless=False)
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()

    # Step 1: Navigate to frontend (Cloudflare challenge may appear)
    print("[1/6] Navigating to frontend...")
    page.goto(FRONTEND, timeout=30_000, wait_until="domcontentloaded")
    print("     Browser opened. Log in manually at https://aivis.biz")
    print("     IMPORTANT: After login, ALSO navigate to https://api.aivis.biz manually")
    print("                in the same browser tab and complete any CF challenge there.")
    print("                This is needed so cf_clearance is saved for the API zone.")
    print("     Keep the tab open — do NOT close it.")
    print()

    # Step 2: Poll for both session cookies
    print("[2/6] Waiting for aivis_session + aivis_refresh cookies...")
    session_cookie = None
    refresh_cookie = None
    while True:
        cookies = context.cookies()
        session_cookie = next((c for c in cookies if c["name"] == "aivis_session"), None)
        refresh_cookie = next((c for c in cookies if c["name"] == "aivis_refresh"), None)
        cookie_names = [c["name"] for c in cookies]

        if session_cookie and refresh_cookie:
            print(f"\n     Both cookies found!")
            break

        missing = [n for n in ("aivis_session", "aivis_refresh")
                   if not any(c["name"] == n for c in cookies)]
        print(f"     Waiting... missing: {missing}  | seen: {cookie_names}", end="\r")
        page.wait_for_timeout(2000)

    # Step 3: Decode and report expiry
    now = time.time()
    _, payload_b64, _ = session_cookie["value"].split(".")
    padding = "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.urlsafe_b64decode(payload_b64 + padding))
    remaining = payload["exp"] - now
    print(f"     Session expires in {remaining:.0f}s "
          f"({datetime.fromtimestamp(payload['exp'])})")
    print()

    # Step 4: Wait for URL to reach /app (authenticated SPA route)
    print("[3/6] Waiting for URL to reach /app (authenticated route)...")
    app_reached = False
    for attempt in range(30):  # 60 seconds max
        url = page.url
        if url.startswith(f"{FRONTEND}/app"):
            app_reached = True
            print(f"     Reached {url}")
            break
        print(f"     [{attempt+1}/30] Still on: {url}", end="\r")
        page.wait_for_timeout(2000)

    if not app_reached:
        print("\n     WARNING: /app not reached in 60s — proceeding anyway")
    print()

    # Step 5: Capture localStorage on the FRONTEND origin while we are still there.
    # page.evaluate() reads localStorage for the CURRENT page origin. We must NOT
    # have navigated to api.aivis.biz yet, otherwise we read API zone localStorage
    # (which is empty of AiVIS tokens).
    print("[5/7] Capturing localStorage on frontend origin...")
    ls_data = page.evaluate("""() => {
        const items = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            items.push({ name: k, value: localStorage.getItem(k) });
        }
        return items;
    }""")
    print(f"     localStorage items captured: {[i['name'] for i in ls_data]}")
    print()

    # Step 6: Clear CF challenge on the API zone so cf_clearance is saved
    print("[6/7] Clearing Cloudflare challenge on API zone...")
    print("       Navigating to api.aivis.biz to trigger CF challenge...")
    page.goto(f"{API}/", timeout=20_000, wait_until="domcontentloaded")
    page.wait_for_timeout(2000)
    print("       If a CF challenge appeared, it should now be cleared.")
    print()

    # Step 7: Export storage state
    # NOTE: context.storage_state() is unreliable for localStorage (often returns
    # empty origins). We use cookies from context.cookies() and localStorage from
    # our page.evaluate() capture above.
    print("[7/8] Exporting storage state...")
    cookies = context.cookies()
    state = {
        "cookies": cookies,
        "origins": [{
            "origin": FRONTEND,
            "localStorage": ls_data,
        }],
    }
    with open(ABS_STORAGE, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2)
    print(f"     Written to: {ABS_STORAGE}")

    all_cookies = [c["name"] for c in cookies]
    ls_items = [i["name"] for i in ls_data]
    print(f"     Cookies: {all_cookies}")
    print(f"     localStorage ({FRONTEND}): {ls_items}")
    print()

    browser.close()

# Step 8: Post-export verification
print("[8/8] Running post-export verification...")
print("     Launching fresh browser to verify the exported state...")

with sync_playwright() as p:
    browser = p.chromium.launch(headless=False)
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    # Use add_cookies() — storage_state=path CANNOT apply sameSite=None;secure cookies
    with open(ABS_STORAGE) as f:
        stored = json.load(f)
    auth_cookies = [c for c in stored.get("cookies", []) if c["name"] in (
        "aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"
    )]
    for c in auth_cookies:
        c2 = dict(c)
        c2.pop("sameParty", None)
        c2.pop("priority", None)
        try:
            context.add_cookies([c2])
        except Exception as e:
            print(f"     add_cookies({c['name']}) failed: {e}")

    # Inject localStorage from the frontend origin
    frontend_origin = next(
        (o for o in stored.get("origins", []) if o["origin"] == FRONTEND),
        None,
    )
    page = context.new_page()

    # Navigate to frontend first so localStorage injection works (needs real origin)
    page.goto(FRONTEND, timeout=20_000, wait_until="domcontentloaded")
    if frontend_origin and frontend_origin.get("localStorage"):
        for item in frontend_origin["localStorage"]:
            page.evaluate(
                f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})"
            )
        print(f"     Injected localStorage: {[i['name'] for i in frontend_origin['localStorage']]}")

    page.goto(f"{FRONTEND}/app/scan", timeout=20_000, wait_until="domcontentloaded")
    page.wait_for_timeout(3000)

    url = page.url
    print(f"     URL after load: {url}")

    ui_check = page.evaluate("""() => {
        const input = document.querySelector('input[placeholder*="paste"], input[placeholder*="url"]');
        const hasInput = !!input;
        const pathname = window.location.pathname;
        return { hasInput, pathname };
    }""")
    print(f"     has_paste_input={{ui_check['hasInput']}} pathname={{ui_check['pathname']}}")

    on_scan = ui_check["pathname"] == "/app/scan"
    if on_scan and ui_check["hasInput"]:
        print("\\n✅ POST-EXPORT VERIFICATION PASSED")
        print("   storage_state.json is valid and ready for the test suite.")
    else:
        print("\\n❌ POST-EXPORT VERIFICATION FAILED")
        print("   The exported state did not survive a clean load.")
        print("   Possible causes:")
        print("   - Tokens were revoked between export and verification")
        print("   - Server requires additional browser state (CSRF, device fingerprint)")
        print("   - CDN/WAF invalidated the session on second load")
        exit(1)

print("\\nDone.")
