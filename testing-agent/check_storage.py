import json
from pathlib import Path

path = Path(__file__).parent / "storage_state.json"
with open(path) as f:
    d = json.load(f)
print("Keys:", list(d.keys()))
origins = d.get("origins", [])
print(f"Origins count: {len(origins)}")
for o in origins:
    print(f"  Origin: {o.get('origin')}, localStorage type: {type(o.get('localStorage'))}")
print(f"Cookie domains: {[c['domain'] for c in d.get('cookies', [])]}")

# Print session cookie value (truncated)
for c in d.get("cookies", []):
    if c["name"] == "aivis_session":
        val = c["value"]
        print(f"Session cookie: {val[:50]}... sameSite={c.get('sameSite')} secure={c.get('secure')} httpOnly={c.get('httpOnly')}")
    if c["name"] == "cf_clearance":
        print(f"CF clearance present: domain={c['domain']} expires={c.get('expires')}")

# Print origins
for o in origins:
    print(f"  Origin: {o.get('origin')}, ls keys: {list(o.get('localStorage', {}).keys()) if isinstance(o.get('localStorage'), dict) else 'LIST'}")
