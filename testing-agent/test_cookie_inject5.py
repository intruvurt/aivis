"""Test API calls with injected cookies - do they work?"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

storage_path = Path(__file__).parent / "storage_state.json"
with open(storage_path) as f:
    stored = json.load(f)

origins = stored.get("origins", [])
aivis_origin_data = next((o for o in origins if o["origin"] == "https://aivis.biz"), None)
local_storage_items = aivis_origin_data["localStorage"] if aivis_origin_data else []

pw = sync_playwright().start()
browser = pw.chromium.launch(headless=True)
context = browser.new_context(viewport={"width": 1440, "height": 900})

# Inject cookies
for c in stored["cookies"]:
    if c["name"] in ("aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"):
        c2 = dict(c)
        c2.pop("sameParty", None); c2.pop("priority", None)
        c2.pop("_crHasCrossSiteAncestor", None); c2.pop("partitionKey", None)
        context.add_cookies([c2])

page = context.new_page()
page.goto("https://aivis.biz/", timeout=15_000)
page.wait_for_timeout(1_000)

# Set localStorage
for item in local_storage_items:
    page.evaluate(
        f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})"
    )

# Test API calls
print("Testing API calls with injected auth:")
r = page.evaluate("""async () => {
    const res = await fetch('https://api.aivis.biz/api/user/me', {
        credentials: 'include'
    });
    return { status: res.status, ok: res.ok };
}""")
print(f"  /api/user/me: {r}")

r2 = page.evaluate("""async () => {
    const res = await fetch('https://api.aivis.biz/api/audits', {
        credentials: 'include'
    });
    return { status: res.status, ok: res.ok };
}""")
print(f"  /api/audits: {r2}")

# Check what's in the page's auth state
auth_state = page.evaluate("() => JSON.parse(localStorage.getItem('aivis_auth_session_token') || 'null')")
print(f"\nlocalStorage aivis_auth_session_token: {auth_state is not None}")

# Try the navigate with more detail
page.goto("https://aivis.biz/app/scan", timeout=15_000)
page.wait_for_timeout(4_000)
print(f"\nFinal URL: {page.url}")

# Take a screenshot
page.screenshot(path=str(Path(__file__).parent / "test5_screenshot.png"))
print(f"Screenshot: test5_screenshot.png")

browser.close()
pw.stop()
