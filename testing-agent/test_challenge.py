"""Diagnose Cloudflare challenge behavior with stored cookies."""
import json, traceback, os
from pathlib import Path

storage_path = Path(__file__).parent / "storage_state.json"
result_path = Path(__file__).parent / "test_challenge_result.txt"

try:
    with open(storage_path) as f:
        stored = json.load(f)

    from playwright.sync_api import sync_playwright

    pw = sync_playwright().start()
    browser = pw.chromium.launch(headless=True)
    context = browser.new_context(viewport={"width": 1440, "height": 900})

    # Add cookies
    auth_names = {"aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"}
    for c in stored["cookies"]:
        if c["name"] in auth_names:
            c2 = dict(c)
            c2.pop("sameParty", None); c2.pop("priority", None)
            c2.pop("_crHasCrossSiteAncestor", None); c2.pop("partitionKey", None)
            context.add_cookies([c2])

    page = context.new_page()

    # Try navigating - use a long timeout; challenge may block load events
    lines = ["Starting navigation to https://aivis.biz..."]
    try:
        # Don't wait for any event - just start navigation
        page.goto("https://aivis.biz/", timeout=30_000)
        lines.append(f"goto completed, URL: {page.url}")
    except Exception as e:
        lines.append(f"goto exception: {type(e).__name__}: {e}")
        lines.append(f"URL after exception: {page.url}")

    # Check cookies after
    cookies_after = context.cookies()
    lines.append(f"Cookies in context: {[c['name'] for c in cookies_after]}")
    lines.append(f"cf_clearance present: {any(c['name']=='cf_clearance' for c in cookies_after)}")

    # Check localStorage (inject it first)
    aivis_origin = next((o for o in stored.get("origins",[]) if o["origin"]=="https://aivis.biz"), None)
    if aivis_origin:
        page.goto("https://aivis.biz/", timeout=15_000, wait_until="domcontentloaded")
        for item in aivis_origin.get("localStorage", []):
            page.evaluate(f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})")
        lines.append(f"localStorage items: {[i['name'] for i in aivis_origin.get('localStorage', [])]}")

    # Try /app/scan
    try:
        page.goto("https://aivis.biz/app/scan", timeout=15_000, wait_until="domcontentloaded")
        lines.append(f"/app/scan URL: {page.url}")
    except Exception as e:
        lines.append(f"/app/scan exception: {type(e).__name__}: {e}")
        lines.append(f"/app/scan URL after exception: {page.url}")

    browser.close()
    pw.stop()

    result = "\n".join(lines)
    result_path.write_text(result, encoding="utf-8")
    print(result)
except Exception as e:
    err = traceback.format_exc()
    result_path.write_text(err, encoding="utf-8")
    print(err)
