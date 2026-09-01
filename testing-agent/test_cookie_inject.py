"""Test if explicit cookie injection works with storage_state cookies."""
import json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

storage_path = Path(__file__).parent / "storage_state.json"
with open(storage_path) as f:
    stored = json.load(f)

cookies_to_add = []
for c in stored["cookies"]:
    if c["name"] in ("aivis_session", "aivis_refresh", "aivis_csrf", "cf_clearance"):
        c2 = dict(c)
        c2.pop("sameParty", None)
        c2.pop("priority", None)
        c2.pop("_crHasCrossSiteAncestor", None)
        c2.pop("partitionKey", None)
        cookies_to_add.append(c2)
        print(f"Prepared cookie: {c2['name']} domain={c2['domain']} sameSite={c2.get('sameSite')}")

pw = sync_playwright().start()
browser = pw.chromium.launch(headless=True)
context = browser.new_context(viewport={"width": 1440, "height": 900})

print(f"\nContext cookies BEFORE injection: {context.cookies()}")

for c in cookies_to_add:
    try:
        context.add_cookies([c])
        print(f"add_cookies({c['name']}) OK")
    except Exception as e:
        print(f"add_cookies({c['name']}) FAILED: {e}")

print(f"\nContext cookies AFTER injection: {context.cookies()}")

page = context.new_page()
page.goto("https://aivis.biz/", timeout=15_000)
page.wait_for_timeout(2_000)
print(f"\nNavigated to: {page.url}")
print(f"Page title: {page.title()}")
# Check localStorage for auth evidence
ls_auth = page.evaluate("() => JSON.parse(localStorage.getItem('aivis_auth') || 'null')")
print(f"localStorage aivis_auth: {ls_auth}")

browser.close()
pw.stop()
