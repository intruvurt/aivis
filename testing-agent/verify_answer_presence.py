"""
Verify /app/answer-presence tab switching works.
Runs against prod (aivis.biz). Requires AIVIS_STORAGE_STATE env var pointing
to a saved Playwright auth state JSON, or falls back to unauthenticated check
of the public page structure.
"""
import os, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE_URL = os.getenv("AIVIS_BASE_URL", "https://aivis.biz")
STORAGE = os.getenv("AIVIS_STORAGE_STATE", "")
HEADED = os.getenv("AIVIS_HEADED", "") == "1"
OUT = Path("runs/verify_answer_presence")
OUT.mkdir(parents=True, exist_ok=True)

errors = []

def capture(page, name):
    path = str(OUT / f"{name}.png")
    page.screenshot(path=path, full_page=False)
    return path

def collect_console(page):
    msgs = []
    page.on("console", lambda m: msgs.append({"type": m.type, "text": m.text}) if m.type in ("error", "warning") else None)
    return msgs

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=not HEADED)
    ctx_args = {"viewport": {"width": 1280, "height": 800}}
    if STORAGE and Path(STORAGE).exists():
        ctx_args["storage_state"] = STORAGE
        print(f"✅ Using auth state: {STORAGE}")
    else:
        print("⚠️  No auth state — will check redirect/login page behaviour only")

    ctx = browser.new_context(**ctx_args)
    page = ctx.new_page()
    console_msgs = collect_console(page)

    # Step 1: navigate
    print(f"\n[1] Navigating to {BASE_URL}/app/answer-presence")
    page.goto(f"{BASE_URL}/app/answer-presence", wait_until="networkidle", timeout=30000)
    shot1 = capture(page, "01_initial_load")
    print(f"    URL after nav: {page.url}")
    print(f"    Screenshot: {shot1}")

    # Detect redirect to login
    if "/login" in page.url or "/auth" in page.url:
        print("⚠️  Redirected to login — no auth state available; testing public surface only")
        # Check page title / no crash
        title = page.title()
        print(f"    Login page title: {title}")
        print("\n[RESULT] BLOCKED — need AIVIS_STORAGE_STATE to test authenticated route")
        browser.close()
        sys.exit(2)

    # Step 2: check Existence Map tab is default active
    print("\n[2] Checking Existence Map tab is default active...")
    # The tab button text
    existence_btn = page.get_by_role("button", name="Existence Map")
    existence_btn.wait_for(timeout=10000)
    is_active = "bg-white/10" in (existence_btn.get_attribute("class") or "")
    print(f"    Existence Map button found: ✅")
    print(f"    Has active class: {'✅' if is_active else '⚠️ (class may differ)'}")

    # URL form should be visible
    url_input = page.locator("input[type='text']").first
    url_visible = url_input.is_visible()
    print(f"    URL input visible: {'✅' if url_visible else '❌'}")
    if not url_visible:
        errors.append("URL input not visible in Existence Map mode")
    shot2 = capture(page, "02_existence_map_default")

    # Step 3: click Corpus Probe tab
    print("\n[3] Clicking Corpus Probe tab...")
    corpus_btn = page.get_by_role("button", name="Corpus Probe")
    corpus_btn.click()
    page.wait_for_timeout(800)  # allow lazy load
    shot3 = capture(page, "03_corpus_probe_tab")

    # Check no crash — look for CorpusRunnerPanel content
    # It renders an entity input or an UpgradeWall
    panel_visible = page.locator("text=Corpus Probe").first.is_visible()
    print(f"    Corpus tab active (text visible): {'✅' if panel_visible else '❌'}")

    # URL form should now be hidden
    url_still_visible = url_input.is_visible() if url_input.count() > 0 else False
    print(f"    Existence Map form hidden: {'✅' if not url_still_visible else '❌ (form still showing)'}")
    if url_still_visible:
        errors.append("Existence Map URL form still visible after switching to Corpus tab")

    # Step 4: click back to Existence Map
    print("\n[4] Clicking back to Existence Map...")
    existence_btn.click()
    page.wait_for_timeout(400)
    shot4 = capture(page, "04_back_to_existence_map")

    url_back = url_input.is_visible()
    print(f"    URL input visible again: {'✅' if url_back else '❌'}")
    if not url_back:
        errors.append("URL input not visible after switching back to Existence Map")

    # Step 5: console errors
    print("\n[5] Console errors/warnings during session:")
    react_errors = [m for m in console_msgs if "error" in m["type"].lower()]
    if react_errors:
        for e in react_errors[:5]:
            print(f"    ❌ {e['text'][:120]}")
        errors.append(f"{len(react_errors)} console errors detected")
    else:
        print("    ✅ No console errors")

    browser.close()

# Report
print("\n" + "="*60)
print(f"Screenshots saved to: {OUT}/")
if errors:
    print(f"\n❌ FAIL — {len(errors)} issue(s):")
    for e in errors:
        print(f"   • {e}")
    sys.exit(1)
else:
    print("\n✅ PASS — all checks passed")
    sys.exit(0)
