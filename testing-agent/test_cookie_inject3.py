"""Test: does localStorage alone drive auth, or does it need cookies?"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

storage_path = Path(__file__).parent / "storage_state.json"
with open(storage_path) as f:
    stored = json.load(f)

origins = stored.get("origins", [])
aivis_origin_data = next((o for o in origins if o["origin"] == "https://aivis.biz"), None)

pw = sync_playwright().start()
browser = pw.chromium.launch(headless=True)
context = browser.new_context(viewport={"width": 1440, "height": 900})
page = context.new_page()

# Go to homepage first (establish origin for localStorage)
page.goto("https://aivis.biz/", timeout=15_000)
page.wait_for_timeout(1_000)

# Set localStorage items
if aivis_origin_data:
    for item in aivis_origin_data.get("localStorage", []):
        page.evaluate(
            f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})"
        )
    print("localStorage items set.")
    # Print auth items
    auth_items = [(item['name'], item['value'][:50]) for item in aivis_origin_data.get("localStorage", []) if 'auth' in item['name'].lower()]
    print(f"Auth localStorage items: {auth_items}")

# Navigate to /app/scan
page.goto("https://aivis.biz/app/scan", timeout=15_000)
page.wait_for_timeout(2_000)
print(f"\nURL after /app/scan: {page.url}")

# Check cookies in browser
cookies = context.cookies()
print(f"\nCookies in context ({len(cookies)}):")
for c in cookies:
    print(f"  {c['name']} = {c['value'][:30]}...")

# Now add cookies and try again
for c in stored["cookies"]:
    if c["name"] in ("aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"):
        c2 = dict(c)
        c2.pop("sameParty", None); c2.pop("priority", None)
        c2.pop("_crHasCrossSiteAncestor", None); c2.pop("partitionKey", None)
        try:
            context.add_cookies([c2])
        except Exception as e:
            print(f"add_cookies({c['name']}) failed: {e}")

# Try navigating again
page2 = context.new_page()
page2.goto("https://aivis.biz/app/scan", timeout=15_000)
page2.wait_for_timeout(2_000)
print(f"\nWith cookies added, new page URL: {page2.url}")

browser.close()
pw.stop()
