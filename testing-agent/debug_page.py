"""Quick debug: dump /app/scan page HTML + input placeholders to a file."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

TARGET_URL = os.getenv("AIVIS_BASE_URL", "https://aivis.biz").rstrip("/")
STORAGE_STATE = os.getenv("AIVIS_STORAGE_STATE", "")
OUT_FILE = Path(__file__).parent / "debug_output.txt"

lines = []

with sync_playwright() as p:
    browser = p.chromium.launch(headless=False)
    context_args = {"viewport": {"width": 1440, "height": 900}}
    if STORAGE_STATE and Path(STORAGE_STATE).exists():
        context_args["storage_state"] = STORAGE_STATE
    context = browser.new_context(**context_args)
    page = context.new_page()

    lines.append(f"Navigating to {TARGET_URL}/app/scan ...")
    resp = page.goto(f"{TARGET_URL}/app/scan", wait_until="domcontentloaded")
    lines.append(f"HTTP status: {resp.status}")
    page.wait_for_timeout(5000)

    inputs = page.query_selector_all("input")
    lines.append(f"\n=== {len(inputs)} INPUT ELEMENTS FOUND ===")
    for i, inp in enumerate(inputs):
        ph = inp.get_attribute("placeholder") or ""
        name = inp.get_attribute("name") or ""
        type_ = inp.get_attribute("type") or "text"
        id_ = inp.get_attribute("id") or ""
        lines.append(f"  [{i}] type={type_} id={id_} placeholder={ph!r} name={name!r}")

    url_input = page.query_selector('input[placeholder="paste url"]')
    lines.append(f"\npaste url input found: {url_input is not None}")

    body_text = page.inner_text("body")[:500]
    lines.append(f"\n=== BODY TEXT (first 500 chars) ===\n{body_text}")

    html_path = Path(__file__).parent / "debug_page.html"
    html_path.write_text(page.content(), encoding="utf-8")
    lines.append(f"\nFull HTML saved to: {html_path}")

    browser.close()

OUT_FILE.write_text("\n".join(lines), encoding="utf-8")
print(f"Debug output written to {OUT_FILE}")
