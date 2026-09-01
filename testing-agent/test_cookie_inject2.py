"""Check what's in localStorage for authenticated state."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

storage_path = Path(__file__).parent / "storage_state.json"
with open(storage_path) as f:
    stored = json.load(f)

# Get localStorage from stored origin
origins = stored.get("origins", [])
aivis_origin_data = next((o for o in origins if o["origin"] == "https://aivis.biz"), None)
if aivis_origin_data:
    print("LocalStorage in storage_state.json:")
    for item in aivis_origin_data.get("localStorage", []):
        print(f"  {item['name']} = {item['value'][:80]}...")

pw = sync_playwright().start()
browser = pw.chromium.launch(headless=True)
context = browser.new_context(viewport={"width": 1440, "height": 900})

# Inject cookies
cookies_to_add = []
for c in stored["cookies"]:
    if c["name"] in ("aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"):
        c2 = dict(c)
        c2.pop("sameParty", None)
        c2.pop("priority", None)
        c2.pop("_crHasCrossSiteAncestor", None)
        c2.pop("partitionKey", None)
        cookies_to_add.append(c2)

for c in cookies_to_add:
    context.add_cookies([c])

page = context.new_page()
# First go to homepage to establish origin
page.goto("https://aivis.biz/", timeout=15_000)
page.wait_for_timeout(1_000)

# Now set localStorage items from storage_state
if aivis_origin_data:
    for item in aivis_origin_data.get("localStorage", []):
        page.evaluate(
            f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})"
        )
    print("\nLocalStorage items set in browser.")

# Navigate to /app/scan
page.goto("https://aivis.biz/app/scan", timeout=15_000)
page.wait_for_timeout(3_000)
print(f"\nAfter navigation to /app/scan:")
print(f"  URL: {page.url}")
print(f"  Title: {page.title()}")
# Check for input
input_count = page.locator('input[placeholder="paste url"]').count()
print(f"  paste url input count: {input_count}")
# Check for sign-in text
signin_visible = page.get_by_text("Sign in to continue").is_visible()
print(f"  Sign in text visible: {signin_visible}")

browser.close()
pw.stop()
