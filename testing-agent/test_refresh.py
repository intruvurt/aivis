"""Debug refresh endpoint to understand why it's failing."""
import json, time, ssl, urllib.request

STORAGE = r"c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json"
API = "https://api.aivis.biz"

# Disable SSL verification for testing
ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

with open(STORAGE) as f:
    state = json.load(f)

cookies = {c["name"]: c for c in state["cookies"]}
print("=== Cookie Status ===")
for name in ("aivis_session", "aivis_refresh", "aivis_csrf"):
    c = cookies.get(name)
    if c:
        exp_str = time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime(c["expires"]))
        valid = "VALID" if c["expires"] > time.time() else "EXPIRED"
        print(f"  {name}: {valid} (exp={exp_str})")
    else:
        print(f"  {name}: NOT FOUND")

# Build Cookie header
cookie_parts = []
for name in ("aivis_session", "aivis_refresh", "aivis_csrf"):
    if name in cookies:
        cookie_parts.append(f"{name}={cookies[name]['value']}")
cookie_header = "; ".join(cookie_parts)

# Test refresh endpoint with Origin/Referer simulating browser
req = urllib.request.Request(
    f"{API}/api/user/refresh",
    method="POST",
    headers={
        "Cookie": cookie_header,
        "Content-Type": "application/json",
        "Origin": "https://aivis.biz",
        "Referer": "https://aivis.biz/app/scan",
    },
    data=b"",
)
try:
    with urllib.request.urlopen(req, timeout=10, context=ctx) as resp:
        body = resp.read().decode()
        print(f"\n=== Refresh Response ===")
        print(f"  Status: {resp.status}")
        print(f"  Body: {body[:500]}")
except urllib.error.HTTPError as e:
    body = e.read().decode()
    print(f"\n=== Refresh HTTP Error ===")
    print(f"  Status: {e.code} {e.reason}")
    print(f"  Body: {body[:500]}")
except Exception as e:
    print(f"\n=== Refresh Error ===\n  {e}")
