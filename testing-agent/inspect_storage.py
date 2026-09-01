import json, time, sys
path = r"C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json"
with open(path) as f:
    s = json.load(f)
cookies = s.get("cookies", [])
print(f"Total cookies: {len(cookies)}")
now = time.time()
for c in cookies:
    exp = c.get("expires", -1)
    remaining = round(exp - now, 0) if exp > 0 else None
    print(f"  {c['name']:25s} domain={c['domain']:30s} sameSite={c.get('sameSite','?'):10s} secure={c.get('secure','?')} httpOnly={c.get('httpOnly','?')} exp={exp} remaining={remaining}s")
print(f"\nOrigins: {[o['origin'] for o in s.get('origins', [])]}")
# Check session token
for c in cookies:
    if c['name'] == 'aivis_session':
        val = c['value']
        print(f"\nSession token (first 80 chars): {val[:80]}")
        import base64
        try:
            payload = val.split('.')[1]
            padding = 4 - len(payload) % 4
            if padding < 4: payload += '=' * padding
            print(f"Session payload: {json.dumps(json.loads(base64.urlsafe_b64decode(payload)), indent=2)}")
        except Exception as e:
            print(f"Decode error: {e}")
