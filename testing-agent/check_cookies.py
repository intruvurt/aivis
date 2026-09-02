import json
with open(r'c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json') as f:
    state = json.load(f)
for c in state.get('cookies', []):
    if 'aivis' in c['name']:
        print(f"name={c['name']}")
        print(f"  domain={c.get('domain')} path={c.get('path')}")
        print(f"  sameSite={c.get('sameSite')} secure={c.get('secure')}")
        print(f"  expires={c.get('expires')} value={c['value'][:40]}...")
        print()
