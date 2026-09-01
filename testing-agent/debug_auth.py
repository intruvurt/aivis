"""Diagnose: why does /app/scan redirect to / despite valid storage_state?"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

TARGET_URL = os.getenv("AIVIS_BASE_URL", "https://aivis.biz").rstrip("/")
STORAGE_STATE = os.getenv("AIVIS_STORAGE_STATE", "")
OUT = Path(__file__).parent / "debug_auth.txt"
lines = []

with sync_playwright() as p:
    browser = p.chromium.launch(headless=False)
    context_args = {"viewport": {"width": 1440, "height": 900}}
    if STORAGE_STATE and Path(STORAGE_STATE).exists():
        context_args["storage_state"] = STORAGE_STATE
        lines.append(f"Using storage state: {STORAGE_STATE}")
    else:
        lines.append("NO STORAGE STATE — will do fresh browser")

    context = browser.new_context(**context_args)
    page = context.new_page()

    # Track all requests/responses
    responses = []
    def on_response(resp):
        if "/app/scan" in resp.url or resp.url == TARGET_URL + "/":
            responses.append({
                "url": resp.url,
                "status": resp.status,
                "headers": dict(resp.headers),
            })
    page.on("response", on_response)

    lines.append(f"\nNavigating to {TARGET_URL}/app/scan ...")
    resp = page.goto(f"{TARGET_URL}/app/scan", wait_until="domcontentloaded", timeout=15000)
    page.wait_for_timeout(5000)
    lines.append(f"Final URL after nav: {page.url}")
    lines.append(f"HTTP status: {resp.status}")
    lines.append(f"Final URL after nav: {page.url}")
    lines.append(f"HTTP status: {resp.status}")

    # Print relevant responses
    for r in responses:
        lines.append(f"\n=== Response: {r['url']} ===")
        lines.append(f"  Status: {r['status']}")
        h = r["headers"]
        # Print relevant headers (lowercase keys)
        for k in ["location", "content-type", "set-cookie", "cf-ray", "server"]:
            if k in h:
                lines.append(f"  {k}: {h[k]}")

    # Check cookies AFTER navigation
    cookies = context.cookies()
    lines.append(f"\n=== Cookies after navigation ({len(cookies)}) ===")
    for c in cookies:
        lines.append(f"  {c['name']}={c['value'][:30] if len(c['value']) > 30 else c['value']} domain={c['domain']} sameSite={c.get('sameSite')} secure={c['secure']}")

    # Check localStorage
    ls = page.evaluate("() => Object.keys(localStorage)")
    lines.append(f"\n=== localStorage keys: {ls} ===")

    # Body text
    body_text = page.inner_text("body")[:300]
    lines.append(f"\n=== BODY TEXT ===\n{body_text}")

    browser.close()

OUT.write_text("\n".join(lines), encoding="utf-8")
print(f"Written to {OUT}")
