"""Minimal API auth test with full error capture."""
import json, traceback, sys
from pathlib import Path

storage_path = Path(__file__).parent / "storage_state.json"
result_path = Path(__file__).parent / "test_api_result.txt"

try:
    with open(storage_path) as f:
        stored = json.load(f)

    origins = stored.get("origins", [])
    aivis_origin_data = next((o for o in origins if o["origin"] == "https://aivis.biz"), None)
    local_storage_items = aivis_origin_data["localStorage"] if aivis_origin_data else []

    from playwright.sync_api import sync_playwright

    pw = sync_playwright().start()
    browser = pw.chromium.launch(headless=True)
    context = browser.new_context(viewport={"width": 1440, "height": 900})

    for c in stored["cookies"]:
        if c["name"] in ("aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"):
            c2 = dict(c)
            c2.pop("sameParty", None); c2.pop("priority", None)
            c2.pop("_crHasCrossSiteAncestor", None); c2.pop("partitionKey", None)
            context.add_cookies([c2])

    page = context.new_page()
    page.goto("https://aivis.biz/", timeout=15_000)
    page.wait_for_timeout(1_000)

    for item in local_storage_items:
        page.evaluate(
            f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})"
        )

    lines = []
    lines.append("=== API auth test ===")

    # Test /api/user/refresh (the actual endpoint)
    r = page.evaluate("""async () => {
        const res = await fetch('https://api.aivis.biz/api/user/refresh', {
            method: 'POST',
            credentials: 'include'
        });
        const text = await res.text();
        return { status: res.status, ok: res.ok, body: text.slice(0, 300) };
    }""")
    lines.append(f"/api/user/refresh: {r}")

    # Navigate to scan page
    page.goto("https://aivis.biz/app/scan", timeout=15_000)
    page.wait_for_timeout(4_000)
    lines.append(f"URL after /app/scan: {page.url}")

    # Check localStorage keys
    ls_keys = page.evaluate("() => Object.keys(localStorage)")
    lines.append(f"localStorage keys: {ls_keys}")

    # Check cookies
    cookies = context.cookies()
    lines.append(f"Cookies in context: {[c['name'] for c in cookies]}")

    browser.close()
    pw.stop()

    result = "\n".join(lines)
    result_path.write_text(result, encoding="utf-8")
    print(result)
except Exception as e:
    err = traceback.format_exc()
    result_path.write_text(err, encoding="utf-8")
    print(err)
