import json
with open(r'c:\Users\Ma$e\Desktop\aivis\aivis\testing-agent\storage_state.json') as f:
    state = json.load(f)
for o in state.get('origins', []):
    if 'aivis' in o['origin']:
        print(f'Origin: {o["origin"]}')
        for item in o.get('localStorage', []):
            val = item['value']
            display = val[:60] + '...' if len(val) > 60 else val
            print(f'  {item["name"]}: {display}')
