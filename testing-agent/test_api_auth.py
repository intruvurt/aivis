"""Test /api/user/me with stored cookies to see server's auth verdict."""
import json, time, ssl, urllib.request

STORAGE = r"c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json"
API = "https://api.aivis.biz"

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

with open(STORAGE) as f:
    state = json.load(f)

cookies = {c["name"]: c for c in state["cookies"]}

# Build Cookie header
cookie_parts = []
for name in ("aivis_session", "aivis_refresh", "aivis_csrf"):
    if name in cookies:
        cookie_parts.append(f"{name}={cookies[name]['value']}")
cookie_header = "; ".join(cookie_parts)

# Test /api/user/me - should tell us if cookie is valid
for path in ("/api/user/me", "/api/analyze/health", "/api/health"):
    req = urllib.request.Request(
        f"{API}{path}",
        headers={
            "Cookie": cookie_header,
            "Origin": "https://aivis.biz",
            "Referer": "https://aivis.biz/",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=10, context=ctx) as resp:
            body = resp.read().decode()
            print(f"{path}: {resp.status} | {body[:200]}")
    except urllib.error.HTTPError as e:
        body = e.read().decode()
        print(f"{path}: {e.code} | {body[:200]}")
    except Exception as e:
        print(f"{path}: ERROR | {e}")
