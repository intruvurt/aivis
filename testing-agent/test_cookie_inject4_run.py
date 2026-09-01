"""Test complete auth injection: cookies + localStorage together."""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

log = []
def log(msg):
    print(msg, flush=True)

storage_path = Path(__file__).parent / "storage_state.json"
with open(storage_path) as f:
    stored = json.load(f)

origins = stored.get("origins", [])
aivis_origin_data = next((o for o in origins if o["origin"] == "https://aivis.biz"), None)
local_storage_items = aivis_origin_data["localStorage"] if aivis_origin_data else []

log("Starting browser...")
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
    try:
        context.add_cookies([c2])
        log(f"  Cookie {c2['name']} added OK")
    except Exception as e:
        log(f"  Cookie {c2['name']} FAILED: {e}")

page = context.new_page()
page.goto("https://aivis.biz/", timeout=15_000)
page.wait_for_timeout(1_000)

# Set ALL localStorage items
for item in local_storage_items:
    page.evaluate(
        f"localStorage.setItem({json.dumps(item['name'])}, {json.dumps(item['value'])})"
    )
log(f"Set {len(local_storage_items)} localStorage items")

page.goto("https://aivis.biz/app/scan", timeout=15_000)
page.wait_for_timeout(3_000)
log(f"URL: {page.url}")
log(f"Title: {page.title()}")

input_count = page.locator('input[placeholder="paste url"]').count()
log(f"'paste url' inputs: {input_count}")
gate_visible = page.get_by_text("Sign in to continue").is_visible()
log(f"Auth gate: {gate_visible}")

if input_count > 0:
    log("SUCCESS")
else:
    body_text = page.inner_text("body")[:300]
    log(f"Body: {body_text}")

browser.close()
pw.stop()
