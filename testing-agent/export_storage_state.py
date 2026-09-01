r"""
Export Playwright storage state from an authenticated browser session.

Run this script with a HEADED browser so you can log in manually.
After login, the script captures the browser's storage state (cookies +
localStorage) and writes it to storage_state.json in the testing-agent dir.

Usage:
    cd testing-agent
    playwright install chromium   # first time only
    python export_storage_state.py

    Then set the env var before running the test suite:
    $env:AIVIS_STORAGE_STATE = "C:\Users\<your-user>\Desktop\aivis\aivis\testing-agent\storage_state.json"
    (the exact path is printed by the script after export completes)
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

TARGET_URL = os.getenv("AIVIS_BASE_URL", "https://aivis.biz").rstrip("/")
OUTPUT_PATH = Path(__file__).parent / "storage_state.json"


def main():
    print(f"[export_storage_state] Launching headed Chromium")
    print(f"[export_storage_state] Target: {TARGET_URL}")
    print(f"[export_storage_state] Output: {OUTPUT_PATH}")
    print()
    print("=== INSTRUCTIONS ===")
    print("1. A browser window will open at aivis.biz")
    print("2. Click 'Sign in' and complete login with your real credentials")
    print("3. Wait until you see the dashboard — do NOT close the browser")
    print("4. Press Enter in this terminal to export the storage state")
    print("===================")
    print()

    pw = sync_playwright().start()
    browser = pw.chromium.launch(headless=False, args=["--ignore-certificate-errors"])
    context = browser.new_context(
        viewport={"width": 1440, "height": 900},
        ignore_https_errors=True,
    )
    page = context.new_page()

    # Navigate to the app — will be redirected to login if not authenticated
    print(f"[export_storage_state] Navigating to {TARGET_URL}/app/scan ...")
    page.goto(f"{TARGET_URL}/app/scan", wait_until="domcontentloaded")

    input("\n[export_storage_state] Press Enter AFTER you have completed login and can see the dashboard...\n")

    # Give the app a moment to settle
    time.sleep(2)

    print(f"[export_storage_state] Exporting storage state to {OUTPUT_PATH} ...")
    state = context.storage_state()
    OUTPUT_PATH.write_text(
        state,
        encoding="utf-8",
    )
    print(f"[export_storage_state] Done — {len(state.get('cookies', []))} cookies, "
          f"{len(state.get('origins', []))} origins written.")

    browser.close()
    pw.stop()

    print()
    print("=== NEXT STEP ===")
    print(f"Run the test suite with the exported storage state:")
    print()
    print(f"  $env:AIVIS_STORAGE_STATE = \"{OUTPUT_PATH}\"")
    print(f"  $env:AIVIS_BASE_URL = \"https://aivis.biz\"")
    print(f"  python testing-agent\\aivis_testing_agent.py --mode deterministic")
    print()


if __name__ == "__main__":
    main()
