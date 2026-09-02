import json
from pathlib import Path

run_dir = Path(r'c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\runs\20260902-085311')
har_path = run_dir / "browser.har"

if not har_path.exists():
    print("HAR not found:", list(run_dir.iterdir()))
else:
    har = json.loads(har_path.read_text())
    entries = har.get("log", {}).get("entries", [])
    print(f"HAR entries: {len(entries)}")
    for e in entries:
        req = e.get("request", {})
        url = req.get("url", "")
        if "/app/scan" in url or "/api/" in url or "aivis" in url.lower():
            print(f"\nURL: {url}")
            print(f"  Method: {req.get('method')}")
            # Cookie header
            cookie_hdr = next((h for h in req.get("headers", []) if h["name"].lower() == "cookie"), None)
            print(f"  Cookie header: {cookie_hdr}")
            # Response
            resp = e.get("response", {})
            print(f"  Status: {resp.get('status')}")
            print(f"  Redirect URL: {resp.get('redirectURL', 'none')}")
            # Set-Cookie headers
            set_cookie = [h for h in resp.get("headers", []) if h["name"].lower() == "set-cookie"]
            if set_cookie:
                print(f"  Set-Cookie: {set_cookie}")
