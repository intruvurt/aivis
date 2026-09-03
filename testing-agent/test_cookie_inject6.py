"""Test API auth - try correct /api/users/me endpoint"""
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

print("Testing API calls:")
for ep in ["/api/users/me", "/api/user/refresh", "/api/user/quota"]:
    r = page.evaluate(f"""async () => {{
        const res = await fetch('https://api.aivis.biz{ep}', {{
            credentials: 'include'
        }});
        const text = await res.text();
        const result = Object.assign({{}}, {{
            status: res.status,
            ok: res.ok,
            body: text.slice(0, 200)
        }});
        return result;
    }}""")
    print(f"  {ep}: {r}")

# Check authStore behavior
print("\nAuthStore state after navigation:")
page.goto("https://aivis.biz/app/scan", timeout=15_000)
page.wait_for_timeout(4_000)
print(f"  URL: {page.url}")
ls_keys = page.evaluate("() => Object.keys(localStorage)")
print(f"  localStorage keys: {ls_keys}")
auth_token = page.evaluate("() => localStorage.getItem('aivis_auth_session_token')")
print(f"  aivis_auth_session_token present: {auth_token is not None}")

# Check session cookie
cookies = context.cookies()
session = next((c for c in cookies if c["name"] == "aivis_session"), None)
print(f"  aivis_session cookie present: {session is not None}")
if session:
    print(f"    value starts with: {session['value'][:30]}...")

browser.close()
pw.stop()
