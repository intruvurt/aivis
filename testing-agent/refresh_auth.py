"""
Refresh an expired aivis_session cookie using the refresh token from the browser context.

This runs a headed Chromium, loads the existing storage_state.json (which includes
the aivis_refresh cookie), navigates to the API refresh endpoint to get a new
session cookie, then saves the updated storage state.
"""
import json, os, time
from pathlib import Path
from playwright.sync_api import sync_playwright

TARGET_URL = os.getenv("AIVIS_BASE_URL", "https://aivis.biz").rstrip("/")
API_URL = "https://api.aivis.biz"
STORAGE_STATE = os.getenv("AIVIS_STORAGE_STATE", "")
OUTPUT_PATH = Path(__file__).parent / "storage_state.json"

# Check token expiration
def decode_jwt(token):
    import base64, json as json2
    try:
        payload_b64 = token.split(".")[1]
        padding = "=" * (4 - len(payload_b64) % 4)
        payload_b64 += padding
        return json2.loads(base64.urlsafe_b64decode(payload_b64))
    except Exception:
        return None

print("=== Token Expiry Check ===")
with open(STORAGE_STATE) as f:
    state = json.load(f)

for c in state["cookies"]:
    if c["name"] == "aivis_session":
        payload = decode_jwt(c["value"])
        if payload:
            import time as _time
            exp = payload.get("exp", 0)
            print(f"  aivis_session exp: {exp} (current: {_time.time():.0f})")
            print(f"  Expired: {_time.time() > exp}")
    if c["name"] == "aivis_refresh":
        payload = decode_jwt(c["value"])
        if payload:
            import time as _time
            exp = payload.get("exp", 0)
            print(f"  aivis_refresh exp: {exp} (current: {_time.time():.0f})")
            print(f"  Refresh token expired: {_time.time() > exp}")
        else:
            print(f"  aivis_refresh: (not a JWT — value present)")

print()
print("=== Launching headed Chromium to refresh session ===")
pw = sync_playwright().start()
browser = pw.chromium.launch(headless=False)
context = browser.new_context(viewport={"width": 1440, "height": 900})

# Load existing storage state (includes aivis_refresh cookie from the export)
if STORAGE_STATE and Path(STORAGE_STATE).exists():
    print(f"Loading existing storage state from {STORAGE_STATE}")
    context = browser.new_context(viewport={"width": 1440, "height": 900}, storage_state=STORAGE_STATE)
else:
    print("No existing storage state — opening fresh browser for manual login")
    page = context.new_page()
    input("Log in at aivis.biz, then press Enter here...")
    time.sleep(2)

page = context.new_page()
print(f"Calling POST {API_URL}/api/user/refresh to refresh the session...")
try:
    resp = page.request.post(f"{API_URL}/api/user/refresh")
    print(f"  Status: {resp.status}")
    if resp.ok:
        print("  Session refreshed successfully!")
        # The new session cookie is now set on the browser context
        new_cookies = context.cookies()
        for c in new_cookies:
            print(f"  Cookie: {c['name']} domain={c['domain']}")
    else:
        print(f"  Error: {resp.text()}")
except Exception as e:
    print(f"  Request error: {e}")

# Save updated storage state
print(f"\nSaving updated storage state to {OUTPUT_PATH}")
state = context.storage_state()
with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
    json.dump(state, f, indent=2)
print("Done.")

# Verify new token
for c in state["cookies"]:
    if c["name"] == "aivis_session":
        payload = decode_jwt(c["value"])
        if payload:
            import time as _time
            exp = payload.get("exp", 0)
            print(f"\nNew session token exp: {exp} (current: {_time.time():.0f})")
            print(f"Valid: {_time.time() <= exp}")
browser.close()
pw.stop()
