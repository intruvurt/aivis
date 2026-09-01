"""Test complete auth injection: cookies + localStorage together."""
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
cookies_to_add = []
for c in stored["cookies"]:
    if c["name"] in ("aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"):
        c2 = dict(c)
        c2.pop("sameParty", None); c2.pop("priority", None)
        c2.pop("_crHasCrossSiteAncestor", None); c2.pop("partitionKey", None)
        cookies_to_add.append(c2)

for c2 in cookies_to_add:
    context.add_cookies([c2])

page = context.new_page()
# First visit to establish origin
page.goto("https://aivis.biz/", timeout=15_000)
page.wait_for_timeout(1_000)

# Set ALL localStorage items
for item in local_storage_items:
    page.evaluate(
        f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})"
    )
print(f"Set {len(local_storage_items)} localStorage items.")

# Now navigate to /app/scan
page.goto("https://aivis.biz/app/scan", timeout=15_000)
page.wait_for_timeout(3_000)
print(f"URL: {page.url}")
print(f"Title: {page.title()}")

# Check for paste URL input
input_count = page.locator('input[placeholder="paste url"]').count()
print(f"'paste url' inputs: {input_count}")

auth_gate = page.get_by_text("Sign in to continue")
gate_visible = auth_gate.is_visible()
print(f"Auth gate visible: {gate_visible}")

if input_count > 0:
    print("\n*** SUCCESS: Authenticated scan page reached! ***")
else:
    print("\n*** STILL FAILING: input not found ***")
    # Capture page state
    body_text = page.inner_text("body")
    print(f"Body text (first 500 chars): {body_text[:500]}")

browser.close()
pw.stop()
